import type { Channel, ForwardEvent } from '@/lightning/types';

/**
 * Forwards that took the same way (same channel in, same channel out) within
 * this many seconds of each other are shown as one line: a payment split into
 * parts, or a burst through the same route.
 */
export const GROUP_GAP_SECONDS = 300;

export type ForwardGroup = {
  key: string;
  channelIn: string;
  channelOut: string;
  /** Newest first, like the list. */
  events: ForwardEvent[];
  /** Newest and oldest timestamp of the group. */
  last: number;
  first: number;
  amountOutSats: bigint;
  feeMsat: bigint;
};

const routeOf = (f: ForwardEvent) => `${f.chanIdIn ?? f.channelIn}>${f.chanIdOut ?? f.channelOut}`;

/** Groups forwards (newest first) by route and time; groups come out newest first. */
export function groupForwards(forwards: ForwardEvent[], gapSeconds = GROUP_GAP_SECONDS): ForwardGroup[] {
  const sorted = [...forwards].sort((a, b) => b.timestamp - a.timestamp);
  const groups: ForwardGroup[] = [];
  // Per route the group still open for joining (its oldest event is within the gap).
  const open = new Map<string, ForwardGroup>();
  for (const f of sorted) {
    const route = routeOf(f);
    const group = open.get(route);
    if (group && group.first - f.timestamp <= gapSeconds) {
      group.events.push(f);
      group.first = f.timestamp;
      group.amountOutSats += f.amountOutSats;
      group.feeMsat += f.feeMsat;
      continue;
    }
    const fresh: ForwardGroup = {
      key: `${route}@${f.timestamp}`,
      channelIn: f.channelIn,
      channelOut: f.channelOut,
      events: [f],
      last: f.timestamp,
      first: f.timestamp,
      amountOutSats: f.amountOutSats,
      feeMsat: f.feeMsat,
    };
    open.set(route, fresh);
    groups.push(fresh);
  }
  return groups;
}

export type PeerEarnings = { name: string; feeMsat: bigint; count: number; volumeSats: bigint };

/** Fees per outgoing channel (where LND books the fee), most earned first. */
export function earningsByPeer(forwards: ForwardEvent[]): PeerEarnings[] {
  const map = new Map<string, PeerEarnings>();
  for (const f of forwards) {
    const key = f.chanIdOut ?? f.channelOut;
    const entry = map.get(key) ?? { name: f.channelOut, feeMsat: 0n, count: 0, volumeSats: 0n };
    entry.feeMsat += f.feeMsat;
    entry.count += 1;
    entry.volumeSats += f.amountOutSats;
    map.set(key, entry);
  }
  return [...map.values()].sort((a, b) => (b.feeMsat > a.feeMsat ? 1 : b.feeMsat < a.feeMsat ? -1 : b.count - a.count));
}

/**
 * Fees per bucket for the bar chart: hours for one day, otherwise days.
 * The last bucket is the current one.
 */
export function feeBuckets(forwards: ForwardEvent[], days: number, nowSeconds: number): bigint[] {
  const size = days === 1 ? 3600 : 86400;
  const count = days === 1 ? 24 : days;
  const current = Math.floor(nowSeconds / size);
  const buckets = new Array<bigint>(count).fill(0n);
  for (const f of forwards) {
    const index = count - 1 - (current - Math.floor(f.timestamp / size));
    if (index >= 0 && index < count) buckets[index] += f.feeMsat;
  }
  return buckets;
}

/** Change in percent from `before` to `now`; null when there is nothing to compare with. */
export function changePercent(now: bigint, before: bigint): number | null {
  if (before === 0n) return null;
  return Number(((now - before) * 1000n) / before) / 10;
}

export type Liquidity = { localSats: bigint; remoteSats: bigint; active: number; total: number };

export function liquidityOf(channels: Channel[]): Liquidity {
  const open = channels.filter((c) => c.state === 'active' || c.state === 'inactive');
  return {
    localSats: open.reduce((s, c) => s + c.localSats, 0n),
    remoteSats: open.reduce((s, c) => s + c.remoteSats, 0n),
    active: open.filter((c) => c.state === 'active').length,
    total: open.length,
  };
}
