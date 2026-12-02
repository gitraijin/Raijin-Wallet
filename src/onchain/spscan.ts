/**
 * Silent payments receiving: the light-client scanner. For every block since
 * the wallet's birthday it downloads the BlindBit compute index (per
 * transaction: the BIP352 tweak and the first 8 bytes of each Taproot
 * output), computes our candidate output per tweak, and checks hits fully
 * with the transaction from Electrum. Every wallet downloads the same data,
 * so the index server learns nothing about what we receive.
 *
 * Found coins are handed to the wallet, which then follows them over
 * Electrum like its other addresses (balance, history, spending).
 */
import { hex } from '@scure/base';
import * as Network from 'expo-network';

import { RaijinTor } from '../../modules/raijin-tor';
import { rawRequest } from '@/lightning/http';
import * as SecureStore from '@/lib/secure-store';

import { spCandidatePrefixes, spScan } from './silentpayments';

export const DEFAULT_SP_SERVER = 'https://sp.raijinhub.com';
const SERVER_KEY = 'raijin.sp.server.v1';

/** The index server: the user's own, or the default. */
export async function getSpServer(): Promise<string> {
  return (await SecureStore.getItemAsync(SERVER_KEY)) || DEFAULT_SP_SERVER;
}

export async function getCustomSpServer(): Promise<string | null> {
  return SecureStore.getItemAsync(SERVER_KEY);
}

export async function setCustomSpServer(url: string | null): Promise<void> {
  const v = url?.trim().replace(/\/+$/, '');
  if (!v) {
    await SecureStore.deleteItemAsync(SERVER_KEY);
    return;
  }
  if (!/^https?:\/\/[^\s/]+$/i.test(v)) throw new Error('Enter a server URL like https://sp.example.com');
  await SecureStore.setItemAsync(SERVER_KEY, v);
}

const WIFI_ONLY_KEY = 'raijin.sp.wifiOnly.v1';

/** Scan only on Wi-Fi/Ethernet (about 150 KB per block, ~20 MB a day). */
export async function getSpWifiOnly(): Promise<boolean> {
  return (await SecureStore.getItemAsync(WIFI_ONLY_KEY)) === '1';
}

export async function setSpWifiOnly(on: boolean): Promise<void> {
  if (on) await SecureStore.setItemAsync(WIFI_ONLY_KEY, '1');
  else await SecureStore.deleteItemAsync(WIFI_ONLY_KEY);
}

/** True when scanning must wait: Wi-Fi only is on and we are on mobile data. */
async function mustWaitForWifi(): Promise<boolean> {
  if (!(await getSpWifiOnly())) return false;
  try {
    const s = await Network.getNetworkStateAsync();
    // Desktop/web report UNKNOWN: no mobile data there, scan.
    return s.type === Network.NetworkStateType.CELLULAR;
  } catch {
    return false;
  }
}

/** Rough download and time for scanning blocks `from`..`to` (shown before a long rescan). */
export function spScanEstimate(from: number, to: number): { bytes: number; minutes: number } {
  // Measured 2026-12: blocks before ~790k carry few Taproot spends.
  const light = Math.max(0, Math.min(to, 789_999) - from + 1);
  const heavy = Math.max(0, to - Math.max(from, 790_000) + 1);
  return { bytes: light * 30_000 + heavy * 150_000, minutes: light / 1000 + heavy / 200 };
}

export type SpCoin = {
  txid: string;
  vout: number;
  /** x-only output key (hex). */
  xonly: string;
  /** Tweak to add to the spend key (hex, 32 bytes). */
  tweak: string;
  value: number;
  label: number | null;
};

export type SpState = {
  /** First block to scan. */
  birthday: number;
  /** Highest block scanned. */
  scanned: number;
  coins: SpCoin[];
  /**
   * Stopped by the user: no scanning until resumed. Nothing is skipped, the
   * scan goes on from `scanned` (payments in later blocks are found then).
   */
  paused?: boolean;
};

