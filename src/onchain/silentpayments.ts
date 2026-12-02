/**
 * Silent Payments (BIP352). A recipient publishes one static sp1… address
 * (a scan and a spend public key); every payment to it still lands on a new
 * Taproot output that only the recipient can find, because the output key
 * mixes in a Diffie-Hellman secret from the sender's inputs.
 *
 * This file is pure math: address coding, the sender's output keys and the
 * receiver's check of a transaction. Our own coins are P2WPKH, which are
 * eligible inputs; the receiver side also handles the other input types.
 */
import { secp256k1 } from '@noble/curves/secp256k1.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { bech32m } from '@scure/base';

const Point = secp256k1.Point;
type Pt = InstanceType<typeof Point>;
const N = Point.CURVE().n;
const G = Point.BASE;

export type SpNetwork = 'mainnet' | 'testnet' | 'regtest';
const HRP: Record<SpNetwork, string> = { mainnet: 'sp', testnet: 'tsp', regtest: 'sprt' };

export type SpAddress = { scan: Pt; spend: Pt; network: SpNetwork };

const SP_RE = /^(sp|tsp|sprt)1[qpzry9x8gf2tvdw0s3jn54khce6mua7l]{100,1020}$/i;

/** Looks like a silent payment address (checked fully by decodeSpAddress). */
export function isSpAddress(value: string): boolean {
  const v = value.trim();
  return SP_RE.test(v) && (v === v.toLowerCase() || v === v.toUpperCase());
}

export function decodeSpAddress(address: string): SpAddress {
  const { prefix, words } = bech32m.decode(address.trim().toLowerCase() as `${string}1${string}`, 1023);
  const network = (Object.keys(HRP) as SpNetwork[]).find((n) => HRP[n] === prefix);
  if (!network) throw new Error('Not a silent payment address.');
  const version = words[0];
  // v0 is exactly 66 bytes; v1–30 may append data we ignore; v31 is reserved.
  if (version === 31) throw new Error('Unsupported silent payment address version.');
  const data = bech32m.fromWords(words.slice(1));
  if (version === 0 ? data.length !== 66 : data.length < 66) throw new Error('Invalid silent payment address.');
  return { scan: Point.fromBytes(data.slice(0, 33)), spend: Point.fromBytes(data.slice(33, 66)), network };
}

export function encodeSpAddress(scan: Uint8Array, spend: Uint8Array, network: SpNetwork = 'mainnet'): string {
  const words = [0, ...bech32m.toWords(concat(scan, spend))];
  return bech32m.encode(HRP[network], words, 1023);
}

/* ------------------------------------------------------------------ */

