import { Pressable, View, StyleSheet } from 'react-native';

import { Label, Mono } from '@/components/ui';
import type { TKey } from '@/i18n';
import { truncateMiddle } from '@/lib/format';
import type { Channel } from '@/lightning';
import { useCase, useT } from '@/preferences/PreferencesContext';
import { MASK, useAmount } from '@/preferences/useAmount';
import { fonts, isPlain, makeStyles, shape, space, useTheme, type ThemeColors } from '@/theme';

export function stateColor(state: Channel['state'], colors: ThemeColors): string {
  switch (state) {
    case 'active':
      return colors.success;
    case 'opening':
    case 'closing':
      return colors.accent;
    case 'force_closing':
      return colors.danger;
    default:
      return colors.textDim;
  }
}

export function channelName(channel: Channel): string {
  return channel.alias || truncateMiddle(channel.remotePubkey, 8);
}

/** Channel state: capitals in the terminal style, a tinted pill with a dot in Fujin and Kumo. */
export function ChannelStateTag({ state }: { state: Channel['state'] }) {
  const styles = useStyles();
  const { colors, uiStyle } = useTheme();
  const t = useT();
  const { upper, lower } = useCase();
  const color = stateColor(state, colors);
  const text = t(`state.${state}` as TKey);
  if (!isPlain(uiStyle)) return <Mono style={[styles.state, { color }]}>{upper(text)}</Mono>;
  return (
    <View style={[styles.pill, { backgroundColor: `${color}22` }]}>
      <View style={[styles.dot, { backgroundColor: color }]} />
      <Mono style={[styles.pillText, { color }]}>{text.charAt(0) + lower(text.slice(1))}</Mono>
    </View>
  );
}

/** Local (left) vs. remote (right) share of the channel capacity. */
export function LiquidityBar({ channel }: { channel: Channel }) {
  const styles = useStyles();
  const total = Number(channel.localSats + channel.remoteSats) || 1;
  const local = Number(channel.localSats) / total;
  return (
    <View style={styles.bar}>
      <View style={[styles.barLocal, { flex: local }]} />
      <View style={[styles.barRemote, { flex: 1 - local }]} />
    </View>
  );
}

export function ChannelCard({ channel, onPress }: { channel: Channel; onPress: () => void }) {
  const styles = useStyles();
  const { uiStyle } = useTheme();
  const t = useT();
  const amount = useAmount();
  const show = (sats: bigint) => (amount.hidden ? MASK : amount.value(sats));
  const plain = isPlain(uiStyle);

  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      style={({ pressed }) => [styles.card, pressed && styles.pressed]}>
      <View style={styles.head}>
        <View style={styles.title}>
          <Mono style={styles.name} numberOfLines={1}>
            {channelName(channel)}
          </Mono>
          {plain ? (
            <Mono style={styles.sub} numberOfLines={1}>
              {(amount.hidden ? MASK : amount.format(channel.capacitySats)) + (channel.private ? ` · ${t('channel.private')}` : '')}
            </Mono>
          ) : null}
        </View>
        <ChannelStateTag state={channel.state} />
      </View>
      <View style={plain && channel.state === 'inactive' ? styles.offline : null}>
        <LiquidityBar channel={channel} />
      </View>
      {plain ? (
        <View style={styles.head}>
          <View style={styles.side}>
            <Label>{t('channel.local')}</Label>
            <Mono style={styles.sideAmount}>{show(channel.localSats)}</Mono>
          </View>
          <View style={[styles.side, styles.sideRight]}>
            <Label>{t('channel.remote')}</Label>
            <Mono style={styles.sideAmount}>{show(channel.remoteSats)}</Mono>
          </View>
        </View>
      ) : (
        <View style={styles.head}>
          <Mono style={styles.amount}>{`↑ ${show(channel.localSats)}`}</Mono>
          <Mono style={styles.amount}>{`${show(channel.remoteSats)} ↓`}</Mono>
        </View>
      )}
    </Pressable>
  );
}

const useStyles = makeStyles((colors) => {
  // Re-run per UI style: `fonts` and `shape` hold the values of the active one.
  const plain = shape.radius > 0;
  const soft = shape.soft;
  return StyleSheet.create({
    // Same box as Panel: outlined in Fujin, filled without an outline in Kumo.
    card: {
      borderWidth: soft ? 0 : 1,
      borderColor: colors.border,
      borderRadius: shape.radius,
      backgroundColor: colors.surface,
      padding: soft ? space.md + 4 : space.md,
      gap: plain ? 12 : space.sm,
    },
    pressed: { opacity: 0.7 },
    head: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: space.sm },
    title: { flexShrink: 1 },
    name: { fontFamily: fonts.bold, fontSize: plain ? 17 : 14, lineHeight: plain ? 23 : undefined, flexShrink: 1 },
    sub: { color: colors.textDim, fontSize: 13, lineHeight: 18 },
    state: { fontFamily: fonts.medium, fontSize: 10, letterSpacing: 1.5 },
    pill: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      borderRadius: shape.pill,
      paddingHorizontal: 10,
      paddingVertical: 4,
      flexShrink: 0,
    },
    dot: { width: 7, height: 7, borderRadius: 4 },
    pillText: { fontFamily: fonts.medium, fontSize: 12, lineHeight: 16 },
    amount: { color: colors.textDim, fontSize: 12 },
    side: { gap: 1, flexShrink: 1 },
    sideRight: { alignItems: 'flex-end' },
    sideAmount: { fontFamily: fonts.medium, fontSize: 15 },
    offline: { opacity: 0.4 },
    bar: plain
      ? { flexDirection: 'row', height: 10, borderRadius: 5, gap: 3, overflow: 'hidden' }
      : { flexDirection: 'row', height: 6, backgroundColor: colors.border },
    barLocal: { backgroundColor: colors.primary, borderRadius: plain ? 5 : 0 },
    barRemote: { backgroundColor: colors.accent, opacity: 0.5, borderRadius: plain ? 5 : 0 },
  });
});
