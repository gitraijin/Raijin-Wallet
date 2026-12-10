// Usage: put your nostr+walletconnect:// link into ~/nwc-uri.txt, then: node .nwc-diag.mjs
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { NWCClient } from '@getalby/sdk/nwc';
const uri = readFileSync(`${homedir()}/nwc-uri.txt`, 'utf8').trim();
const client = new NWCClient({ nostrWalletConnectUrl: uri });
console.log('relays:', client.relayUrls ?? client.options?.relayUrls, 'wallet pubkey:', client.walletPubkey.slice(0, 12) + '…');
const time = async (name, fn) => { const t = Date.now();
  try { const r = await fn(); console.log(`${name}: OK in ${Date.now() - t} ms`, r); }
  catch (e) { console.log(`${name}: FAILED after ${Date.now() - t} ms:`, e?.message ?? e, e?.code ?? ''); } };
await time('info event (13194)', () => client.getWalletServiceInfo());
await time('get_info (10 s, like the app)', () => client.getInfo().then((i) => ({ alias: i.alias, methods: i.methods })));
await time('get_info (60 s)', () => client.executeNip47Request('get_info', {}, (r) => !!r.methods, { replyTimeout: 60000 }).then((i) => ({ methods: i.methods })));
await time('get_balance', () => client.getBalance());
client.close(); process.exit(0);
