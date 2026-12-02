/**
 * The on-chain wallet as a WalletBackend, so screens treat it like any other
 * wallet: balance, history, receive (address), send (prepare → confirm),
 * fee suggestions, coin control. Lightning is not available here.
 *
 * Connection string: raijin-onchain://bip84 (holds no secret; the keys come
 * from the app's seed in secure storage).
 */
import { parsePaymentInput } from '@/lib/bitcoin';
import type { FeeEstimate, OnchainSendRequest, SendQuote, SendResult, Utxo, WalletBackend, WalletPayment, WalletSnapshot } from '@/lightning/types';

import { loadSeed, parseOnchainUri, stateKey } from './keys';
import { payjoinEndpointOk } from './payjoin';
import { isSpAddress } from './silentpayments';
import { OnchainWallet } from './wallet';

export const ONCHAIN_URI = 'raijin-onchain://bip84';

export async function createOnchainBackend(uri: string): Promise<WalletBackend> {
  const keys = parseOnchainUri(uri);
  const { seed, account } = await loadSeed(keys);
  const wallet = await OnchainWallet.open(seed, account, stateKey(keys));
  // Verifies that a server is reachable (adding the wallet fails otherwise).
  await wallet.sync();
  let lastSync = new Date();
  let syncing: Promise<void> | null = null;
  const listeners = new Set<() => void>();

  // Silent payments: scan new blocks in the background after every sync.
  let spScanning = false;
  let spError: string | null = null;
  const spScan = () => {
    if (spScanning) return;
    spScanning = true;
    wallet
      .spScan()
      .then((added) => {
        spError = null;
        if (added) listeners.forEach((l) => l());
      })
      .catch((e) => {
        spError = e instanceof Error ? e.message : String(e);
      })
      .finally(() => {
        spScanning = false;
      });
  };

  const sync = () => {
    if (!syncing) {
      syncing = wallet
        .sync()
        .then(() => {
          lastSync = new Date();
          spScan();
        })
        .finally(() => {
          syncing = null;
        });
    }
    return syncing;
  };

  const quote = (
    destination: string,
    draft: ReturnType<OnchainWallet['build']>,
    rate: number,
    payjoinUrl: string | undefined,
  ): SendQuote => {
    // No payjoin to a silent payment: the output key depends on the original inputs.
    const pj = payjoinUrl && payjoinEndpointOk(payjoinUrl) && !isSpAddress(destination) ? payjoinUrl : undefined;
    const details: SendQuote['details'] = [{ key: 'feeRate', text: `${rate} sat/vB` }];
    if (pj) details.push({ key: 'payjoinFee', sats: BigInt(OnchainWallet.payjoinMaxContribution(draft)) });
    return {
      kind: 'onchain',
      destination,
      amountSats: BigInt(draft.amount),
      feeSats: BigInt(draft.fee),
      details,
      confirm: async () => {
        let payjoin: 'used' | 'fallback' | undefined;
        let payjoinFlow: SendResult['payjoinFlow'];
        let txid: string | undefined;
        if (pj) {
          try {
            const joined = await wallet.payjoin(draft, pj);
            txid = await wallet.broadcast(joined.hex);
            payjoin = 'used';
            const f = joined.flow;
            payjoinFlow = {
              yours: BigInt(f.yours),
              theirs: BigInt(f.theirs),
              toReceiver: BigInt(f.toReceiver),
              change: BigInt(f.change),
              fee: BigInt(f.fee),
            };
          } catch {
            // BIP78: whatever went wrong, the original transaction goes out.
            payjoin = 'fallback';
          }
        }
        if (!txid) txid = await wallet.broadcast(draft.hex);
        void sync().catch(() => {});
        return { state: 'pending', txid, payjoin, payjoinFlow };
      },
    };
  };

  const prepareOnchainSend = async (req: OnchainSendRequest): Promise<SendQuote> => {
    await sync();
    const draft = wallet.build({
      to: req.address,
      amount: req.sendAll ? null : Number(req.amountSats ?? 0n),
      feeRate: req.satPerVbyte,
      outpoints: req.outpoints,
    });
    return quote(req.address, draft, req.satPerVbyte, req.payjoinUrl);
  };

  return {
    info: {
      label: keys.kind === 'own' ? 'bitcoin // own words' : `bitcoin // account ${keys.account + 1}`,
      network: 'mainnet',
      sendTargets: ['bitcoin'],
      onchainReceive: true,
      silentPayments: true,
    },

    async getSnapshot(): Promise<WalletSnapshot> {
      await sync();
      const { confirmed, unconfirmed } = wallet.balance();
      const history = await wallet.history();
      const payments: WalletPayment[] = history.map((tx) => {
        const out = tx.net < 0;
        const fee = out ? (tx.fee ?? 0) : 0;
        return {
          id: tx.txid,
          direction: out ? 'out' : 'in',
          state: tx.height > 0 ? 'complete' : 'pending',
          rail: 'onchain',
          amountSats: BigInt(out ? -tx.net - fee : tx.net),
          feeSats: BigInt(fee),
          timestamp: tx.time ?? Math.floor(lastSync.getTime() / 1000),
          txid: tx.txid,
          confirmations: tx.height > 0 ? wallet.tip - tx.height + 1 : 0,
          addresses: tx.addresses,
        };
      });
      return {
        balanceSats: BigInt(confirmed),
        breakdown: { lightningSats: 0n, onchainSats: BigInt(confirmed), onchainPendingSats: BigInt(unconfirmed) },
        payments,
        lastSyncedAt: lastSync,
      };
    },

    async createInvoice() {
      throw new Error('This is an on-chain wallet: receive with a bitcoin address.');
    },

    async getOnchainAddress(fresh: boolean) {
      return wallet.receiveAddress(fresh);
    },

    silentPayments: {
      address: () => wallet.spAddress(),
      status: () => {
        const s = wallet.spStatus();
        return s ? { ...s, tip: wallet.tip, scanning: spScanning, error: spError } : null;
      },
      rescanFrom: async (height: number) => {
        await wallet.spPause();
        await wallet.spRescanFrom(height);
        spScan();
      },
      pause: () => wallet.spPause(),
      resume: async () => {
        await wallet.spResume();
        spScan();
      },
    },

    async estimateFees(): Promise<FeeEstimate[]> {
      const r = await wallet.feeRates();
      return [
        { speed: 'fast', targetBlocks: 2, satPerVbyte: r.fast },
        { speed: 'medium', targetBlocks: 6, satPerVbyte: r.medium },
        { speed: 'slow', targetBlocks: 24, satPerVbyte: r.slow },
      ];
    },

    async prepareSend(request) {
      const input = parsePaymentInput(request.destination);
      if (input.type !== 'onchain') throw new Error('This is an on-chain wallet: paste a bitcoin address.');
      const rates = await wallet.feeRates();
      return prepareOnchainSend({
        address: input.silentPayment ?? input.address,
        amountSats: request.amountSats ?? input.amountSats,
        sendAll: false,
        satPerVbyte: rates.medium,
        payjoinUrl: input.payjoin,
      });
    },

    prepareOnchainSend,

    async listUtxos(): Promise<Utxo[]> {
      await sync();
      return wallet.utxos().map((u) => ({
        outpoint: `${u.txid}:${u.vout}`,
        amountSats: BigInt(u.value),
        address: u.address.address,
        confirmations: u.height > 0 ? wallet.tip - u.height + 1 : 0,
      }));
    },

    async subscribe(onChange) {
      listeners.add(onChange);
      let stop: (() => void) | null = null;
      let alive = true;
      // Reconnect when the server goes away (another server is tried).
      const start = async () => {
        try {
          stop = await wallet.watch(onChange);
          if (wallet.client) {
            wallet.client.onClose = () => {
              if (!alive) return;
              setTimeout(() => {
                if (alive) void sync().then(start, () => setTimeout(start, 30_000));
              }, 3000);
            };
          }
        } catch {
          if (alive) setTimeout(start, 30_000);
        }
      };
      await start();
      return () => {
        alive = false;
        listeners.delete(onChange);
        stop?.();
      };
    },

    async disconnect() {
      wallet.disconnect();
    },
  };
}
