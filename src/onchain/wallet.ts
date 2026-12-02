/**
 * The on-chain wallet: BIP84 native SegWit (bc1q…) from the app's 12-word
 * seed (the same words as Cashu), account m/84'/0'/0', so the words restore
 * in any standard wallet (Sparrow, BlueWallet, Electrum with BIP39).
 *
 * Chain data comes from an Electrum server (electrum.ts). Addresses are
 * scanned with a gap limit of 20; only the used counts are kept on the
 * device, everything else is fetched again after a restart.
 */
import { HDKey } from '@scure/bip32';
import * as btc from '@scure/btc-signer';
import { hex } from '@scure/base';

import * as SecureStore from '@/lib/secure-store';

import { connectAny, type ElectrumClient, scriptHash } from './electrum';
import { checkProposal, checkSigned, fetchProposal, P2WPKH_INPUT_VSIZE } from './payjoin';
import { decodeSpAddress, encodeSpAddress, isSpAddress, p2trScript, spKeyPaths, spLabel, spOutputKeys, spPrivateKey } from './silentpayments';
import { SpScanner, type SpCoin, type TxOutputs } from './spscan';
import { schnorr } from '@noble/curves/secp256k1.js';

const GAP = 20;
let NET = btc.NETWORK;
let COIN = 0;

/** Tests only: regtest addresses (bcrt1…) and coin type 1. Never called by the app. */
export function useRegtestForTests() {
  NET = { ...btc.TEST_NETWORK, bech32: 'bcrt' };
  COIN = 1;
}
const DUST = 546;
/** Any valid x-only key: only the size of the Taproot output matters for coin selection. */
const SP_PLACEHOLDER = hex.decode('79be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f81798');
const SP_PLACEHOLDER_TR = btc.p2tr(SP_PLACEHOLDER);

type Chain = 0 | 1; // 0 receive, 1 change

export type AddressInfo = {
  chain: Chain;
  /** -1 for a silent payment output (no HD index). */
  index: number;
  address: string;
  script: Uint8Array;
  scripthash: string;
  /** Silent payment output: the tweak to add to the spend key. */
  spTweak?: bigint;
};
export type OnchainUtxo = { txid: string; vout: number; value: number; height: number; address: AddressInfo };
export type OnchainTx = {
  txid: string;
  height: number; // 0 or less = unconfirmed
  /** Net effect on this wallet in sats (positive = received). */
  net: number;
  fee: number | null;
  time: number | null;
  /** Receiving addresses of ours (for incoming), or the destination (outgoing). */
  addresses: string[];
};

type StoredState = { used: [number, number] };

/** A finished payjoin: inputs by owner, outputs by owner, fee (sats). */
export type PayjoinFlow = { yours: number; theirs: number; toReceiver: number; change: number; fee: number };

export class OnchainWallet {
  private account: HDKey;
  private addrs = new Map<string, AddressInfo>(); // scripthash -> info
  private byAddress = new Map<string, AddressInfo>();
  private histories = new Map<string, { tx_hash: string; height: number }[]>();
  private txCache = new Map<string, btc.Transaction>();
  private headerTimes = new Map<number, number>();
  /** Highest used index + 1 per chain. */
  private used: [number, number] = [0, 0];
  tip = 0;
  client: ElectrumClient | null = null;

  private stateKey: string;

  /** BIP352 keys of this account. */
  private sp: { scan: HDKey; spend: HDKey };
  spScanner: SpScanner | null = null;

  private constructor(account: HDKey, stateKey: string, sp: { scan: HDKey; spend: HDKey }) {
    this.account = account;
    this.stateKey = stateKey;
    this.sp = sp;
  }

  /** BIP84 account `account` (m/84'/0'/account') of a BIP39 seed, plus its BIP352 keys. */
  static async open(seed: Uint8Array, account: number, stateKey: string): Promise<OnchainWallet> {
    const root = HDKey.fromMasterSeed(seed);
    const paths = spKeyPaths(COIN, account);
    const wallet = new OnchainWallet(root.derive(`m/84'/${COIN}'/${account}'`), stateKey, {
      scan: root.derive(paths.scan),
      spend: root.derive(paths.spend),
    });
    try {
      const raw = await SecureStore.getItemAsync(stateKey);
      if (raw) wallet.used = (JSON.parse(raw) as StoredState).used;
    } catch {
      // first start
    }
    return wallet;
  }

