import type { Channel, ForwardEvent, SendQuote, WalletBackend, WalletPayment } from './types';

/**
 * Made-up wallet for screenshots only (see src/lib/demo.ts). Amounts stay
 * small (well under 2,000 EUR); addresses are well-known test values.
 */
const H = 3600;
const now = () => Math.floor(Date.now() / 1000);
// BIP84 test vector address and silent payment test vector address.
const ADDRESS = 'bc1qcr8te4kr609gcawutmrza0j4xv80jy8z306fyu';
const SP = 'sp1qqgste7k9hx0qftg6qmwlkqtwuy6cycyavzmzj85c6qdfhjdpdjtdgqjuexzk6murw56suy3e0rd2cgqvycxttddwsvgxe2usfpxumr70xc9pkqwv';

function payments(): WalletPayment[] {
  const t = now();
  const p = (id: string, direction: 'in' | 'out', rail: 'lightning' | 'onchain', sats: number, hoursAgo: number, description?: string, fee = 0): WalletPayment => ({
    id,
    direction,
    state: 'complete',
    rail,
    amountSats: BigInt(sats),
    feeSats: BigInt(fee),
    timestamp: t - hoursAgo * H,
    description,
    confirmations: rail === 'onchain' ? 12 : undefined,
  });
  return [
    p('d1', 'out', 'lightning', 4_200, 0.4, 'Coffee at the meetup', 2),
    p('d2', 'in', 'lightning', 21_000, 3, 'Zap: thanks for the translation'),
    p('d3', 'in', 'onchain', 150_000, 26, 'Silent payment'),
    p('d4', 'out', 'onchain', 79_990, 50, 'Payjoin to the shop', 427),
    p('d5', 'out', 'lightning', 12_500, 74, 'Podcast boost', 3),
    p('d6', 'in', 'lightning', 5_000, 98, 'Refund'),
  ];
}

const PEERS = ['ACINQ', 'Kraken', 'WalletOfSatoshi', 'Boltz', 'LNBig'];

/** Made-up forwards over `days` days ending `endDaysAgo` days ago; some in bursts over the same route. */
function forwards(days: number, endDaysAgo: number): ForwardEvent[] {
  const end = now() - endDaysAgo * 86400;
  const out: ForwardEvent[] = [];
  // Deterministic pseudo random, so screenshots stay the same.
  let seed = days * 7 + endDaysAgo * 13 + 1;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const count = Math.round(days * (endDaysAgo ? 5 : 6));
  for (let i = 0; i < count; i++) {
    const t = end - Math.floor(rnd() * days * 86400);
    const a = Math.floor(rnd() * PEERS.length);
    const b = (a + 1 + Math.floor(rnd() * (PEERS.length - 1))) % PEERS.length;
    const burst = rnd() < 0.2 ? 2 + Math.floor(rnd() * 3) : 1;
    for (let j = 0; j < burst; j++) {
      const amount = BigInt(5_000 + Math.floor(rnd() * 400_000));
      const feeMsat = (amount * BigInt(200 + Math.floor(rnd() * 600))) / 1000n + 1000n;
      out.push({
        timestamp: t - j * 40,
        amountInSats: amount + feeMsat / 1000n,
        amountOutSats: amount,
        feeMsat,
        channelIn: PEERS[a],
        channelOut: PEERS[b],
        chanIdIn: String(900_000_000_000 + a),
        chanIdOut: String(900_000_000_000 + b),
      });
    }
  }
  return out.filter((f) => f.timestamp > end - days * 86400).sort((x, y) => y.timestamp - x.timestamp);
}

function channels(): Channel[] {
  return PEERS.map((alias, i) => ({
    channelPoint: `${'ab'.repeat(32)}:${i}`,
    remotePubkey: `02${String(i).repeat(64)}`.slice(0, 66),
    alias,
    state: i === 4 ? 'inactive' : 'active',
    capacitySats: 2_000_000n,
    localSats: BigInt(400_000 + i * 250_000),
    remoteSats: BigInt(1_600_000 - i * 250_000),
    private: i === 3,
    chanId: String(900_000_000_000 + i),
  }));
}

