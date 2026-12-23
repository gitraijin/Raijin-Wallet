import * as Clipboard from 'expo-clipboard';
import { useState } from 'react';
import { Platform, Pressable, Share, StyleSheet, View } from 'react-native';

import { Image } from 'expo-image';

import { useAvatar } from '@/avatar/store';
import { BrandMark } from '@/components/BrandMark';
import { QrCode } from '@/components/QrCode';
import { BitcoinLogo, LightningLogo } from '@/components/QrLogos';
import { StyleIcon } from '@/components/StyleIcon';
import { Mono } from '@/components/ui';
import { usePreferences, useT } from '@/preferences/PreferencesContext';
import { fonts, makeStyles, onWhite, space, useTheme } from '@/theme';

// Fixed, theme-independent colors: scanners need dark modules on a light background.
const QR_DARK = '#07080B';
const QR_LIGHT = '#FFFFFF';
const SIZE = 240;
const LOGO = 50;

/** What the code carries, for the logo in the middle. */
function qrKind(value: string, uri?: string): 'bitcoin' | 'lightning' | 'other' {
  const u = (uri ?? value).trim();
  if (/^lightning:/i.test(u) || /^ln(bc|tb|bcrt|url)/i.test(value)) return 'lightning';
  if (/^bitcoin:/i.test(u) || /^(bc|tb|bcrt|sp|tsp|sprt)1[a-z0-9]+$/i.test(value) || /^[13mn2][1-9A-HJ-NP-Za-km-z]{25,39}$/.test(value)) return 'bitcoin';
  return 'other';
}

/** Middle of the code: the user's own picture, else Bitcoin/Lightning logo, else the Raijin mark. */
function CenterLogo({ value, uri }: { value: string; uri?: string }) {
  const avatar = useAvatar();
  const { colors } = useTheme();
  const inner = LOGO - 8;
  if (avatar) {
    return <Image source={{ uri: avatar }} style={{ width: inner, height: inner, borderRadius: inner / 2 }} contentFit="cover" autoplay />;
  }
  const kind = qrKind(value, uri);
  if (kind === 'bitcoin') return <BitcoinLogo size={inner} />;
  if (kind === 'lightning') return <LightningLogo size={inner} />;
  return <BrandMark size={inner - 4} color={onWhite(colors.primary)} />;
}

/**
 * Addresses in groups of four ("bc1q w508 d6qe …"), six groups per line:
 * a bc1q address takes 2 lines, a silent payment address 5, on every screen.
 * Only for address-length strings; invoices and tokens stay as they are.
 * Copying always gives the plain value.
 */
export function groupForReading(value: string): string {
  // Letters and digits only: addresses and Lightning invoices (not tokens).
  if (!/^[a-z0-9]{14,}$/i.test(value)) return value;
  const groups = value.match(/.{1,4}/g) ?? [value];
  const lines: string[] = [];
  for (let i = 0; i < groups.length; i += 6) lines.push(groups.slice(i, i + 6).join(' '));
  return lines.join('\n');
}

/**
 * QR code on a rounded white card with the Raijin mark in the middle (error
 * correction H keeps it readable), the value below, and round copy/share
 * buttons. Dark modules on light: many wallet scanners fail on inverted codes.
 */
export function QrBlock({ value, uri }: { value: string; uri?: string }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const t = useT();
  const [copied, setCopied] = useState(false);
  const { qrStyle } = usePreferences();
  const shown = groupForReading(value);
  const grouped = shown !== value;

  const copy = async () => {
    await Clipboard.setStringAsync(value);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };
  // The plain address/invoice: what other apps expect when pasting.
  const share = () => void Share.share({ message: value }).catch(() => {});

  return (
    <View style={styles.wrap}>
      <View style={[styles.frame, { borderColor: colors.primary }]}>
        <View style={styles.card}>
          <QrCode value={uri ?? value} size={SIZE} style={qrStyle} color={QR_DARK} background={QR_LIGHT} clearCenter={(LOGO + 10) / SIZE} />
          <View style={styles.logo} pointerEvents="none">
            <CenterLogo value={value} uri={uri} />
          </View>
        </View>
      </View>
      {grouped ? (
        <GroupedAddress value={value} />
      ) : (
        <Mono style={styles.raw} selectable>
          {shown}
        </Mono>
      )}
      <View style={styles.actions}>
        <RoundButton icon={copied ? 'check' : 'copy'} label={copied ? t('common.copied') : t('common.copy')} onPress={copy} />
        {/* Desktop: no system share sheet. */}
        {Platform.OS !== 'web' ? <RoundButton icon="share" label={t('qr.share')} onPress={share} /> : null}
      </View>
    </View>
  );
}

