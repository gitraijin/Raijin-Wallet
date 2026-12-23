import { Redirect, router } from 'expo-router';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { BackHandler, Pressable, View, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AnimatedWordmark, Cursor, wordmarkWords } from '@/components/brand';
import { Avatar } from '@/avatar/Avatar';
import { useAvatar } from '@/avatar/store';
import { SimpleHome } from '@/components/SimpleHome';
import { SideMenu } from '@/components/SideMenu';
import { createMenuSwipe, TouchGate } from '@/components/gestures';
import { FlipCard } from '@/components/FlipCard';
import { NodeSwipe } from '@/components/NodeSwipe';
import { PaymentRow } from '@/components/PaymentRow';
import { PriceChart } from '@/components/PriceChart';
import { type RefreshHandle, RefreshScroll } from '@/components/RefreshScroll';
import { ReorderList, type ReorderItem } from '@/components/ReorderList';
import { Button, Label, Mono, Panel } from '@/components/ui';
import { formatTimestamp } from '@/lib/format';
import { HOME_BLOCKS, type HomeBlock, usePreferences } from '@/preferences/PreferencesContext';
import { useHaptics } from '@/motion';
import { MASK, useAmount } from '@/preferences/useAmount';
import { StyleIcon } from '@/components/StyleIcon';
import { fonts, isPlain, makeStyles, shape, space, useTheme } from '@/theme';
import { useTorStatus } from '@/net/tor';
import { useWallet } from '@/wallet/WalletContext';
import { useCashu } from '@/cashu/CashuContext';

