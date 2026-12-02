import * as Clipboard from 'expo-clipboard';
import { useState } from 'react';
import { View, StyleSheet } from 'react-native';
import QRCode from 'react-native-qrcode-svg';

import { Button, Mono } from '@/components/ui';
import { useT } from '@/preferences/PreferencesContext';
import { makeStyles, space } from '@/theme';

// Fixed, theme-independent colors: scanners need dark modules on a light background.
const QR_DARK = '#07080B';
const QR_LIGHT = '#FFFFFF';

/**
 * QR code plus the raw string and a copy button.
 *
 * The QR uses dark modules on a light background: inverted codes look more
 * "cyberpunk" but many wallet scanners fail to read them.
 */
/**
 * Addresses in groups of four ("bc1q w508 d6qe …"), easier to compare by eye.
 * Only for address-length strings; invoices and tokens stay as they are.
 * Copying always gives the plain value.
 */
export function groupForReading(value: string): string {
  if (!/^[a-z0-9]{14,130}$/i.test(value)) return value;
  // Six groups per line: a bc1q address takes 2 lines, a silent payment
  // address 5, the same on every screen width.
  const groups = value.match(/.{1,4}/g) ?? [value];
  const lines: string[] = [];
  for (let i = 0; i < groups.length; i += 6) lines.push(groups.slice(i, i + 6).join(' '));
  return lines.join('\n');
}

export function QrBlock({ value, uri }: { value: string; uri?: string }) {
  const styles = useStyles();
  const t = useT();
  const [copied, setCopied] = useState(false);
  const shown = groupForReading(value);
  const grouped = shown !== value;

  const copy = async () => {
    await Clipboard.setStringAsync(value);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  return (
    <View style={styles.wrap}>
      <View style={styles.qr}>
        <QRCode
          value={uri ?? value}
          size={240}
          color={QR_DARK}
          backgroundColor={QR_LIGHT}
          quietZone={12}
        />
      </View>
      <Mono style={[styles.raw, grouped && styles.grouped]} selectable>
        {shown}
      </Mono>
      <Button label={copied ? t('common.copied') : t('common.copy')} variant="ghost" onPress={copy} />
    </View>
  );
}

const useStyles = makeStyles((colors) =>
  StyleSheet.create({
    wrap: { gap: space.md },
    qr: {
      alignSelf: 'center',
      borderWidth: 1,
      borderColor: colors.accent,
      padding: 4,
    },
    raw: { fontSize: 11, color: colors.textDim, lineHeight: 16 },
    // Grouped addresses: bigger, brighter, centered, like a card number.
    grouped: {
      fontSize: 15,
      lineHeight: 24,
      color: colors.text,
      textAlign: 'center',
      letterSpacing: 0.5,
      paddingHorizontal: space.lg,
    },
  }),
);