export async function createDemoBackend(): Promise<WalletBackend> {
  const quote = (destination: string, amount: bigint, onchain: boolean): SendQuote => ({
    kind: onchain ? 'onchain' : 'lightning',
    destination,
    amountSats: amount,
    feeSats: onchain ? 427n : 3n,
    details: onchain ? [{ key: 'feeRate', text: '3 sat/vB' }, { key: 'payjoinFee', sats: 204n }] : undefined,
    confirm: async () =>
      onchain
        ? {
            state: 'pending',
            txid: '6f1c0b6d2a8e4b5c9d7e3f1a2b4c6d8e0f1a3b5c7d9e1f2a4b6c8d0e2f4a6b8c',
            payjoin: 'used',
            payjoinFlow: { yours: 100_000n, theirs: 50_000n, toReceiver: 79_990n + 50_000n, change: 19_583n, fee: 427n },
          }
        : { state: 'complete' },
  });
  return {
    info: { label: 'demo', network: 'mainnet', sendTargets: ['lightning', 'bitcoin'], onchainReceive: true, silentPayments: true },
    async getSnapshot() {
      return {
        balanceSats: 1_284_500n,
        breakdown: { lightningSats: 842_000n, onchainSats: 442_500n, onchainPendingSats: 0n },
        payments: payments(),
        lastSyncedAt: new Date(),
      };
    },
    async createInvoice() {
      return {
        invoice:
          'lnbc210u1pjdemo0pp5qqqsyqcyq5rqwzqfqqqsyqcyq5rqwzqfqqqsyqcyq5rqwzqfqypqdq5xysxxatsyp3k7enxv4jsxqzpusp5zyg3zyg3zyg3zyg3zyg3zyg3zyg3zyg3zyg3zyg3zyg3zyg3zygs9qrsgq3w6tsf0yd2dfg3e0g4hjx8qwnds8ev0hwgxcztj0xyu3vjmzm6rcz8wuce7mqhhm0uchk6g7v7dzv5y9e7wlqe6wrftp8eecezy6sqdemo',
        feeSats: 0n,
      };
    },
    async getOnchainAddress() {
      return ADDRESS;
    },
    silentPayments: {
      address: () => SP,
      status: () => ({ birthday: 925_000, scanned: 978_812, tip: 978_812, coins: 1, scanning: false, paused: false, waitingForWifi: false, error: null }),
      rescanFrom: async () => {},
      pause: async () => {},
      resume: async () => {},
    },
    async estimateFees() {
      return [
        { speed: 'fast', targetBlocks: 2, satPerVbyte: 6 },
        { speed: 'medium', targetBlocks: 6, satPerVbyte: 3 },
        { speed: 'slow', targetBlocks: 24, satPerVbyte: 1 },
      ];
    },
    async prepareSend({ destination, amountSats }) {
      return quote(destination, amountSats ?? 21_000n, false);
    },
    async prepareOnchainSend(req) {
      return quote(req.address, req.amountSats ?? 79_990n, true);
    },
    async listUtxos() {
      return [];
    },
    channels: {
      list: async () => channels(),
      open: async () => {
        throw new Error('demo');
      },
      close: async () => {
        throw new Error('demo');
      },
      policies: async () =>
        Object.fromEntries(channels().map((c, i) => [c.channelPoint, { baseFeeMsat: 1000n, feePpm: 150 + i * 100 }])),
      updatePolicy: async () => {},
      peerPolicy: async (c) => ({ baseFeeMsat: 0n, feePpm: 200 + (Number(c.chanId?.slice(-1)) || 0) * 150 }),
    },
    routing: {
      status: async () => ({
        alias: 'Raijin Demo',
        pubkey: '02' + 'c0ffee'.repeat(10) + 'abcd',
        version: '0.20.0-beta commit=v0.20.0',
        blockHeight: 978_812,
        syncedToChain: true,
        syncedToGraph: true,
        activeChannels: 4,
        inactiveChannels: 1,
        pendingChannels: 0,
        peers: 9,
        uris: [],
      }),
      summary: async () => ({ daySats: 412n, weekSats: 2_871n, monthSats: 11_904n, channelCount: 5, averageFeePpm: 420 }),
      forwards: async (days, endDaysAgo = 0) => forwards(days, endDaysAgo),
    },
    async subscribe() {
      return () => {};
    },
    async disconnect() {},
  };
}