type IndexItem = { txid: string; tweak: string; outputs: string[] };

/** Candidate computation; the Android app swaps in native libsecp256k1. */
export type CandidateFn = (
  tweaks: Uint8Array[],
  scanPrivate: Uint8Array,
  spendPublic: Uint8Array,
  labelPoint?: Uint8Array,
) => Promise<[string, string | null][]> | [string, string | null][];

let candidates: CandidateFn = spCandidatePrefixes;
export function setCandidateFn(fn: CandidateFn) {
  candidates = fn;
}

/**
 * Android: libsecp256k1 through the native module. Checked once against the
 * JavaScript math on the first block; any difference keeps JavaScript.
 */
const native = RaijinTor as unknown as {
  spCandidates?: (scanPriv: string, spendPub: string, label: string | null, tweaks: string[]) => Promise<string[]>;
} | null;
if (native?.spCandidates) {
  const nativeFn: CandidateFn = async (tweaks, scanPrivate, spendPublic, labelPoint) => {
    const res = await native.spCandidates!(
      hex.encode(scanPrivate),
      hex.encode(spendPublic),
      labelPoint ? hex.encode(labelPoint) : null,
      tweaks.map((t) => hex.encode(t)),
    );
    return res.map((s) => {
      const [plain, labeled] = s.split(':');
      return [plain, labeled ?? null];
    });
  };
  let verified = false;
  candidates = async (tweaks, scanPrivate, spendPublic, labelPoint) => {
    if (verified) return nativeFn(tweaks, scanPrivate, spendPublic, labelPoint);
    const sample = tweaks.slice(0, 1);
    try {
      const a = await nativeFn(sample, scanPrivate, spendPublic, labelPoint);
      const b = spCandidatePrefixes(sample, scanPrivate, spendPublic, labelPoint);
      if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error('mismatch');
      verified = true;
      return nativeFn(tweaks, scanPrivate, spendPublic, labelPoint);
    } catch {
      candidates = spCandidatePrefixes;
      return spCandidatePrefixes(tweaks, scanPrivate, spendPublic, labelPoint);
    }
  };
}

export type ScanKeys = {
  scanPrivate: Uint8Array;
  spendPublic: Uint8Array;
  /** Change label (m = 0): point and tweak. */
  label0: { point: Uint8Array; tweak: bigint };
};

/** Taproot outputs of a transaction: vout, x-only key, value. */
export type TxOutputs = { vout: number; xonly: Uint8Array; value: number }[];

export class SpScanner {
  state: SpState;
  /** The last run stopped because Wi-Fi only is on and we are on mobile data. */
  waitingForWifi = false;
  private running: Promise<void> | null = null;

  constructor(
    private keys: ScanKeys,
    private stateKey: string,
    initial: SpState,
    private taprootOutputs: (txid: string) => Promise<TxOutputs>,
  ) {
    this.state = initial;
  }

  static async load(
    keys: ScanKeys,
    stateKey: string,
    tip: number,
    taprootOutputs: (txid: string) => Promise<TxOutputs>,
  ): Promise<SpScanner> {
    let state: SpState | null = null;
    try {
      const raw = await SecureStore.getItemAsync(stateKey);
      if (raw) state = JSON.parse(raw) as SpState;
    } catch {
      // first use
    }
    // A new silent payment address cannot have received anything before now.
    if (!state) state = { birthday: tip, scanned: tip - 1, coins: [] };
    const s = new SpScanner(keys, stateKey, state, taprootOutputs);
    if (!state.coins.length && state.scanned === tip - 1) await s.save();
    return s;
  }

  private async save() {
    await SecureStore.setItemAsync(this.stateKey, JSON.stringify(this.state));
  }

  /** Scan again from `height` (for words restored from another wallet). Keeps found coins. */
  async rescanFrom(height: number) {
    this.state = { ...this.state, birthday: height, scanned: height - 1, paused: false };
    await this.save();
  }

  /** Stops a running scan after the current batch and pauses scanning. */
  async pause() {
    this.state.paused = true;
    await this.save();
    await this.running?.catch(() => {});
  }

