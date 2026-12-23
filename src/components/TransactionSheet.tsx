import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import {
  Animated,
  BackHandler,
  Easing,
  PanResponder,
  Pressable,
  StyleSheet,
  useWindowDimensions,
  View,
  type ViewStyle,
} from 'react-native';

import { PaymentRow } from '@/components/PaymentRow';
import { RefreshScroll } from '@/components/RefreshScroll';
import { Label, Mono } from '@/components/ui';
import { useMotion } from '@/motion';
import { useT } from '@/preferences/PreferencesContext';
import { fonts, makeStyles, shape, space } from '@/theme';
import { useWallet } from '@/wallet/WalletContext';

const SHOWN = 30;

/** Recent transactions, sliding up over simple mode. Swipe its top edge down, tap outside or go back to close. */
export function TransactionSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const styles = useStyles();
  const t = useT();
  const motion = useMotion();
  const { payments, refresh } = useWallet();
  const { height } = useWindowDimensions();
  const [mounted, setMounted] = useState(open);
  const [shift] = useState(() => new Animated.Value(1));
  if (open && !mounted) setMounted(true);

  useEffect(() => {
    if (!mounted) return;
    const animation = Animated.timing(shift, {
      toValue: open ? 0 : 1,
      duration: motion ? 240 : 0,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    });
    animation.start(({ finished }) => {
      if (finished && !open) setMounted(false);
    });
    return () => animation.stop();
  }, [open, mounted, motion, shift]);

  useEffect(() => {
    if (!open) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      onClose();
      return true;
    });
    return () => sub.remove();
  }, [open, onClose]);

  const [grip] = useState(() => createGrip());
  useEffect(() => grip.configure(onClose), [grip, onClose]);

  if (!mounted) return null;
  const translateY = shift.interpolate({ inputRange: [0, 1], outputRange: [0, height] });
  const backdrop = shift.interpolate({ inputRange: [0, 1], outputRange: [0.55, 0] });

  return (
    <View style={StyleSheet.absoluteFill} pointerEvents={open ? 'auto' : 'none'}>
      <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: '#000', opacity: backdrop }]}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel={t('common.back')} />
      </Animated.View>
      <Animated.View style={[styles.sheet, { transform: [{ translateY }] }]} accessibilityViewIsModal>
        <View style={[styles.grip, noScroll]} {...grip.responder.panHandlers}>
          <View style={styles.bar} />
          <View style={styles.head}>
            <Label>{t('home.transactions')}</Label>
            <Pressable onPress={() => router.push('/history')} hitSlop={12} accessibilityRole="button">
              <Mono style={styles.all}>{t('history.showAll')}</Mono>
            </Pressable>
          </View>
        </View>
        <RefreshScroll onRefresh={refresh} contentContainerStyle={styles.list}>
          {payments.length === 0 ? (
            <Mono style={styles.empty}>{t('home.empty')}</Mono>
          ) : (
            payments.slice(0, SHOWN).map((payment) => <PaymentRow key={payment.id} payment={payment} />)
          )}
        </RefreshScroll>
      </Animated.View>
    </View>
  );
}

/** Swipe down on the top edge. */
function createGrip() {
  let close: () => void = () => {};
  return {
    configure: (onClose: () => void) => {
      close = onClose;
    },
    responder: PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: (_, g) => g.dy > 10,
      onPanResponderRelease: (_, g) => {
        if (g.dy > 30) close();
      },
    }),
  };
}

const noScroll = { touchAction: 'none' } as ViewStyle;

const useStyles = makeStyles((colors) =>
  StyleSheet.create({
    sheet: {
      position: 'absolute',
      left: 0,
      right: 0,
      bottom: 0,
      height: '78%',
      backgroundColor: colors.surface,
      borderTopWidth: shape.soft ? 0 : 1,
      borderColor: colors.borderStrong,
      borderTopLeftRadius: shape.radius,
      borderTopRightRadius: shape.radius,
    },
    grip: { paddingHorizontal: space.md, paddingTop: space.sm, paddingBottom: space.sm, gap: space.md },
    bar: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: colors.borderStrong },
    head: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
    all: { fontFamily: fonts.bold, fontSize: 12, color: colors.accent },
    list: { paddingHorizontal: space.md, paddingBottom: space.lg, gap: space.md },
    empty: { color: colors.textFaint, fontSize: 13 },
  }),
);
