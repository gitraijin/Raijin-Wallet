import * as Clipboard from 'expo-clipboard';
import { useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { useCashu } from '@/cashu/CashuContext';
import { entryMemo, isIncoming } from '@/components/CashuEntryRow';
import { Button, Header, InfoRow, Input, Label, Mono, Panel, Screen } from '@/components/ui';
import type { TKey } from '@/i18n';
import { formatTimestamp, truncateMiddle } from '@/lib/format';
import { loadNotes, setNote } from '@/lib/notes';
import { usePreferences } from '@/preferences/PreferencesContext';
import { MASK, useAmount } from '@/preferences/useAmount';
import { fonts, makeStyles, space, useTheme } from '@/theme';

/** One line of the ecash history in detail: amount, fee, mint, invoice and preimage, private note. */
export default function CashuEntryDetail() {
  const styles = useStyles();
  const { colors } = useTheme();
  const { t, hidden } = usePreferences();
  const btc = useAmount();
  const { entry: id } = useLocalSearchParams<{ entry: string }>();
  const { history, mintById } = useCashu();
  const entry = history.find((e) => e.id === id);
  const [note, setNoteText] = useState('');
  const [savedNote, setSavedNote] = useState('');

  useEffect(() => {
    let active = true;
    loadNotes().then((notes) => {
      if (!active || !id) return;
      setNoteText(notes[id] ?? '');
      setSavedNote(notes[id] ?? '');
    });
    return () => {
      active = false;
    };
  }, [id]);

  if (!entry) {
    return (
      <Screen>
        <Header title={t('detail.title')} />
        <Mono style={styles.hint}>{t('detail.gone')}</Mono>
      </Screen>
    );
  }

  const incoming = isIncoming(entry);
  const mint = mintById(entry.mintId);
  const sats = BigInt(entry.amount);
  const fee = BigInt(entry.fee);
  const fiat = btc.fiatGold(sats);
  const memo = entryMemo(entry, t);
  const show = (value: bigint) => (hidden ? MASK : btc.format(value));
  const copy = (value: string) => () => void Clipboard.setStringAsync(value);
  const color = entry.state === 'failed' ? colors.danger : incoming ? colors.success : colors.text;

  return (
    <Screen scroll>
      <Header title={t('detail.title')} />
      <Panel label={t(`cashu.kind.${entry.kind}` as TKey)} accent={colors.borderStrong}>
        <Mono style={[styles.amount, { color }]} adjustsFontSizeToFit numberOfLines={1}>
          {hidden ? MASK : `${incoming ? '+' : '−'}${btc.format(sats)}`}
        </Mono>
        {fiat && !hidden ? <Mono style={styles.hint}>{fiat}</Mono> : null}
        <InfoRow k={t('detail.state')} v={t(`cashu.state.${entry.state}` as TKey)} />
        <InfoRow k={t('detail.time')} v={formatTimestamp(entry.timestamp)} />
        <InfoRow k={t('cashu.feePaid')} v={show(fee)} />
        {memo ? <InfoRow k={t('detail.memo')} v={memo} /> : null}
      </Panel>

      {mint || entry.invoice || entry.preimage ? (
        <Panel label={t('detail.technical')}>
          {mint ? <InfoRow k={t('cashu.mint')} v={mint.name} /> : null}
          {mint ? <InfoRow k="url" v={mint.url.replace(/^https:\/\//, '')} onPress={copy(mint.url)} /> : null}
          {entry.invoice ? (
            <InfoRow k={t('detail.invoice')} v={truncateMiddle(entry.invoice, 10)} onPress={copy(entry.invoice)} />
          ) : null}
          {entry.preimage ? (
            <InfoRow k="preimage" v={truncateMiddle(entry.preimage, 10)} onPress={copy(entry.preimage)} />
          ) : null}
          <Mono style={styles.hint}>{t('detail.tapToCopy')}</Mono>
        </Panel>
      ) : null}

      <View style={styles.block}>
        <Label>{t('detail.note')}</Label>
        <Input value={note} onChangeText={setNoteText} placeholder={t('detail.notePlaceholder')} maxLength={500} />
        {note !== savedNote ? (
          <Button
            label={t('detail.saveNote')}
            variant="secondary"
            onPress={async () => {
              await setNote(entry.id, note);
              setSavedNote(note.trim());
            }}
          />
        ) : null}
      </View>
    </Screen>
  );
}

const useStyles = makeStyles((colors) =>
  StyleSheet.create({
    block: { gap: space.sm },
    hint: { color: colors.textDim, fontSize: 12, lineHeight: 18 },
    amount: { fontSize: 28, fontFamily: fonts.bold },
  }),
);