function concat(...parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

const tagCache = new Map<string, Uint8Array>();
function taggedHash(tag: string, ...msgs: Uint8Array[]): Uint8Array {
  let t = tagCache.get(tag);
  if (!t) {
    t = sha256(new TextEncoder().encode(tag));
    tagCache.set(tag, t);
  }
  return sha256(concat(t, t, ...msgs));
}

const toBig = (b: Uint8Array) => BigInt('0x' + Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('') || '0');
const mod = (a: bigint) => ((a % N) + N) % N;
function ser32(k: number): Uint8Array {
  return new Uint8Array([(k >>> 24) & 255, (k >>> 16) & 255, (k >>> 8) & 255, k & 255]);
}
function scalar(b: Uint8Array): bigint {
  const s = toBig(b);
  if (s === 0n || s >= N) throw new Error('invalid scalar');
  return s;
}

/** Outpoint as serialized in a transaction: txid little-endian + vout LE32. */
export function serOutpoint(txidHex: string, vout: number): Uint8Array {
  const txid = new Uint8Array(32);
  for (let i = 0; i < 32; i++) txid[i] = parseInt(txidHex.slice(62 - 2 * i, 64 - 2 * i), 16);
  return concat(txid, new Uint8Array([vout & 255, (vout >>> 8) & 255, (vout >>> 16) & 255, (vout >>> 24) & 255]));
}

function smallest(outpoints: Uint8Array[]): Uint8Array {
  let best = outpoints[0];
  for (const o of outpoints.slice(1)) {
    for (let i = 0; i < o.length; i++) {
      if (o[i] !== best[i]) {
        if (o[i] < best[i]) best = o;
        break;
      }
    }
  }
  return best;
}

function inputHash(outpoints: Uint8Array[], A: Pt): bigint {
  return scalar(taggedHash('BIP0352/Inputs', smallest(outpoints), A.toBytes(true)));
}

function outputKey(spend: Pt, ecdh: Pt, k: number): { key: Pt; tweak: bigint } {
  const t = scalar(taggedHash('BIP0352/SharedSecret', ecdh.toBytes(true), ser32(k)));
  return { key: spend.add(G.multiply(t)), tweak: t };
}

/* ------------------------------------------------------------------ */
/* Sender                                                              */
/* ------------------------------------------------------------------ */

export type SpSenderInput = {
  txid: string;
  vout: number;
  /** null for an input that is not eligible (its outpoint still counts). */
  privateKey: Uint8Array | null;
  /** Taproot key-path input: the key is negated when its point has odd y. */
  taproot?: boolean;
};

/** BIP352: at most this many outputs per scan key in one transaction. */
export const K_MAX = 2323;

/**
 * The x-only output keys for `recipients`, in the same order. All inputs of
 * the transaction must be listed, eligible or not.
 */
export function spOutputKeys(inputs: SpSenderInput[], recipients: SpAddress[]): Uint8Array[] {
  if (!inputs.length) throw new Error('no inputs');
  let a = 0n;
  for (const inp of inputs) {
    if (!inp.privateKey) continue;
    let k = scalar(inp.privateKey);
    if (inp.taproot && G.multiply(k).y % 2n === 1n) k = N - k;
    a = mod(a + k);
  }
  if (a === 0n) throw new Error('inputs cancel out');
  const A = G.multiply(a);
  const ih = inputHash(
    inputs.map((i) => serOutpoint(i.txid, i.vout)),
    A,
  );
  const out: Uint8Array[] = new Array(recipients.length);
  // Recipients with the same scan key share one secret and count k up.
  const groups = new Map<string, number[]>();
  recipients.forEach((r, i) => {
    const key = r.scan.toHex(true);
    groups.set(key, [...(groups.get(key) ?? []), i]);
  });
  for (const idxs of groups.values()) {
    if (idxs.length > K_MAX) throw new Error('too many outputs to one silent payment recipient');
    const ecdh = recipients[idxs[0]].scan.multiply(mod(ih * a));
    idxs.forEach((ri, k) => {
      out[ri] = outputKey(recipients[ri].spend, ecdh, k).key.toBytes(true).slice(1);
    });
  }
  return out;
}

/** Taproot output script (OP_1 <x-only key>). */
export function p2trScript(xonly: Uint8Array): Uint8Array {
  return concat(new Uint8Array([0x51, 0x20]), xonly);
}

/* ------------------------------------------------------------------ */
/* Receiver                                                            */
/* ------------------------------------------------------------------ */

/**
 * The per-transaction tweak point input_hash·A, from the public keys of the
 * eligible inputs (33-byte compressed, or 32-byte x-only for Taproot) and all
 * outpoints. This is what an index server (BlindBit) publishes per tx.
 */
export function spTweak(pubkeys: Uint8Array[], outpoints: Uint8Array[]): Pt | null {
  if (!pubkeys.length) return null;
  let A = Point.ZERO;
  for (const pk of pubkeys) A = A.add(Point.fromBytes(pk.length === 32 ? concat(new Uint8Array([2]), pk) : pk));
  if (A.equals(Point.ZERO)) return null;
  return A.multiply(inputHash(outpoints, A));
}

export type SpFound = {
  /** x-only output key found in the transaction. */
  xonly: Uint8Array;
  /** Add to the spend private key (with the label tweak, if any) to spend it. */
  tweak: bigint;
  /** Label number m when the output went to a labeled address (change = 0). */
  label: number | null;
};

/**
 * Finds the outputs of one transaction that belong to us.
 * `labels` maps a label point (compressed hex of m·G-tweak) to m.
 */
export function spScan(
  tweak: Pt | Uint8Array,
  scanPrivate: Uint8Array,
  spendPublic: Uint8Array,
  outputs: Uint8Array[],
  labels: Map<string, { m: number; tweak: bigint }> = new Map(),
): SpFound[] {
  const T = tweak instanceof Uint8Array ? Point.fromBytes(tweak) : tweak;
  const ecdh = T.multiply(scalar(scanPrivate));
  const B = Point.fromBytes(spendPublic);
  const left = outputs.map((o) => o);
  const found: SpFound[] = [];
  const xHex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
  for (let k = 0; k < K_MAX; k++) {
    const { key: P, tweak: t } = outputKey(B, ecdh, k);
    const px = xHex(P.toBytes(true).slice(1));
    let hit = -1;
    let label: number | null = null;
    let extra = 0n;
    for (let i = 0; i < left.length && hit < 0; i++) {
      const ox = xHex(left[i]);
      if (ox === px) {
        hit = i;
        break;
      }
      if (!labels.size) continue;
      // Labeled: output - P is a label point (try both y parities of the output).
      for (const prefix of [2, 3]) {
        const O = Point.fromBytes(concat(new Uint8Array([prefix]), left[i]));
        const diff = O.subtract(P);
        if (diff.equals(Point.ZERO)) continue;
        const l = labels.get(diff.toHex(true));
        if (l) {
          hit = i;
          label = l.m;
          extra = l.tweak;
          break;
        }
      }
    }
    if (hit < 0) break;
    found.push({ xonly: left[hit], tweak: mod(t + extra), label });
    left.splice(hit, 1);
  }
  return found;
}

/** BIP352 label m: tweak hash(b_scan || m) and its point (for scanning). */
export function spLabel(scanPrivate: Uint8Array, m: number): { tweak: bigint; point: Pt } {
  const t = scalar(taggedHash('BIP0352/Label', scanPrivate, ser32(m)));
  return { tweak: t, point: G.multiply(t) };
}

/** Private key for a found output: (b_spend + tweak) mod n, as 32 bytes. */
export function spPrivateKey(spendPrivate: Uint8Array, tweak: bigint): Uint8Array {
  const d = mod(toBig(spendPrivate) + tweak);
  if (d === 0n) throw new Error('invalid key');
  const h = d.toString(16).padStart(64, '0');
  return Uint8Array.from({ length: 32 }, (_, i) => parseInt(h.slice(2 * i, 2 * i + 2), 16));
}

/* ------------------------------------------------------------------ */
/* Light-client scanning (BlindBit compute index)                      */
/* ------------------------------------------------------------------ */

/**
 * For each tweak: the first 8 bytes (hex) of the x-only key of output k=0,
 * and of the same with label `labelPoint` added (change, m=0). An index
 * server lists the same 8-byte prefixes per transaction; a hit means the
 * transaction is worth a full check with spScan.
 */
export function spCandidatePrefixes(
  tweaks: Uint8Array[],
  scanPrivate: Uint8Array,
  spendPublic: Uint8Array,
  labelPoint?: Uint8Array,
): [string, string | null][] {
  const b = scalar(scanPrivate);
  const B = Point.fromBytes(spendPublic);
  const L = labelPoint ? Point.fromBytes(labelPoint) : null;
  const short = (P: Pt) => Array.from(P.toBytes(true).slice(1, 9), (x) => x.toString(16).padStart(2, '0')).join('');
  return tweaks.map((t) => {
    const ecdh = Point.fromBytes(t).multiply(b);
    const P = outputKey(B, ecdh, 0).key;
    return [short(P), L ? short(P.add(L)) : null];
  });
}

/** BIP352 key paths for a wallet account (coin 0 mainnet, 1 test networks). */
export function spKeyPaths(coin: number, account: number) {
  return { scan: `m/352'/${coin}'/${account}'/1'/0`, spend: `m/352'/${coin}'/${account}'/0'/0` };
}