/**
 * The grouped address with the first two and last two groups marked: the
 * parts to compare with what the other side shows.
 */
function GroupedAddress({ value }: { value: string }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const t = useT();
  const [open, setOpen] = useState(false);
  const groups = value.match(/.{1,4}/g) ?? [value];
  const n = groups.length;
  // Long values (Lightning invoices): first and last line, tap for all.
  const long = n > 30;
  const shown = long && !open ? [...groups.slice(0, 6).map((g, i) => [g, i] as const), ['…', -1] as const, ...groups.slice(n - 6).map((g, i) => [g, n - 6 + i] as const)] : groups.map((g, i) => [g, i] as const);
  const text = (
    <Mono style={[styles.raw, styles.grouped]} selectable={!long} accessibilityLabel={value}>
      {shown.map(([g, i], k) => {
        const mark = i >= 0 && (i < 2 || i >= n - 2);
        const last = k === shown.length - 1;
        const sep = last ? '' : g === '…' || shown[k + 1][0] === '…' ? '\n' : (i + 1) % 6 === 0 ? '\n' : ' ';
        return (
          <Mono key={k} style={[styles.span, mark && [styles.mark, { color: colors.primary }], g === '…' && { color: colors.textDim }]}>
            {g}
            <Mono style={styles.span}>{sep}</Mono>
          </Mono>
        );
      })}
    </Mono>
  );
  if (!long) return text;
  return (
    <Pressable onPress={() => setOpen((o) => !o)} accessibilityRole="button" accessibilityLabel={open ? t('qr.less') : t('qr.more')}>
      {text}
      <Mono style={[styles.more, { color: colors.accent }]}>{open ? t('qr.less') : t('qr.more')}</Mono>
    </Pressable>
  );
}

function RoundButton({ icon, label, onPress }: { icon: 'copy' | 'share' | 'check'; label: string; onPress: () => void }) {
  const styles = useStyles();
  const { colors } = useTheme();
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label} style={styles.action} hitSlop={6}>
      {({ pressed }) => (
        <>
          <View style={[styles.circle, { borderColor: colors.borderStrong, backgroundColor: colors.surface }, pressed && { opacity: 0.6 }]}>
            <StyleIcon name={icon} color={colors.primary} size={22} />
          </View>
          <Mono style={styles.actionLabel}>{label}</Mono>
        </>
      )}
    </Pressable>
  );
}

const useStyles = makeStyles((colors) =>
  StyleSheet.create({
    wrap: { gap: space.md, alignItems: 'stretch' },
    frame: { alignSelf: 'center', borderWidth: 2, borderRadius: 28, padding: 6 },
    card: { borderRadius: 22, overflow: 'hidden', backgroundColor: QR_LIGHT, padding: 18 },
    logo: {
      position: 'absolute',
      left: 18 + SIZE / 2 - LOGO / 2,
      top: 18 + SIZE / 2 - LOGO / 2,
      width: LOGO,
      height: LOGO,
      borderRadius: LOGO / 2,
      backgroundColor: QR_LIGHT,
      alignItems: 'center',
      justifyContent: 'center',
    },
    raw: { fontSize: 11, color: colors.textDim, lineHeight: 16 },
    span: { fontFamily: fonts.medium, fontSize: 15, lineHeight: 24, color: colors.text, letterSpacing: 0.5 },
    mark: { fontFamily: fonts.bold },
    more: { fontSize: 12, textAlign: 'center', marginTop: 4 },
    grouped: {
      fontFamily: fonts.medium,
      fontSize: 15,
      lineHeight: 24,
      color: colors.text,
      textAlign: 'center',
      letterSpacing: 0.5,
      paddingHorizontal: space.lg,
    },
    actions: { flexDirection: 'row', justifyContent: 'center', gap: space.xl },
    action: { alignItems: 'center', gap: 6 },
    circle: { width: 52, height: 52, borderRadius: 26, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
    actionLabel: { fontSize: 12, color: colors.textDim },
  }),
);
