/**
 * Payjoin sender (BIP78). The recipient's BIP21 link carries a `pj=`
 * endpoint; we send it our signed transaction (the "original"), the
 * recipient adds one of its own coins and sends back a proposal, which we
 * check strictly, sign and broadcast. Onlookers can then no longer assume
 * that all inputs belong to the sender.
 *
 * Anything wrong with the endpoint or the proposal falls back to the
 * original transaction, as BIP78 asks: the payment always goes out.
 *
 * We always disable output substitution: the recipient may add to the
 * payment output, never move it to another script.
 */
import * as btc from '@scure/btc-signer';
import { base64, hex } from '@scure/base';

import { rawRequest } from '@/lightning/http';

export type PayjoinTarget = { url: string };

/** vsize of a P2WPKH input: what one more input costs at a fee rate. */
export const P2WPKH_INPUT_VSIZE = 68;

let allowPlainHttpForTests = false;
/** Tests only: a local receiver on http://127.0.0.1. Never called by the app. */
export function allowPlainHttpPayjoinForTests() {
  allowPlainHttpForTests = true;
}

/** BIP78: the endpoint must be https, or http to an onion service. */
export function payjoinEndpointOk(url: string): boolean {
  const m = /^(https?):\/\/([^/?#]+)/i.exec(url.trim());
  if (!m) return false;
  const host = m[2].replace(/:\d+$/, '').toLowerCase();
  if (m[1].toLowerCase() === 'https') return true;
  return host.endsWith('.onion') || (allowPlainHttpForTests && host === '127.0.0.1');
}

export type PayjoinRequest = {
  /** Original, finalized PSBT. */
  original: btc.Transaction;
  /** Index of our change output in the original, if there is one. */
  feeOutputIndex: number | undefined;
  /** What we allow the recipient to take from our change for its extra input's fee. */
  maxFeeContribution: bigint;
  /** sat/vB the final transaction must at least pay (the original's rate). */
  minFeeRate: number;
};

/** Sends the original PSBT to the endpoint and returns the recipient's proposal. */
export async function fetchProposal(url: string, req: PayjoinRequest): Promise<btc.Transaction> {
  if (!payjoinEndpointOk(url)) throw new Error('payjoin endpoint must be https or onion');
  const q = new URLSearchParamsLite();
  q.set('v', '1');
  if (req.feeOutputIndex !== undefined && req.maxFeeContribution > 0n) {
    q.set('additionalfeeoutputindex', String(req.feeOutputIndex));
    q.set('maxadditionalfeecontribution', String(req.maxFeeContribution));
  }
  q.set('disableoutputsubstitution', 'true');
  q.set('minfeerate', String(req.minFeeRate));
  const endpoint = url + (url.includes('?') ? '&' : '?') + q.toString();
  const res = await rawRequest(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain', Accept: 'text/plain' },
    body: base64.encode(req.original.toPSBT()),
    timeoutMs: 60_000,
  });
  if (!res.ok) {
    let reason = `HTTP ${res.status}`;
    try {
      const j = JSON.parse(res.text) as { errorCode?: string; message?: string };
      reason = j.errorCode ?? j.message ?? reason;
    } catch {
      // not JSON
    }
    throw new Error(`payjoin refused: ${reason}`);
  }
  return btc.Transaction.fromPSBT(base64.decode(res.text.trim()), {
    allowUnknownOutputs: true,
    allowUnknownInputs: true,
    disableScriptCheck: true,
  });
}

/** React Native's URLSearchParams is incomplete; this is all we need. */
class URLSearchParamsLite {
  private pairs: [string, string][] = [];
  set(k: string, v: string) {
    this.pairs.push([k, v]);
  }
  toString() {
    return this.pairs.map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join('&');
  }
}

const outpoint = (i: { txid?: Uint8Array; index?: number }) => `${hex.encode(i.txid!)}:${i.index}`;
const sameBytes = (a?: Uint8Array, b?: Uint8Array) => !!a && !!b && a.length === b.length && a.every((x, i) => x === b[i]);
const isP2wpkh = (s?: Uint8Array) => !!s && s.length === 22 && s[0] === 0x00 && s[1] === 0x14;

export type ProposalCheck = {
  /** Inputs the recipient added (indexes in the proposal). */
  theirInputs: number[];
  /** Our inputs in the proposal (indexes), to sign. */
  ourInputs: number[];
  /** sats taken from our change for the recipient's extra input. */
  contribution: bigint;
};

/**
 * The BIP78 sender checks. Throws on anything not allowed; puts our coins'
 * witnessUtxo back into the proposal (the recipient may strip it).
 */
export function checkProposal(
  original: btc.Transaction,
  proposal: btc.Transaction,
  req: PayjoinRequest,
  isOwnScript: (script: Uint8Array) => boolean,
  paymentScript: Uint8Array,
): ProposalCheck {
  if (proposal.version !== original.version) throw new Error('payjoin: version changed');
  if (proposal.lockTime !== original.lockTime) throw new Error('payjoin: locktime changed');

  // Inputs
  const ours = new Map<string, { seq: number; utxo: { script: Uint8Array; amount: bigint } }>();
  let ourSeq: number | undefined;
  for (let i = 0; i < original.inputsLength; i++) {
    const inp = original.getInput(i);
    if (!isP2wpkh(inp.witnessUtxo?.script)) throw new Error('payjoin: only for P2WPKH coins');
    ours.set(outpoint(inp), { seq: inp.sequence!, utxo: inp.witnessUtxo! });
    ourSeq = inp.sequence;
  }
  const seen = new Set<string>();
  const theirInputs: number[] = [];
  const ourInputs: number[] = [];
  for (let i = 0; i < proposal.inputsLength; i++) {
    const inp = proposal.getInput(i);
    const key = outpoint(inp);
    const mine = ours.get(key);
    if (mine) {
      if (seen.has(key)) throw new Error('payjoin: input twice');
      seen.add(key);
      if (inp.sequence !== mine.seq) throw new Error('payjoin: our input sequence changed');
      if (inp.finalScriptWitness?.length || inp.finalScriptSig?.length || inp.partialSig?.length)
        throw new Error('payjoin: our input already signed');
      proposal.updateInput(i, { witnessUtxo: mine.utxo }, true);
      ourInputs.push(i);
    } else {
      const script = inp.witnessUtxo?.script;
      if (!inp.witnessUtxo) throw new Error('payjoin: recipient input without utxo');
      if (isOwnScript(script!)) throw new Error('payjoin: recipient added one of our coins');
      if (!inp.finalScriptWitness?.length) throw new Error('payjoin: recipient input not signed');
      if (!isP2wpkh(script)) throw new Error('payjoin: recipient input of another type');
      if (inp.sequence !== ourSeq) throw new Error('payjoin: recipient input sequence differs');
      theirInputs.push(i);
    }
  }
  if (seen.size !== ours.size) throw new Error('payjoin: one of our inputs is missing');

  // Outputs: every original output must still be there (matched by script).
  const used = new Set<number>();
  let contribution = 0n;
  for (let o = 0; o < original.outputsLength; o++) {
    const want = original.getOutput(o);
    let found = -1;
    for (let p = 0; p < proposal.outputsLength; p++) {
      if (!used.has(p) && sameBytes(proposal.getOutput(p).script, want.script)) {
        found = p;
        break;
      }
    }
    if (found < 0) throw new Error('payjoin: an output is missing');
    used.add(found);
    const got = proposal.getOutput(found).amount!;
    if (o === req.feeOutputIndex) {
      if (got > want.amount!) throw new Error('payjoin: change grew');
      contribution = want.amount! - got;
      if (contribution > req.maxFeeContribution) throw new Error('payjoin: takes too much from our change');
    } else if (sameBytes(want.script, paymentScript)) {
      if (got < want.amount!) throw new Error('payjoin: payment output decreased');
    } else if (got !== want.amount) {
      throw new Error('payjoin: an output changed');
    }
  }
  // Outputs the recipient added must not be ours (we never asked for them).
  for (let p = 0; p < proposal.outputsLength; p++) {
    if (!used.has(p) && isOwnScript(proposal.getOutput(p).script!)) throw new Error('payjoin: unexpected output to us');
  }

  // Our contribution may only pay for the inputs the recipient added.
  const allowed = BigInt(Math.ceil(req.minFeeRate * P2WPKH_INPUT_VSIZE)) * BigInt(theirInputs.length);
  if (contribution > allowed) throw new Error('payjoin: contribution larger than the added inputs cost');
  return { theirInputs, ourInputs, contribution };
}

/**
 * After we signed our inputs: the contribution must go to the fee only, and
 * the transaction must still pay at least the original rate.
 */
export function checkSigned(original: btc.Transaction, final: btc.Transaction, check: ProposalCheck, minFeeRate: number) {
  const feeDiff = final.fee - original.fee;
  if (check.contribution > feeDiff) throw new Error('payjoin: our contribution does not go to the fee');
  if (Number(final.fee) / final.vsize < minFeeRate - 0.01) throw new Error('payjoin: fee rate too low');
}