export default function Home() {
  const styles = useStyles();
  const { colors, uiStyle } = useTheme();
  const fujin = isPlain(uiStyle);
  const avatar = useAvatar();
  const [menu, setMenu] = useState(false);
  // Arranging the blocks (long press), and whether one is being dragged right now.
  const [editing, setEditing] = useState(false);
  const [dragging, setDragging] = useState(false);
  // Which gesture may run: sideways on the balance switches wallets, elsewhere it opens the menu.
  const [gate] = useState(() => new TouchGate());
  useEffect(() => gate.setEditing(editing), [gate, editing]);
  const haptic = useHaptics();
  const [swipe] = useState(() => createMenuSwipe(gate, setMenu));
  const { status, balanceSats, breakdown, payments, lastSyncedAt, refresh, backend, activeNode, nodes, switchNode } =
    useWallet();
  const { t, unit, hidden, update, torAll, wordmark, wordmarkEffect, calculator, homeOrder, homeHide, homeTxCount, homeSwap, fiat: currency, simple } =
    usePreferences();
  const amount = useAmount();
  const tor = useTorStatus();
  const cashu = useCashu();
  const fiat = amount.fiat(balanceSats);
  const fiatOn = currency !== 'off';
  const gold = amount.gold(balanceSats);
  const network = backend?.info.network ?? null;
  const list = useRef<RefreshHandle>(null);
  // Parts this wallet hides (e.g. a shop phone that only receives).
  const hide = (activeNode && homeHide[activeNode.id]) || [];
  const showSend = !hide.includes('send');

  const onSwitch = useCallback((id: string) => void switchNode(id), [switchNode]);
  const onOrder = useCallback((order: HomeBlock[]) => update({ homeOrder: order }), [update]);

  const startEditing = useCallback(() => {
    haptic('heavy');
    setMenu(false);
    setEditing(true);
  }, [haptic]);

  // Back leaves arranging instead of the screen.
  useEffect(() => {
    if (!editing) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      setEditing(false);
      return true;
    });
    return () => sub.remove();
  }, [editing]);

  // Connecting, failed or no node left: the entry gate shows the right screen.
  if (status !== 'ready') return <Redirect href="/" />;


  /** The two buttons of a row, in the order the user chose. */
  const swapped = (key: HomeBlock, first: React.ReactNode, second: React.ReactNode) =>
    homeSwap.includes(key) && second ? [second, first] : [first, second];
  const toggleSwap = (key: HomeBlock) => {
    haptic('tap');
    update({ homeSwap: homeSwap.includes(key) ? homeSwap.filter((k) => k !== key) : [...homeSwap, key] });
  };

  /** Front of the balance card; tapping it turns it over to the price chart. */
  const balancePanel = (flip?: () => void) => (
    <Panel
      label={t('home.balance')}
      accent={colors.borderStrong}
      right={
        <Pressable
          onPress={() => update({ hidden: !hidden })}
          hitSlop={12}
          accessibilityRole="switch"
          accessibilityState={{ checked: hidden }}
          accessibilityLabel={hidden ? t('home.show') : t('home.hide')}>
          {fujin ? (
            <StyleIcon name={hidden ? 'eyeOff' : 'eye'} color={colors.textDim} size={22} />
          ) : (
            <Mono style={styles.eye}>{hidden ? '[ ○ ]' : '[ ◉ ]'}</Mono>
          )}
        </Pressable>
      }>
      <View>
        <Pressable
          // btc → sat (12 345) → sat with dots (12.345) → btc
          onPress={() => update({ unit: unit === 'btc' ? 'sat' : unit === 'sat' ? 'satDot' : 'btc' })}
          onLongPress={startEditing}
          delayLongPress={500}
          accessibilityLabel={t('home.switchUnit')}
          style={[styles.balanceRow, calculator && styles.balanceRowCalc]}>
          <Mono style={styles.balance} adjustsFontSizeToFit numberOfLines={1}>
            {hidden ? MASK : amount.value(balanceSats)}
          </Mono>
          <Mono style={styles.unit}>{amount.unitLabel}</Mono>
        </Pressable>
        {calculator ? (
          // Under the eye: opens the calculator disguise.
          <Pressable
            onPress={() => update({ calculatorOpen: true })}
            style={styles.calcButton}
            hitSlop={12}
            accessibilityRole="button"
            accessibilityLabel={t('hide.open')}>
            {fujin ? (
              <StyleIcon name="calculator" color={colors.textDim} size={22} />
            ) : (
              <Mono style={styles.eye}>[ ± ]</Mono>
            )}
          </Pressable>
        ) : null}
      </View>
      {fiat ? (
        <Pressable
          onPress={flip}
          onLongPress={startEditing}
          delayLongPress={500}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel={`${hidden ? MASK : fiat}, ${t('chart.show')}`}
          style={styles.fiatRow}>
          <Mono style={styles.fiat}>{hidden ? MASK : fiat}</Mono>
          <StyleIcon name="chart" color={colors.textDim} size={16} />
        </Pressable>
      ) : null}
      {gold ? <Mono style={styles.gold}>{hidden ? MASK : gold}</Mono> : null}
      {breakdown ? (
        <View style={styles.split}>
          <Mono style={styles.splitText}>
            {`ϟ ${hidden ? MASK : amount.value(breakdown.lightningSats)}`}
          </Mono>
          <Mono style={styles.splitText}>
            {`₿ ${hidden ? MASK : amount.value(breakdown.onchainSats)}`}
            {breakdown.onchainPendingSats > 0n && !hidden
              ? `  ${t('home.pending', { amount: amount.value(breakdown.onchainPendingSats) })}`
              : ''}
          </Mono>
        </View>
      ) : null}
      {/* Tapping reloads too: the desktop has nothing to pull. */}
      <Pressable
        onPress={() => list.current?.refresh()}
        onLongPress={startEditing}
        delayLongPress={500}
        hitSlop={8}
        accessibilityRole="button"
        style={styles.synced}>
        <Label>
          {lastSyncedAt
            ? `${t('home.synced', { time: formatTimestamp(lastSyncedAt.getTime() / 1000) })} ↻`
            : t('home.syncing')}
          {lastSyncedAt ? null : <Cursor color={colors.textDim} />}
        </Label>
      </Pressable>
    </Panel>
  );

  const chartPanel = (flip: () => void, minHeight: number) => (
    <Panel
      label={t('chart.title')}
      accent={colors.borderStrong}
      style={{ minHeight }}
      right={
        <Pressable onPress={flip} hitSlop={12} accessibilityRole="button" accessibilityLabel={t('chart.back')}>
          {fujin ? (
            <StyleIcon name="flipBack" color={colors.textDim} size={20} />
          ) : (
            <Mono style={styles.eye}>[ ↺ ]</Mono>
          )}
        </Pressable>
      }>
      <PriceChart
        onExpand={(range) => router.push({ pathname: '/chart', params: { range } })}
        onLongPress={startEditing}
      />
    </Panel>
  );

  const blockNodes: Partial<Record<HomeBlock, React.ReactNode>> = {
    balance: (
      <Pressable onLongPress={startEditing} delayLongPress={500} style={styles.block}>
        <NodeSwipe
          nodes={nodes}
          activeId={activeNode?.id ?? null}
          enabled={!editing}
          onSwitch={onSwitch}
          gate={gate}>
          <View style={styles.block}>
            <Pressable
              onPress={() => router.push('/nodes')}
              onLongPress={startEditing}
              delayLongPress={500}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel={t('nodes.manage')}
              style={styles.nodeRow}>
              <Mono style={styles.nodeName} numberOfLines={1}>
                {`⌁ ${activeNode?.name ?? '—'}`}
              </Mono>
              <Mono style={styles.nodeSwitch}>
                {nodes.length > 1 ? (fujin ? `${nodes.length} ▾` : `[${nodes.length}] ▾`) : '▾'}
              </Mono>
            </Pressable>

            {/* Without a currency there are no price requests, so there is no chart either. */}
            {fiatOn ? (
              <FlipCard front={balancePanel} back={chartPanel} onLongPress={startEditing} />
            ) : (
              balancePanel()
            )}
          </View>
        </NodeSwipe>
      </Pressable>
    ),
    actions: (
      <View style={styles.actions}>
        {swapped(
          'actions',
          <View key="receive" style={styles.action}>
            <Button
              label={t('home.receive')}
              variant="secondary"
              onPress={() => router.push('/receive')}
              onLongPress={startEditing}
            />
          </View>,
          showSend ? (
            <View key="send" style={styles.action}>
              <Button label={t('home.send')} onPress={() => router.push('/send')} onLongPress={startEditing} />
            </View>
          ) : null,
        )}
      </View>
    ),
    cashu: hide.includes('cashu') ? null : (
      <Button
        label={
          cashu.totalSats > 0n
            ? `${t('home.cashu')} // ${hidden ? MASK : amount.format(cashu.totalSats)}`
            : t('home.cashu')
        }
        variant="ghost"
        onPress={() => router.push('/cashu')}
        onLongPress={startEditing}
      />
    ),
    node:
      backend?.channels && !hide.includes('channels') ? (
        <View style={styles.actions}>
          {swapped(
            'node',
            <View key="channels" style={styles.action}>
              <Button
                label={t('home.channels')}
                variant="ghost"
                onPress={() => router.push('/channels')}
                onLongPress={startEditing}
              />
            </View>,
            backend.routing ? (
              <View key="dashboard" style={styles.action}>
                <Button
                  label={t('dashboard.short')}
                  variant="ghost"
                  onPress={() => router.push('/dashboard')}
                  onLongPress={startEditing}
                />
              </View>
            ) : null,
          )}
        </View>
      ) : null,
    transactions: (
      <View style={styles.block}>
        <Pressable onLongPress={startEditing} delayLongPress={500} style={styles.sectionRow}>
          <Label style={styles.sectionLabel}>
            {editing && payments.length > 0 ? `${t('home.transactions')} · ${payments.length}` : t('home.transactions')}
          </Label>
          {payments.length > 0 && !editing ? (
            <Pressable onPress={() => router.push('/history')} hitSlop={12}>
              <Mono style={styles.more}>{fujin ? t('history.showAll') : `[${t('history.showAll')}]`}</Mono>
            </Pressable>
          ) : null}
        </Pressable>
        {/* While arranging only the heading shows, so every block fits on the screen. */}
        {editing || homeTxCount === 0 ? null : payments.length === 0 ? (
          <Mono style={styles.empty}>{t('home.empty')}</Mono>
        ) : (
          payments.slice(0, homeTxCount).map((payment) => <PaymentRow key={payment.id} payment={payment} />)
        )}
      </View>
    ),
  };
  // Rows with two buttons can swap them while arranging.
  const pairs: Partial<Record<HomeBlock, boolean>> = { actions: showSend, node: !!backend?.routing };
  const blocks: ReorderItem<HomeBlock>[] = homeOrder.flatMap((key) => {
    const node = blockNodes[key];
    if (!node) return [];
    return [{ key, node, onSwap: pairs[key] ? () => toggleSwap(key) : undefined, swapLabel: t('home.swap') }];
  });

  if (simple) {
    return (
      // The menu swipe only runs while the menu is open (to close it); simple mode has its own gestures.
      <SafeAreaView style={styles.screen} edges={['top', 'bottom']} {...(menu ? swipe.panHandlers : {})}>
        <SimpleHome showSend={showSend} onMenu={() => setMenu(true)} />
        <SideMenu open={menu} onClose={() => setMenu(false)} hide={hide} />
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.screen} edges={['top', 'bottom']} {...swipe.panHandlers}>
      <RefreshScroll
        ref={list}
        onRefresh={refresh}
        active={!editing}
        scrollEnabled={!dragging}
        contentContainerStyle={styles.content}>
        <View style={styles.topBar}>
          <Pressable
            style={styles.brandRow}
            onPress={() => setMenu(true)}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel={t('menu.open')}>
            <Avatar size={avatar ? 34 : 28} />
            <AnimatedWordmark style={styles.brand} words={wordmarkWords(wordmark)} effect={wordmarkEffect} />
          </Pressable>
          <View style={styles.topRight}>
            {/* Only when this connection really uses Tor; Tor itself may still run for an earlier one. */}
            {tor.state === 'on' && (torAll || backend?.info.onion) ? (
              <Mono style={[styles.badge, styles.badgeTor]}>TOR</Mono>
            ) : null}
            {/* Mainnet is the normal case: only test networks get a warning badge. */}
            {network && network !== 'mainnet' ? (
              <Mono style={[styles.badge, styles.badgeTest]}>{network.toUpperCase()}</Mono>
            ) : null}
            {showSend ? (
              <Pressable onPress={() => router.push('/scan')} hitSlop={12} accessibilityLabel={t('scan.title')}>
                {fujin ? <StyleIcon name="scan" color={colors.text} size={26} /> : <Mono style={styles.settings}>[⌗]</Mono>}
              </Pressable>
            ) : null}
          </View>
        </View>

        {editing ? (
          <View style={styles.editBar}>
            <Mono style={styles.editText} numberOfLines={2}>
              {t('home.arrangeHintSwap')}
            </Mono>
            <Pressable onPress={() => update({ homeOrder: HOME_BLOCKS, homeSwap: [] })} hitSlop={10}>
              <Mono style={styles.editReset}>{fujin ? t('home.arrangeReset') : `[${t('home.arrangeReset')}]`}</Mono>
            </Pressable>
            <Pressable onPress={() => setEditing(false)} hitSlop={10}>
              <Mono style={styles.editDone}>{fujin ? t('common.done') : `[${t('common.done')}]`}</Mono>
            </Pressable>
          </View>
        ) : null}

        <ReorderList
          items={blocks}
          editing={editing}
          gap={space.md}
          onOrder={onOrder}
          onDragging={setDragging}
        />
      </RefreshScroll>
      <SideMenu open={menu} onClose={() => setMenu(false)} hide={hide} />
    </SafeAreaView>
  );
}

