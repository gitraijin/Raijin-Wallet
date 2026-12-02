import type { SendQuote, WalletBackend, WalletPayment } from './types';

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
    async subscribe() {
      return () => {};
    },
    async disconnect() {},
  };
}
