import type { Channel, ChannelPolicy, ForwardEvent } from '@/lightning/types';

/** Slider and advice limits for the fee rate. */
export const MAX_PPM = 5000;
export const MAX_BASE_MSAT = 5000;

export type FeeAdvice = {
  ppm: number;
  /** Share of the channel on our side, 0..1. */
  outbound: number;
  peerPpm: number | null;
  /** Forwards that left through this channel in the window. */
  forwardsOut: number;
  /** Why: keys for the screen, in order. */
  reasons: ('scarce' | 'plenty' | 'balanced' | 'peer' | 'idle' | 'busy')[];
};

/** Rounds to a value people would type: 1 … 50 by 1, up to 500 by 5, beyond by 10. */
export function roundPpm(ppm: number): number {
  const step = ppm <= 50 ? 1 : ppm <= 500 ? 5 : 10;
  return Math.max(0, Math.min(MAX_PPM, Math.round(ppm / step) * step));
}

/**
 * Suggests a fee rate for one channel, the way many routing nodes set them by hand:
 * start from what the peer charges on its side (or our current rate), then
 * charge more when little liquidity is left on our side (it is scarce and
 * costs a rebalance) and less when most of it sits with us (it should move).
 * A channel that forwarded nothing gets a little cheaper, a busy one a little dearer.
 */
export function adviseFee(
  channel: Pick<Channel, 'localSats' | 'remoteSats' | 'chanId'>,
  current: ChannelPolicy | null,
  peer: ChannelPolicy | null,
  forwards: ForwardEvent[],
): FeeAdvice | null {
  const total = channel.localSats + channel.remoteSats;
  if (total === 0n) return null;
  const outbound = Number((channel.localSats * 1000n) / total) / 1000;
  const reasons: FeeAdvice['reasons'] = [];
  const peerPpm = peer && peer.feePpm > 0 ? peer.feePpm : null;
  let anchor = peerPpm ?? (current && current.feePpm > 0 ? current.feePpm : 100);
  if (peerPpm) reasons.push('peer');
  // A peer charging next to nothing says little; keep a sensible floor.
  anchor = Math.max(anchor, 25);

  // 2× when empty, 1× around half, 0.5× when full.
  const factor = outbound < 0.5 ? 2 - 2 * outbound : 1.5 - outbound;
  reasons.push(outbound < 0.25 ? 'scarce' : outbound > 0.75 ? 'plenty' : 'balanced');

  const forwardsOut = channel.chanId ? forwards.filter((f) => f.chanIdOut === channel.chanId).length : 0;
  let activity = 1;
  if (forwardsOut === 0 && outbound > 0.4) {
    activity = 0.8;
    reasons.push('idle');
  } else if (forwardsOut >= 20) {
    activity = 1.15;
    reasons.push('busy');
  }
  return { ppm: Math.max(1, roundPpm(anchor * factor * activity)), outbound, peerPpm, forwardsOut, reasons };
}