const useStyles = makeStyles((colors) =>
  StyleSheet.create({
    screen: { flex: 1, backgroundColor: colors.bg },
    content: { padding: space.md, gap: space.md },

    topBar: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
    },
    brandRow: { flexDirection: 'row', alignItems: 'center', gap: 4, flexShrink: 1, marginRight: space.sm },
    brand: {
      fontFamily: fonts.bold,
      fontSize: 18,
      letterSpacing: 4,
      flexShrink: 1,
      color: colors.primary,
    },
    topRight: { flexDirection: 'row', alignItems: 'center', gap: space.md },
    badge: {
      fontFamily: fonts.medium,
      fontSize: 10,
      letterSpacing: 1.5,
      paddingHorizontal: 6,
      paddingVertical: 2,
      borderWidth: 1,
    },
    badgeTest: { color: colors.accent, borderColor: colors.accent },
    badgeTor: { color: colors.textDim, borderColor: colors.borderStrong },
    settings: { fontFamily: fonts.bold, fontSize: 16, color: colors.text },
    nodeRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
    nodeName: { fontFamily: fonts.medium, fontSize: 13, color: colors.text, flexShrink: 1 },
    nodeSwitch: { fontSize: 12, color: colors.textDim },

    balanceRow: { flexDirection: 'row', alignItems: 'baseline', gap: space.sm },
    // Manrope's digits are taller than JetBrains Mono's: give the line room, or the tops get cut.
    balance: {
      fontFamily: fonts.bold,
      fontSize: 38,
      lineHeight: shape.radius > 0 ? 50 : undefined,
      paddingTop: shape.radius > 0 ? 2 : 0,
      color: colors.primary,
      flexShrink: 1,
    },
    unit: { color: colors.textDim, fontSize: 14 },
    fiatRow: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: space.sm },
    fiat: { color: colors.textDim, fontSize: 15 },
    gold: { color: colors.accent, fontSize: 13 },
    split: { flexDirection: 'row', flexWrap: 'wrap', columnGap: space.lg, rowGap: 2 },
    splitText: { color: colors.textDim, fontSize: 12 },
    eye: { fontFamily: fonts.bold, fontSize: 12, color: colors.textDim },
    // Calculator button right of the balance, under the eye.
    calcButton: { position: 'absolute', top: 0, right: 0, bottom: 0, justifyContent: 'center' },
    balanceRowCalc: { paddingRight: 40 },

    synced: { alignSelf: 'flex-start' },
    block: { gap: space.md },
    editBar: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: space.md,
      paddingVertical: space.sm,
      paddingHorizontal: space.sm,
      borderWidth: 1,
      borderColor: colors.accent,
      borderRadius: shape.radius,
    },
    editText: { flex: 1, fontSize: 12, color: colors.textDim },
    editReset: { fontFamily: fonts.medium, fontSize: 12, color: colors.textDim },
    editDone: { fontFamily: fonts.bold, fontSize: 13, color: colors.accent },
    actions: { flexDirection: 'row', gap: space.md },
    action: { flex: 1 },

    sectionLabel: { marginTop: space.sm },
    sectionRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end' },
    more: { fontFamily: fonts.bold, fontSize: 11, color: colors.accent },
    empty: { color: colors.textFaint, fontSize: 13 },
  }),
);