  address(chain: Chain, index: number): AddressInfo {
    const key = this.account.deriveChild(chain).deriveChild(index);
    const pay = btc.p2wpkh(key.publicKey!, NET);
    const info: AddressInfo = { chain, index, address: pay.address!, script: pay.script, scripthash: scriptHash(pay.script) };
    if (!this.addrs.has(info.scripthash)) {
      this.addrs.set(info.scripthash, info);
      this.byAddress.set(info.address, info);
    }
    return info;
  }

  private privateKey(info: AddressInfo): Uint8Array {
    if (info.spTweak !== undefined) return spPrivateKey(this.sp.spend.privateKey!, info.spTweak);
    return this.account.deriveChild(info.chain).deriveChild(info.index).privateKey!;
  }

  /* ---------------- silent payments (receive) ---------------- */

  /** Our static silent payment address (sp1…). */
  spAddress(): string {
    return encodeSpAddress(this.sp.scan.publicKey!, this.sp.spend.publicKey!, COIN === 0 ? 'mainnet' : 'regtest');
  }

  /** Taproot outputs of a transaction, for the scanner. */
  private async taprootOutputs(txid: string): Promise<TxOutputs> {
    await this.connect();
    const t = await this.tx(txid);
    const out: TxOutputs = [];
    for (let i = 0; i < t.outputsLength; i++) {
      const o = t.getOutput(i);
      if (o.script && o.script.length === 34 && o.script[0] === 0x51 && o.script[1] === 0x20)
        out.push({ vout: i, xonly: o.script.slice(2), value: Number(o.amount) });
    }
    return out;
  }

  /** Loads the scanner state (once); a new one starts at `tip`. */
  private async spLoad(): Promise<SpScanner> {
    if (!this.spScanner) {
      const label = spLabel(this.sp.scan.privateKey!, 0);
      this.spScanner = await SpScanner.load(
        { scanPrivate: this.sp.scan.privateKey!, spendPublic: this.sp.spend.publicKey!, label0: { point: label.point.toBytes(true), tweak: label.tweak } },
        `${this.stateKey}.sp`,
        this.tip,
        (txid) => this.taprootOutputs(txid),
      );
      this.spAdopt(this.spScanner.state.coins);
    }
    return this.spScanner;
  }

  /** Found silent payment outputs become addresses the wallet follows over Electrum. */
  private spAdopt(coins: SpCoin[]) {
    for (const c of coins) {
      const script = p2trScript(hex.decode(c.xonly));
      const sh = scriptHash(script);
      if (this.addrs.has(sh)) continue;
      const info: AddressInfo = {
        chain: 0,
        index: -1,
        address: btc.Address(NET).encode(btc.OutScript.decode(script)),
        script,
        scripthash: sh,
        spTweak: BigInt('0x' + c.tweak),
      };
      this.addrs.set(sh, info);
      this.byAddress.set(info.address, info);
    }
  }

  /** Scans new blocks for silent payments (needs `sync` first for the tip). */
  async spScan(onProgress?: (height: number) => void): Promise<number> {
    const scanner = await this.spLoad();
    const before = scanner.state.coins.length;
    await scanner.scanTo(this.tip, onProgress);
    this.spAdopt(scanner.state.coins);
    const added = scanner.state.coins.length - before;
    if (added) {
      const client = await this.connect();
      for (const a of this.addrs.values()) {
        if (a.spTweak === undefined) continue;
        this.histories.set(a.scripthash, (await client.request('blockchain.scripthash.get_history', [a.scripthash])) as { tx_hash: string; height: number }[]);
      }
      await this.fetchTransactions();
    }
    return added;
  }

  /** Scanner progress, or null before the first scan. */
  spStatus(): { birthday: number; scanned: number; coins: number; paused: boolean; waitingForWifi: boolean } | null {
    const s = this.spScanner?.state;
    return s
      ? { birthday: s.birthday, scanned: s.scanned, coins: s.coins.length, paused: !!s.paused, waitingForWifi: this.spScanner!.waitingForWifi }
      : null;
  }

  async spPause() {
    await (await this.spLoad()).pause();
  }

  async spResume() {
    await (await this.spLoad()).resume();
  }

  async spRescanFrom(height: number) {
    const scanner = await this.spLoad();
    await scanner.rescanFrom(height);
  }

