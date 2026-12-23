import Constants from 'expo-constants';
import { router, type Href } from 'expo-router';
import { useEffect, useState } from 'react';
import { Animated, Easing, Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Avatar } from '@/avatar/Avatar';
import { Mono } from '@/components/ui';
import { useMotion } from '@/motion';
import { type HiddenPart, usePreferences } from '@/preferences/PreferencesContext';
import type { TKey } from '@/i18n';
import { fonts, isPlain, makeStyles, shape, space, useTheme } from '@/theme';
import { useWallet } from '@/wallet/WalletContext';

type Item = { key: TKey; glyph: string; href?: Href; onPress?: () => void; show?: boolean };

/**
 * Side menu, opened from the home screen by swiping right or tapping the logo
 * (or the user's own picture). Slides in from the left; tap outside or swipe
 * left to close.
 */
export function SideMenu({
  open,
  onClose,
  hide = [],
}: {
  open: boolean;
  onClose: () => void;
  /** Parts the active wallet hides on the home screen; the menu leaves them out too. */
  hide?: HiddenPart[];
}) {
  const styles = useStyles();
  const { colors, uiStyle } = useTheme();
  const { t, simple, update } = usePreferences();
  const motion = useMotion();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const { activeNode, backend } = useWallet();
  const panelWidth = Math.min(340, Math.round(width * 0.84));
  const [x] = useState(() => new Animated.Value(open ? 0 : -panelWidth));
  const plain = isPlain(uiStyle);

  useEffect(() => {
    const to = open ? 0 : -panelWidth;
    if (!motion) {
      x.setValue(to);
      return;
    }
    Animated.timing(x, { toValue: to, duration: 220, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
  }, [open, motion, panelWidth, x]);

  const backdrop = x.interpolate({ inputRange: [-panelWidth, 0], outputRange: [0, 0.55], extrapolate: 'clamp' });

  const items: Item[] = [
    { key: 'nodes.title', glyph: '⌁', href: '/nodes' },
    { key: 'history.title', glyph: '≡', href: '/history' },
    { key: 'contacts.title', glyph: '@', href: '/contacts' },
    { key: 'home.cashu', glyph: '◎', href: '/cashu', show: !hide.includes('cashu') },
    { key: 'home.channels', glyph: '⇄', href: '/channels', show: !!backend?.channels && !hide.includes('channels') },
    { key: 'dashboard.short', glyph: '▦', href: '/dashboard', show: !!backend?.routing && !hide.includes('channels') },
    { key: 'scan.title', glyph: '⌗', href: '/scan', show: !hide.includes('send') },
    { key: 'backup.title', glyph: '⛁', href: '/backup' },
    { key: 'export.title', glyph: '⇩', href: '/export' },
    {
      key: simple ? 'simple.off' : 'simple.on',
      glyph: simple ? '▤' : '◌',
      onPress: () => {
        onClose();
        update({ simple: !simple });
      },
    },
    { key: 'home.settings', glyph: '⚙', href: '/settings' },
  ];

  const go = (href: Href) => {
    onClose();
    router.push(href);
  };

  return (
    <View style={StyleSheet.absoluteFill} pointerEvents={open ? 'auto' : 'none'}>
      <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: '#000', opacity: backdrop }]}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel={t('common.back')} />
      </Animated.View>
      <Animated.View
        style={[
          styles.panel,
          { width: panelWidth, paddingTop: insets.top + space.md, paddingBottom: insets.bottom + space.md },
          { transform: [{ translateX: x }] },
        ]}
        accessibilityViewIsModal>
        <Pressable
          style={styles.head}
          onPress={() => go('/settings')}
          accessibilityRole="button"
          accessibilityLabel={t('menu.picture')}>
          <Avatar size={64} />
          <Mono style={styles.name} numberOfLines={1}>
            {activeNode?.name ?? 'Raijin'}
          </Mono>
          <Mono style={styles.sub}>{t('menu.picture')}</Mono>
        </Pressable>
        <ScrollView contentContainerStyle={styles.list}>
          {items
            .filter((i) => i.show !== false)
            .map((i) => (
              <Pressable
                key={i.key}
                onPress={i.onPress ?? (() => i.href && go(i.href))}
                accessibilityRole="button"
                style={({ pressed }) => [styles.item, pressed && { backgroundColor: colors.border }]}>
                <Mono style={[styles.glyph, { color: colors.primary }]}>{plain ? i.glyph : '>'}</Mono>
                <Mono style={styles.label}>{plain ? cap(t(i.key)) : t(i.key).toLowerCase()}</Mono>
              </Pressable>
            ))}
        </ScrollView>
        <Mono style={styles.footer}>{`Raijin Wallet ${Constants.expoConfig?.version ?? ''}`}</Mono>
      </Animated.View>
    </View>
  );
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

const useStyles = makeStyles((colors) =>
  StyleSheet.create({
    panel: {
      position: 'absolute',
      left: 0,
      top: 0,
      bottom: 0,
      backgroundColor: colors.bg,
      borderRightWidth: shape.soft ? 0 : 1,
      borderColor: colors.borderStrong,
      borderTopRightRadius: shape.radius,
      borderBottomRightRadius: shape.radius,
      paddingHorizontal: space.md,
      gap: space.md,
    },
    head: { gap: 6, paddingBottom: space.md, borderBottomWidth: 1, borderColor: colors.border },
    name: { fontFamily: fonts.bold, fontSize: 17, color: colors.text, marginTop: space.sm },
    sub: { fontSize: 12, color: colors.textDim },
    list: { gap: 2 },
    item: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: space.md,
      paddingVertical: 12,
      paddingHorizontal: space.sm,
      borderRadius: shape.radius ? 12 : 0,
    },
    glyph: { width: 22, textAlign: 'center', fontFamily: fonts.bold, fontSize: 17 },
    label: { fontFamily: fonts.medium, fontSize: 15, color: colors.text },
    footer: { fontSize: 11, color: colors.textFaint },
  }),
);
