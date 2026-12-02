import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, View, StyleSheet } from 'react-native';

import { InvoiceStatus } from '@/components/InvoiceStatus';
import { QrBlock } from '@/components/QrBlock';
import { Button, ErrorText, Header, Input, Label, Mono, Screen, Segmented } from '@/components/ui';
import type { SilentPaymentsStatus } from '@/lightning/types';
import { errorMessage } from '@/lib/format';
import { DEFAULT_SP_SERVER, getSpServer, spScanEstimate } from '@/onchain/spscan';
import { useT } from '@/preferences/PreferencesContext';
import { useAmount } from '@/preferences/useAmount';
import { makeStyles, space, useTheme } from '@/theme';
import { useWallet } from '@/wallet/WalletContext';

type Mode = 'lightning' | 'onchain';

export default function Receive() {
  const { backend } = useWallet();
  const t = useT();
  const [mode, setMode] = useState<Mode>('lightning');

  const options: { value: Mode; label: string }[] = [];
  // The on-chain wallet has no Lightning.
  if (backend?.info.sendTargets.includes('lightning') ?? true) options.push({ value: 'lightning', label: 'ϟ Lightning' });
  if (backend?.info.onchainReceive) options.push({ value: 'onchain', label: '₿ On-chain' });
  const active = options.some((o) => o.value === mode) ? mode : (options[0]?.value ?? 'lightning');

  return (
    <Screen scroll>
      <Header title={t('receive.title')} />
      {options.length > 1 ? <Segmented options={options} value={active} onChange={setMode} /> : null}
      {active === 'onchain' ? <OnchainReceive /> : <LightningReceive />}
    </Screen>
  );
}

