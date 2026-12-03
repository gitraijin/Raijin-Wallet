import { StyleSheet, View } from 'react-native';

import { AnimatedWordmark, wordmarkWords } from '@/components/brand';
import { Chips, Input, Label, Mono } from '@/components/ui';
import { usePreferences, WORDMARK_EFFECTS, WORDMARK_MAX } from '@/preferences/PreferencesContext';
import { fonts, makeStyles, shape, space } from '@/theme';

/** Own name top left on the home screen: two words and how they change. */
export function WordmarkPicker() {
  const styles = useStyles();
  const { t, wordmark, wordmarkEffect, update } = usePreferences();
  const setWord = (i: 0 | 1, value: string) => {
    const next: [string, string] = [...wordmark];
    next[i] = value;
    update({ wordmark: next });
  };

  return (
    <View style={styles.wrap}>
      <Label>{t('wordmark.title')}</Label>
      <View style={styles.preview}>
        <AnimatedWordmark style={styles.previewText} words={wordmarkWords(wordmark)} effect={wordmarkEffect} />
      </View>
      <View style={styles.inputs}>
        <Input
          value={wordmark[0]}
          onChangeText={(v) => setWord(0, v)}
          placeholder="RAIJIN"
          maxLength={WORDMARK_MAX}
          autoCapitalize="characters"
          accessibilityLabel={t('wordmark.word1')}
        />
        <Input
          value={wordmark[1]}
          onChangeText={(v) => setWord(1, v)}
          placeholder="WALLET"
          maxLength={WORDMARK_MAX}
          autoCapitalize="characters"
          accessibilityLabel={t('wordmark.word2')}
        />
      </View>
      <Label>{t('wordmark.effect')}</Label>
      <Chips
        options={WORDMARK_EFFECTS.map((e) => ({ value: e, label: t(`wordmark.effect.${e}`) }))}
        value={wordmarkEffect}
        onChange={(wordmarkEffect) => update({ wordmarkEffect })}
      />
      <Mono style={styles.hint}>{t('wordmark.hint', { max: WORDMARK_MAX })}</Mono>
    </View>
  );
}

const useStyles = makeStyles((colors) =>
  StyleSheet.create({
    wrap: { gap: space.sm, marginTop: space.md },
    preview: {
      backgroundColor: colors.bg,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: shape.radius,
      paddingVertical: space.md,
      paddingHorizontal: space.md,
    },
    previewText: { fontFamily: fonts.bold, fontSize: 18, letterSpacing: 4, color: colors.primary },
    inputs: { gap: space.sm },
    hint: { color: colors.textDim, fontSize: 11, lineHeight: 16 },
  }),
);