  async connect(): Promise<ElectrumClient> {
    if (this.client && !this.client.isClosed) return this.client;
    this.client = await connectAny();
    return this.client;
  }

  disconnect() {
    this.client?.close();
    this.client = null;
  }

  private async saveState() {
    await SecureStore.setItemAsync(this.stateKey, JSON.stringify({ used: this.used } satisfies StoredState));
  }

  /** Fetches histories of all addresses up to the gap limit on both chains. */
  async sync(): Promise<void> {
    const client = await this.connect();
    const tipHeader = (await client.request('blockchain.headers.subscribe', [])) as { height: number };
    this.tip = tipHeader.height;
    for (const chain of [0, 1] as Chain[]) {
      let start = 0;
      let lastUsed = this.used[chain] - 1;
      // Scan in batches until GAP addresses past the last used one are empty.
      while (start <= lastUsed + GAP) {
        const end = Math.max(lastUsed + GAP, start + GAP - 1);
        const infos: AddressInfo[] = [];
        for (let i = start; i <= end; i++) infos.push(this.address(chain, i));
        const results = await Promise.all(
          infos.map((a) => client.request('blockchain.scripthash.get_history', [a.scripthash]) as Promise<{ tx_hash: string; height: number }[]>),
        );
        results.forEach((h, i) => {
          this.histories.set(infos[i].scripthash, h);
          if (h.length) lastUsed = Math.max(lastUsed, infos[i].index);
        });
        start = end + 1;
      }
      this.used[chain] = lastUsed + 1;
    }
    // Silent payment outputs found earlier.
    await this.spLoad().catch(() => null);
    const spAddrs = [...this.addrs.values()].filter((a) => a.spTweak !== undefined);
    const spHist = await Promise.all(
      spAddrs.map((a) => client.request('blockchain.scripthash.get_history', [a.scripthash]) as Promise<{ tx_hash: string; height: number }[]>),
    );
    spAddrs.forEach((a, i) => this.histories.set(a.scripthash, spHist[i]));
    await this.saveState();
    await this.fetchTransactions();
  }

  private async tx(txid: string): Promise<btc.Transaction> {
    let t = this.txCache.get(txid);
    if (!t) {
      const raw = (await this.client!.request('blockchain.transaction.get', [txid])) as string;
      t = btc.Transaction.fromRaw(hex.decode(raw), { allowUnknownOutputs: true, allowUnknownInputs: true, disableScriptCheck: true });
      if (t.id !== txid) throw new Error('server sent a different transaction');
      this.txCache.set(txid, t);
    }
    return t;
  }

  private async fetchTransactions() {
    const ids = new Set<string>();
    for (const h of this.histories.values()) for (const e of h) ids.add(e.tx_hash);
    await Promise.all([...ids].map((id) => this.tx(id)));
  }

  private allHistory(): Map<string, number> {
    const heights = new Map<string, number>();
    for (const h of this.histories.values()) for (const e of h) heights.set(e.tx_hash, e.height);
    return heights;
  }

  /** Our unspent outputs, computed from the transactions (no extra server calls). */
  utxos(): OnchainUtxo[] {
    const heights = this.allHistory();
    const spent = new Set<string>();
    for (const txid of heights.keys()) {
      const t = this.txCache.get(txid);
      if (!t) continue;
      for (let i = 0; i < t.inputsLength; i++) {
        const input = t.getInput(i);
        spent.add(`${hex.encode(input.txid!)}:${input.index}`);
      }
    }
    const out: OnchainUtxo[] = [];
    for (const [txid, height] of heights) {
      const t = this.txCache.get(txid);
      if (!t) continue;
      for (let i = 0; i < t.outputsLength; i++) {
        const o = t.getOutput(i);
        const info = o.script ? this.addrs.get(scriptHash(o.script)) : undefined;
        if (info && !spent.has(`${txid}:${i}`)) out.push({ txid, vout: i, value: Number(o.amount), height, address: info });
      }
    }
    return out;
  }

  balance(): { confirmed: number; unconfirmed: number } {
    let confirmed = 0;
    let unconfirmed = 0;
    for (const u of this.utxos()) {
      if (u.height > 0) confirmed += u.value;
      else unconfirmed += u.value;
    }
    return { confirmed, unconfirmed };
  }