  async resume() {
    this.state.paused = false;
    await this.save();
  }

  /** Scans up to `tip`; returns the coins found in this run. Runs once at a time. */
  scanTo(tip: number, onProgress?: (height: number) => void): Promise<void> {
    if (!this.running) {
      this.running = this.run(tip, onProgress).finally(() => {
        this.running = null;
      });
    }
    return this.running;
  }

  private async run(tip: number, onProgress?: (height: number) => void) {
    if (this.state.paused) return;
    const server = await getSpServer();
    // Never ahead of the index server (it may lag the Electrum tip).
    const info = await rawRequest(`${server}/info`, { timeoutMs: 20_000 });
    if (!info.ok) throw new Error(`silent payments index: HTTP ${info.status}`);
    const indexed = (JSON.parse(info.text) as { height: number }).height;
    tip = Math.min(tip, indexed);
    const PARALLEL = 4;
    let next = this.state.scanned + 1;
    while (next <= tip && !this.state.paused) {
      this.waitingForWifi = await mustWaitForWifi();
      if (this.waitingForWifi) break;
      const heights: number[] = [];
      for (let h = next; h <= tip && heights.length < PARALLEL; h++) heights.push(h);
      const blocks = await Promise.all(heights.map((h) => fetchIndex(server, h)));
      for (let i = 0; i < heights.length; i++) await this.scanBlock(blocks[i]);
      next = heights[heights.length - 1] + 1;
      this.state.scanned = next - 1;
      onProgress?.(this.state.scanned);
      // Save every few batches, so a long scan resumes after a restart.
      if (heights[0] % 20 < PARALLEL || next > tip || this.state.paused) await this.save();
    }
  }

  private async scanBlock(items: IndexItem[]) {
    if (!items.length) return;
    const tweaks = items.map((it) => hex.decode(it.tweak));
    const cands = await candidates(tweaks, this.keys.scanPrivate, this.keys.spendPublic, this.keys.label0.point);
    for (let i = 0; i < items.length; i++) {
      const [plain, labeled] = cands[i];
      const outs = items[i].outputs;
      if (!outs.includes(plain) && !(labeled && outs.includes(labeled))) continue;
      await this.checkTx(items[i].txid, tweaks[i]);
    }
  }

  private async checkTx(txid: string, tweak: Uint8Array) {
    const outputs = await this.taprootOutputs(txid);
    const labels = new Map([[hex.encode(this.keys.label0.point), { m: 0, tweak: this.keys.label0.tweak }]]);
    const found = spScan(
      tweak,
      this.keys.scanPrivate,
      this.keys.spendPublic,
      outputs.map((o) => o.xonly),
      labels,
    );
    for (const f of found) {
      const out = outputs.find((o) => hex.encode(o.xonly) === hex.encode(f.xonly))!;
      if (this.state.coins.some((c) => c.txid === txid && c.vout === out.vout)) continue;
      this.state.coins.push({
        txid,
        vout: out.vout,
        xonly: hex.encode(f.xonly),
        tweak: f.tweak.toString(16).padStart(64, '0'),
        value: out.value,
        label: f.label,
      });
    }
    if (found.length) await this.save();
  }
}

async function fetchIndex(server: string, height: number): Promise<IndexItem[]> {
  for (let attempt = 0; ; attempt++) {
    const res = await rawRequest(`${server}/compute-index/${height}`, { timeoutMs: 30_000 });
    if (res.ok) {
      const body = JSON.parse(res.text) as { block_identifier?: { block_height: number }; index: IndexItem[] | null };
      if (body.block_identifier && body.block_identifier.block_height !== height) throw new Error('index server sent another block');
      return body.index ?? [];
    }
    // The index may lag the Electrum server by a block.
    if (attempt >= 2) throw new Error(`silent payments index: HTTP ${res.status} at block ${height}`);
    await new Promise((r) => setTimeout(r, 2000 * (attempt + 1)));
  }
}
