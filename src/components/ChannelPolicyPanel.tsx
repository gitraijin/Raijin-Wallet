import { useCallback, useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Slider } from '@/components/Slider';
import { Button, ErrorText, Input, Label, Mono, Panel } from '@/components/ui';
import type { TKey } from '@/i18n';
import type { Channel, ChannelPolicy, ForwardEvent } from '@/lightning';
import { adviseFee, type FeeAdvice, MAX_BASE_MSAT, MAX_PPM, roundPpm } from '@/lib/fee-advice';
import { errorMessage } from '@/lib/format';
import { useT } from '@/preferences/PreferencesContext';
import { useAmount } from '@/preferences/useAmount';
import { fonts, makeStyles, space, useTheme } from '@/theme';
import { useWallet } from '@/wallet/WalletContext';

/** Days of forwards the advice looks at. */
const ADVICE_DAYS = 30;
/** Example payment for "what does a forward cost". */
const EXAMPLE_SATS = 100_000;

const roundBase = (v: number) => Math.round(v / 100) * 100;

/** Our routing fee on one channel: base fee (msat) and rate (ppm), with sliders and a suggestion. */
export function ChannelPolicyPanel({ channel }: { channel: Channel }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const t = useT();
  const amount = useAmount();
  const { backend } = useWallet();
  const features = backend?.channels;
  const routing = backend?.routing;
  const [base, setBase] = useState('');
  const [ppm, setPpm] = useState('');
  const [current, setCurrent] = useState<ChannelPolicy | null>(null);
  const [advice, setAdvice] = useState<FeeAdvice | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const [all, peer, forwards] = await Promise.all([
          features?.policies?.() ?? Promise.resolve({} as Record<string, ChannelPolicy>),
          features?.peerPolicy?.(channel).catch(() => null) ?? Promise.resolve(null),
          routing?.forwards(ADVICE_DAYS).catch(() => [] as ForwardEvent[]) ?? Promise.resolve([] as ForwardEvent[]),
        ]);
        if (!active) return;
        const policy = all[channel.channelPoint] ?? null;
        if (policy) {
          setBase(policy.baseFeeMsat.toString());
          setPpm(String(policy.feePpm));
        }
        setCurrent(policy);
        setAdvice(adviseFee(channel, policy, peer, forwards));
        setLoaded(true);
      } catch (e) {
        if (active) setError(errorMessage(e));
      }
    })();
    return () => {
      active = false;
    };
  }, [features, routing, channel]);

  const onBase = useCallback((v: number) => {
    setBase(String(v));
    setSaved(false);
  }, []);
  const onPpm = useCallback((v: number) => {
    setPpm(String(v));
    setSaved(false);
  }, []);

  if (!features?.updatePolicy || (channel.state !== 'active' && channel.state !== 'inactive')) return null;

  const valid = /^\d{1,9}$/.test(base) && /^\d{1,7}$/.test(ppm);
  const baseNum = Number(base) || 0;
  const ppmNum = Number(ppm) || 0;
  const changed = current ? BigInt(baseNum) !== current.baseFeeMsat || ppmNum !== current.feePpm : true;
  // Fee for one example forward, in sats.
  const exampleSats = Math.round(baseNum / 1000 + (EXAMPLE_SATS * ppmNum) / 1_000_000);

  const save = async () => {
    if (!features.updatePolicy || !valid) return;
    setBusy(true);
    setError(null);
    setSaved(false);
    try {
      const policy = { baseFeeMsat: BigInt(base), feePpm: Number(ppm) };
      await features.updatePolicy(channel.channelPoint, policy);
      setCurrent(policy);
      setSaved(true);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Panel label={t('policy.title')}>
      <Mono style={styles.hint}>{t('policy.hint')}</Mono>

      <View style={styles.head}>
        <Label>{t('policy.rate')}</Label>
        <Mono style={styles.value}>{`${amount.group(BigInt(ppmNum))} ppm`}</Mono>
      </View>
      <Slider
        value={Math.min(ppmNum, MAX_PPM)}
        max={MAX_PPM}
        curve="square"
        round={roundPpm}
        mark={advice?.ppm ?? null}
        onChange={onPpm}
        disabled={!loaded}
        label={t('policy.rate')}
      />
      <Input value={ppm} onChangeText={setPpm} keyboardType="number-pad" placeholder="100" editable={loaded} />

      <View style={styles.head}>
        <Label>{t('policy.base')}</Label>
        <Mono style={styles.value}>{`${amount.group(BigInt(baseNum))} msat`}</Mono>
      </View>
      <Slider
        value={Math.min(baseNum, MAX_BASE_MSAT)}
        max={MAX_BASE_MSAT}
        round={roundBase}
        onChange={onBase}
        disabled={!loaded}
        label={t('policy.base')}
      />
      <Input value={base} onChangeText={setBase} keyboardType="number-pad" placeholder="1000" editable={loaded} />

      {valid ? (
        <Mono style={styles.hint}>
          {t('policy.example', { amount: amount.format(BigInt(EXAMPLE_SATS)), fee: amount.format(BigInt(exampleSats)) })}
        </Mono>
      ) : null}

      {advice ? (
        <View style={[styles.advice, { borderColor: colors.accent }]}>
          <View style={styles.head}>
            <Mono style={[styles.adviceTitle, { color: colors.accent }]}>{t('policy.advice')}</Mono>
            <Mono style={[styles.adviceValue, { color: colors.accent }]}>{`${advice.ppm} ppm`}</Mono>
          </View>
          {advice.reasons.map((r) => (
            <Mono key={r} style={styles.hint}>
              {`· ${t(`policy.reason.${r}` as TKey, {
                outbound: Math.round(advice.outbound * 100),
                peer: advice.peerPpm ?? 0,
                count: advice.forwardsOut,
                days: ADVICE_DAYS,
              })}`}
            </Mono>
          ))}
          {ppmNum !== advice.ppm ? (
            <Button label={t('policy.adviceApply')} variant="ghost" onPress={() => onPpm(advice.ppm)} />
          ) : (
            <Mono style={[styles.hint, { color: colors.success }]}>{t('policy.adviceSet')}</Mono>
          )}
          <Mono style={styles.faint}>{t('policy.adviceNote')}</Mono>
        </View>
      ) : null}

      {base && ppm && !valid ? <ErrorText>{t('policy.invalid')}</ErrorText> : null}
      {saved ? <Mono style={{ color: colors.success }}>{t('policy.saved')}</Mono> : null}
      <ErrorText>{error}</ErrorText>
      <Button label={t('policy.save')} variant="secondary" onPress={save} loading={busy} disabled={!valid || !changed} />
    </Panel>
  );
}

const useStyles = makeStyles((colors) =>
  StyleSheet.create({
    hint: { color: colors.textDim, fontSize: 12, lineHeight: 18 },
    faint: { color: colors.textFaint, fontSize: 11, lineHeight: 16 },
    head: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: space.sm },
    value: { fontFamily: fonts.bold, fontSize: 14, color: colors.text },
    advice: { borderWidth: 1, borderRadius: 8, padding: space.sm, gap: space.xs, marginTop: space.sm },
    adviceTitle: { fontFamily: fonts.bold, fontSize: 12, letterSpacing: 1 },
    adviceValue: { fontFamily: fonts.bold, fontSize: 16 },
  }),
);