  private async blockTime(height: number): Promise<number | null> {
    if (height <= 0) return null;
    let t = this.headerTimes.get(height);
    if (t === undefined) {
      const header = (await this.client!.request('blockchain.block.header', [height])) as string;
      const b = hex.decode(header);
      t = b[68] | (b[69] << 8) | (b[70] << 16) | (b[71] << 24);
      t = t >>> 0;
      this.headerTimes.set(height, t);
    }
    return t;
  }

  /** History with net amounts, newest first. */
  async history(): Promise<OnchainTx[]> {
    const heights = this.allHistory();
    const list: OnchainTx[] = [];
    for (const [txid, height] of heights) {
      const t = this.txCache.get(txid);
      if (!t) continue;
      let ownIn = 0;
      let allInKnown = true;
      let allIn = 0;
      for (let i = 0; i < t.inputsLength; i++) {
        const input = t.getInput(i);
        const prevId = hex.encode(input.txid!);
        const prev = this.txCache.get(prevId);
        if (!prev) {
          allInKnown = false;
          continue;
        }
        const o = prev.getOutput(input.index!);
        allIn += Number(o.amount);
        if (o.script && this.addrs.has(scriptHash(o.script))) ownIn += Number(o.amount);
      }
      let ownOut = 0;
      let allOut = 0;
      const ours: string[] = [];
      const theirs: string[] = [];
      for (let i = 0; i < t.outputsLength; i++) {
        const o = t.getOutput(i);
        allOut += Number(o.amount);
        const info = o.script ? this.addrs.get(scriptHash(o.script)) : undefined;
        if (info) {
          ownOut += Number(o.amount);
          if (info.chain === 0) ours.push(info.address);
        } else {
          try {
            theirs.push(btc.Address(NET).encode(btc.OutScript.decode(o.script!)));
          } catch {
            // unknown output type
          }
        }
      }
      const net = ownOut - ownIn;
      list.push({
        txid,
        height,
        net,
        fee: ownIn > 0 && allInKnown ? allIn - allOut : null,
        time: await this.blockTime(height).catch(() => null),
        addresses: net >= 0 ? ours : theirs,
      });
    }
    // Unconfirmed first, then newest block first.
    const rank = (h: number) => (h <= 0 ? Number.MAX_SAFE_INTEGER : h);
    return list.sort((a, b) => rank(b.height) - rank(a.height));
  }

  private issued = -1;

  /**
   * The first receive address never used; with `fresh` the next one after the
   * last shown (staying inside the gap limit, so a restore still finds it).
   */
  receiveAddress(fresh: boolean): string {
    if (this.issued < this.used[0]) this.issued = this.used[0];
    else if (fresh) this.issued = Math.min(this.issued + 1, this.used[0] + GAP - 1);
    return this.address(0, this.issued).address;
  }

  private changeAddress(): AddressInfo {
    return this.address(1, this.used[1]);
  }

  /** sat/vB for about 2, 6 and 24 blocks (Electrum gives BTC/kB, -1 when unknown). */
  async feeRates(): Promise<{ fast: number; medium: number; slow: number }> {
    const client = await this.connect();
    const rate = async (blocks: number, fallback: number) => {
      const btcPerKb = (await client.request('blockchain.estimatefee', [blocks]).catch(() => -1)) as number;
      return btcPerKb > 0 ? Math.max(1, Math.round(btcPerKb * 1e5 * 10) / 10) : fallback;
    };
    const [fast, medium, slow] = await Promise.all([rate(2, 5), rate(6, 3), rate(24, 1)]);
    return { fast: Math.max(fast, medium), medium: Math.max(medium, slow), slow };
  }