function LightningReceive() {
  const styles = useStyles();
  const { backend } = useWallet();
  const t = useT();
  const btc = useAmount();
  const [amount, setAmount] = useState('');
  const [description, setDescription] = useState('');
  const [invoice, setInvoice] = useState<{ value: string; fee: bigint; sats?: bigint } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const amountSats = btc.parse(amount);
  const amountInvalid = amount.trim() !== '' && amountSats === undefined;
  const amountFiat = amountSats ? btc.fiat(amountSats) : null;

  const createInvoice = async () => {
    if (!backend) return;
    setBusy(true);
    setError(null);
    try {
      const response = await backend.createInvoice({
        amountSats,
        description: description.trim(),
      });
      setInvoice({ value: response.invoice, fee: response.feeSats, sats: amountSats });
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  if (invoice) {
    const fiat = invoice.sats ? btc.fiat(invoice.sats) : null;
    return (
      <View style={styles.block}>
        <Label>
          {invoice.sats !== undefined
            ? t('receive.invoiceAmount', { amount: btc.format(invoice.sats) })
            : t('receive.invoiceAny')}
        </Label>
        {fiat ? <Mono style={styles.hint}>{fiat}</Mono> : null}
        <QrBlock value={invoice.value} uri={`lightning:${invoice.value}`} />
        <InvoiceStatus invoice={invoice.value} amountSats={invoice.sats} />
        {invoice.fee > 0n ? (
          <Label>{t('receive.fee', { amount: btc.format(invoice.fee) })}</Label>
        ) : null}
        <Button label={t('receive.newInvoice')} variant="secondary" onPress={() => setInvoice(null)} />
      </View>
    );
  }

  return (
    <View style={styles.block}>
      <View style={styles.field}>
        <Label>{t('receive.amount', { unit: btc.unitLabel })}</Label>
        <Input
          value={amount}
          onChangeText={setAmount}
          keyboardType={btc.keyboardType}
          placeholder={btc.placeholder}
        />
        {amountFiat ? <Mono style={styles.hint}>{amountFiat}</Mono> : null}
      </View>
      <View style={styles.field}>
        <Label>{t('receive.description')}</Label>
        <Input
          value={description}
          onChangeText={setDescription}
          placeholder={t('receive.descriptionPlaceholder')}
          maxLength={200}
        />
      </View>
      {amountInvalid ? <ErrorText>{t(btc.invalidKey)}</ErrorText> : null}
      <ErrorText>{error}</ErrorText>
      <Button
        label={t('receive.create')}
        onPress={createInvoice}
        loading={busy}
        disabled={!backend || amountInvalid}
      />
    </View>
  );
}

function OnchainReceive() {
  const styles = useStyles();
  const { backend } = useWallet();
  const t = useT();
  const [kind, setKind] = useState<'address' | 'sp'>('address');
  if (!backend?.silentPayments) return <AddressReceive />;
  return (
    <View style={styles.block}>
      <Segmented
        options={[
          { value: 'address', label: t('receive.kindAddress') },
          { value: 'sp', label: t('receive.kindSp') },
        ]}
        value={kind}
        onChange={setKind}
      />
      {kind === 'sp' ? <SilentPaymentReceive /> : <AddressReceive />}
    </View>
  );
}

function formatBytes(n: number): string {
  return n >= 1e9 ? `${(n / 1e9).toFixed(1)} GB` : `${Math.max(1, Math.round(n / 1e6))} MB`;
}

function formatMinutes(m: number): string {
  return m >= 90 ? `${Math.round(m / 60)} h` : `${Math.max(1, Math.round(m))} min`;
}

function SilentPaymentReceive() {
  const styles = useStyles();
  const { colors } = useTheme();
  const { backend } = useWallet();
  const t = useT();
  const sp = backend!.silentPayments!;
  const [status, setStatus] = useState<SilentPaymentsStatus | null>(() => sp.status());
  const [server, setServer] = useState(DEFAULT_SP_SERVER);
  const [from, setFrom] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void getSpServer().then(setServer);
    const timer = setInterval(() => setStatus(sp.status()), 1500);
    return () => clearInterval(timer);
  }, [sp]);

  const address = sp.address();
  const [busy, setBusy] = useState(false);
  const act = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
      setStatus(sp.status());
    }
  };
  // A long rescan costs a lot of data: show the estimate and ask once more.
  const fromHeight = Number(from.trim());
  const fromValid =
    from.trim() !== '' && Number.isInteger(fromHeight) && fromHeight >= 709632 && (!status || fromHeight <= status.tip);
  const estimate = fromValid && status ? spScanEstimate(fromHeight, status.tip) : null;
  const big = !!estimate && estimate.bytes > 50_000_000;
  const [confirmed, setConfirmed] = useState(false);
  const rescan = async () => {
    setError(null);
    if (!fromValid) {
      setError(t('receive.spRescanInvalid'));
      return;
    }
    if (big && !confirmed) {
      setConfirmed(true);
      return;
    }
    await act(async () => {
      await sp.rescanFrom(fromHeight);
      setFrom('');
    });
  };

  return (
    <View style={styles.block}>
      <Mono style={styles.hint}>{t('receive.spHint', { server: server.replace(/^https?:\/\//, '') })}</Mono>
      <Label>{t('receive.spAddress')}</Label>
      {/* Upper case in the QR: alphanumeric mode, a smaller code for this long address. */}
      <QrBlock value={address} uri={address.toUpperCase()} />
      {status ? (
        <Mono style={styles.hint}>
          {status.paused
            ? t('receive.spPaused', { scanned: status.scanned })
            : status.waitingForWifi
              ? t('receive.spWaitingWifi', { scanned: status.scanned })
            : status.error
              ? t('receive.spError', { error: status.error })
              : status.scanning && status.scanned < status.tip
                ? t('receive.spScanning', { scanned: status.scanned, tip: status.tip })
                : t('receive.spStatus', { scanned: status.scanned, birthday: status.birthday })}
        </Mono>
      ) : null}
      {status?.paused ? (
        <Button label={t('receive.spResume')} variant="secondary" loading={busy} onPress={() => act(() => sp.resume())} />
      ) : status?.scanning && status.scanned < status.tip ? (
        <Button label={t('receive.spStop')} variant="ghost" loading={busy} onPress={() => act(() => sp.pause())} />
      ) : null}
      <View style={styles.field}>
        <Label>{t('receive.spRescan')}</Label>
        <Input
          value={from}
          onChangeText={(v) => {
            setFrom(v);
            setConfirmed(false);
          }}
          keyboardType="number-pad"
          placeholder={status ? String(status.tip) : ''}
        />
        <Mono style={styles.hint}>{t('receive.spRescanHint')}</Mono>
        {estimate ? (
          <Mono style={[styles.hint, big && { color: colors.danger }]}>
            {t('receive.spEstimate', { size: formatBytes(estimate.bytes), time: formatMinutes(estimate.minutes) })}
          </Mono>
        ) : null}
      </View>
      <ErrorText>{error}</ErrorText>
      {from.trim() ? (
        <Button
          label={big && confirmed ? t('receive.spRescanConfirm') : t('receive.spRescanStart')}
          variant={big && confirmed ? 'primary' : 'secondary'}
          loading={busy}
          onPress={rescan}
        />
      ) : null}
    </View>
  );
}

function AddressReceive() {
  const styles = useStyles();
  const { colors } = useTheme();
  const { backend } = useWallet();
  const t = useT();
  const [address, setAddress] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const fetchAddress = useCallback(
    async (newAddress: boolean): Promise<string> => {
      if (!backend) throw new Error('Wallet not connected');
      return backend.getOnchainAddress(newAddress);
    },
    [backend],
  );

  // Load the current deposit address once on mount.
  useEffect(() => {
    let cancelled = false;
    fetchAddress(false)
      .then((value) => !cancelled && setAddress(value))
      .catch((e) => !cancelled && setError(errorMessage(e)));
    return () => {
      cancelled = true;
    };
  }, [fetchAddress]);

  const rotateAddress = async () => {
    setError(null);
    setAddress(null);
    try {
      setAddress(await fetchAddress(true));
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  return (
    <View style={styles.block}>
      <Mono style={styles.hint}>{t('receive.onchainHint')}</Mono>
      {error ? (
        <ErrorText>{error}</ErrorText>
      ) : address ? (
        <>
          <Label>{t('receive.depositAddress')}</Label>
          <QrBlock value={address} uri={`bitcoin:${address}`} />
          <Button label={t('receive.newAddress')} variant="secondary" onPress={rotateAddress} />
        </>
      ) : (
        <ActivityIndicator color={colors.accent} />
      )}
    </View>
  );
}

const useStyles = makeStyles((colors) =>
  StyleSheet.create({
    block: { gap: space.md },
    field: { gap: space.xs },
    hint: { color: colors.textDim, fontSize: 12, lineHeight: 18 },
  }),
);