  /**
   * Builds and signs a transaction. amount null sends everything (no change).
   * `outpoints` restricts the coins (coin control).
   */
  build(opts: { to: string; amount: number | null; feeRate: number; outpoints?: string[] }) {
    // Bech32 may come upper-case from a QR code; outputs compare lower-case.
    if (/^(bc|tb|bcrt|sp|tsp|sprt)1/i.test(opts.to)) opts = { ...opts, to: opts.to.toLowerCase() };
    // Silent payment: coins are chosen for a Taproot output of the same size,
    // whose real key depends on those coins and is put in before signing.
    const sp = isSpAddress(opts.to) ? decodeSpAddress(opts.to) : null;
    if (sp && sp.network !== (COIN === 0 ? 'mainnet' : 'regtest')) throw new Error('Silent payment address for another network.');
    const target = sp ? btc.p2tr(SP_PLACEHOLDER, undefined, NET).address! : opts.to;
    btc.Address(NET).decode(target);
    let coins = this.utxos();
    if (opts.outpoints?.length) coins = coins.filter((u) => opts.outpoints!.includes(`${u.txid}:${u.vout}`));
    if (!coins.length) throw new Error('No coins to spend.');
    const inputs = coins.map((u) => ({
      txid: hex.decode(u.txid),
      index: u.vout,
      // Silent payment coins are key-path Taproot outputs whose key is not a
      // BIP86 commitment, which btc-signer's estimator refuses: they enter coin
      // selection as a same-size placeholder and get their real script after.
      witnessUtxo: { script: u.address.spTweak !== undefined ? SP_PLACEHOLDER_TR.script : u.address.script, amount: BigInt(u.value) },
      ...(u.address.spTweak !== undefined ? { tapInternalKey: SP_PLACEHOLDER } : {}),
    }));
    const spCoins = new Map(coins.filter((u) => u.address.spTweak !== undefined).map((u) => [`${u.txid}:${u.vout}`, u]));
    const sweep = opts.amount === null;
    if (!sweep && (!Number.isInteger(opts.amount) || opts.amount! < DUST)) throw new Error(`At least ${DUST} sats.`);
    const change = this.changeAddress();
    const selected = btc.selectUTXO(inputs, sweep ? [] : [{ address: target, amount: BigInt(opts.amount!) }], sweep ? 'all' : 'default', {
      feePerByte: BigInt(Math.max(1, Math.ceil(opts.feeRate))),
      changeAddress: sweep ? target : change.address,
      createTx: true,
      network: NET,
    });
    if (!selected?.tx) throw new Error('Not enough funds for amount and fee.');
    const tx = selected.tx;
    for (let i = 0; i < tx.inputsLength; i++) {
      const input = tx.getInput(i);
      const coin = spCoins.get(`${hex.encode(input.txid!)}:${input.index}`);
      if (coin) tx.updateInput(i, { witnessUtxo: { script: coin.address.script, amount: BigInt(coin.value) }, tapInternalKey: undefined }, true);
    }
    let paymentScript = btc.OutScript.encode(btc.Address(NET).decode(target));
    if (sp) {
      const spIn = [];
      for (let i = 0; i < tx.inputsLength; i++) {
        const input = tx.getInput(i);
        const info = this.addrs.get(scriptHash(input.witnessUtxo!.script))!;
        spIn.push({ txid: hex.encode(input.txid!), vout: input.index!, privateKey: this.privateKey(info), taproot: info.spTweak !== undefined });
      }
      const real = p2trScript(spOutputKeys(spIn, [sp])[0]);
      const placeholder = hex.encode(paymentScript);
      for (let i = 0; i < tx.outputsLength; i++) {
        if (hex.encode(tx.getOutput(i).script!) === placeholder) tx.updateOutput(i, { script: real });
      }
      paymentScript = real;
    }
    this.signInputs(tx, [...Array(tx.inputsLength).keys()]);
    tx.finalize();
    const outputs = selected.outputs.map((o) => ({ address: (o as { address?: string }).address, amount: Number(o.amount) }));
    const sent = outputs.filter((o) => o.address === target).reduce((s, o) => s + o.amount, 0);
    const changeOut = sweep ? 0 : outputs.filter((o) => o.address === change.address).reduce((s, o) => s + o.amount, 0);
    let changeIndex: number | undefined;
    for (let i = 0; i < tx.outputsLength; i++) {
      if (!sweep && hex.encode(tx.getOutput(i).script!) === hex.encode(change.script)) changeIndex = i;
    }
    return {
      hex: tx.hex,
      txid: tx.id,
      fee: Number(selected.fee),
      amount: sent,
      change: changeOut,
      vsize: tx.vsize,
      tx,
      changeIndex,
      paymentScript,
      feeRate: Number(selected.fee) / tx.vsize,
    };
  }

  /**
   * Signs our inputs. P2WPKH through btc-signer; silent payment outputs are
   * Taproot outputs whose key is used as is (no BIP86 tweak), so their
   * key-path signature is made here.
   */
  private signInputs(tx: btc.Transaction, idxs: number[]) {
    let prevScripts: Uint8Array[] | null = null;
    let amounts: bigint[] = [];
    for (const i of idxs) {
      const input = tx.getInput(i);
      const info = this.addrs.get(scriptHash(input.witnessUtxo!.script));
      if (!info) throw new Error('unknown input');
      if (info.spTweak === undefined) {
        tx.signIdx(this.privateKey(info), i);
        continue;
      }
      if (!prevScripts) {
        prevScripts = [];
        amounts = [];
        for (let j = 0; j < tx.inputsLength; j++) {
          const u = tx.getInput(j).witnessUtxo;
          if (!u) throw new Error('input without utxo');
          prevScripts.push(u.script);
          amounts.push(u.amount);
        }
      }
      const hash = tx.preimageWitnessV1(i, prevScripts, btc.SigHash.DEFAULT, amounts);
      const key = this.privateKey(info);
      const sig = schnorr.sign(hash, key, btc.utils.randomPrivateKeyBytes());
      if (hex.encode(schnorr.getPublicKey(key)) !== hex.encode(info.script.slice(2))) throw new Error('silent payment key mismatch');
      tx.updateInput(i, { tapKeySig: sig }, true);
    }
  }

  /** What a payjoin may take from our change: one P2WPKH input at the original rate. */
  static payjoinMaxContribution(draft: ReturnType<OnchainWallet['build']>): number {
    if (draft.changeIndex === undefined) return 0;
    const max = Math.ceil(draft.feeRate * P2WPKH_INPUT_VSIZE);
    // Never so much that the change would become dust.
    return Math.max(0, Math.min(max, draft.change - DUST));
  }

  /**
   * BIP78: sends the signed draft to the recipient's payjoin endpoint, checks
   * and signs the proposal. Returns the transaction to broadcast; throws when
   * the payjoin is not possible (then broadcast the draft itself).
   */
  async payjoin(draft: ReturnType<OnchainWallet['build']>, url: string): Promise<{ hex: string; txid: string; fee: number; flow: PayjoinFlow }> {
    const req = {
      original: draft.tx,
      feeOutputIndex: draft.changeIndex,
      maxFeeContribution: BigInt(OnchainWallet.payjoinMaxContribution(draft)),
      // Rounded down to 0.1, so our own vsize estimate cannot make us refuse.
      minFeeRate: Math.floor(draft.feeRate * 10) / 10,
    };
    const proposal = await fetchProposal(url, req);
    const isOwn = (script: Uint8Array) => this.addrs.has(scriptHash(script));
    const check = checkProposal(draft.tx, proposal, req, isOwn, draft.paymentScript);
    this.signInputs(proposal, check.ourInputs);
    for (const i of check.ourInputs) proposal.finalizeIdx(i);
    if (!proposal.isFinal) throw new Error('payjoin: proposal not complete');
    checkSigned(draft.tx, proposal, check, req.minFeeRate);
    // Who put in what and where it went, for the result screen.
    let yours = 0;
    let theirs = 0;
    for (let i = 0; i < proposal.inputsLength; i++) {
      const v = Number(proposal.getInput(i).witnessUtxo!.amount);
      if (check.ourInputs.includes(i)) yours += v;
      else theirs += v;
    }
    let change = 0;
    let toReceiver = 0;
    for (let i = 0; i < proposal.outputsLength; i++) {
      const o = proposal.getOutput(i);
      if (isOwn(o.script!)) change += Number(o.amount);
      else toReceiver += Number(o.amount);
    }
    const fee = Number(proposal.fee);
    return { hex: proposal.hex, txid: proposal.id, fee, flow: { yours, theirs, toReceiver, change, fee } };
  }

  async broadcast(rawHex: string): Promise<string> {
    const client = await this.connect();
    const txid = (await client.request('blockchain.transaction.broadcast', [rawHex])) as string;
    // The change index moves on, so the next change address is fresh.
    this.used[1] += 1;
    await this.saveState();
    return txid;
  }

  /** Calls `onChange` when any of our addresses or the chain tip changes. */
  async watch(onChange: () => void): Promise<() => void> {
    const client = await this.connect();
    const offs = [client.on('blockchain.scripthash.subscribe', () => onChange()), client.on('blockchain.headers.subscribe', () => onChange())];
    const watched = [...this.addrs.values()].filter((a) => a.index < this.used[a.chain] + GAP);
    await Promise.all(watched.map((a) => client.request('blockchain.scripthash.subscribe', [a.scripthash]).catch(() => null)));
    return () => offs.forEach((off) => off());
  }
}
