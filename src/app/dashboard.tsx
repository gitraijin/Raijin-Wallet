import * as Clipboard from 'expo-clipboard';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Chips, ErrorText, Header, InfoRow, Label, Mono, Panel } from '@/components/ui';
import type { Channel, ForwardEvent, NodeStatus, RoutingSummary } from '@/lightning';
import { errorMessage, formatTimestamp, truncateMiddle } from '@/lib/format';
import {
  changePercent,
  earningsByPeer,
  feeBuckets,
  type ForwardGroup,
  groupForwards,
  liquidityOf,
} from '@/lib/forwards';
import { usePreferences } from '@/preferences/PreferencesContext';
import { useAmount } from '@/preferences/useAmount';
import { fonts, makeStyles, space, useTheme } from '@/theme';
import { useWallet } from '@/wallet/WalletContext';

const PERIODS = ['1', '7', '30', '90'] as const;
type Period = (typeof PERIODS)[number];
/** Groups shown before "show more". */
const PAGE = 30;

type Data = {
  status: NodeStatus | null;
  summary: RoutingSummary | null;
  forwards: ForwardEvent[];
  /** The period before, for the comparison. */
  previous: ForwardEvent[];
  channels: Channel[] | null;
  /** Unix seconds of the load, for the chart (no clock reads during render). */
  loadedAt: number;
};

/** Node dashboard (LND): earnings, chart, best channels, liquidity, grouped forwards, node status. */
export default function Dashboard() {
  const styles = useStyles();
  const { colors } = useTheme();
  const { t } = usePreferences();
  const amount = useAmount();
  const { backend } = useWallet();
  const routing = backend?.routing;
  const channelsApi = backend?.channels;
  const [period, setPeriod] = useState<Period>('7');
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [openGroup, setOpenGroup] = useState<string | null>(null);
  const [bar, setBar] = useState<number | null>(null);
  const [shown, setShown] = useState(PAGE);

  const fetchAll = useCallback(async (): Promise<Data | null> => {
    if (!routing) return null;
    const days = Number(period);
    const [status, summary, forwards, previous, channels] = await Promise.all([
      routing.status(),
      routing.summary(),
      routing.forwards(days),
      // The comparison is extra: without it the dashboard still works.
      routing.forwards(days, days).catch(() => [] as ForwardEvent[]),
      channelsApi ? channelsApi.list().catch(() => null) : Promise.resolve(null),
    ]);
    // Where LND gave no peer name (closed channel, old node), use the channel list's.
    const names = new Map((channels ?? []).flatMap((c) => (c.chanId && c.alias ? [[c.chanId, c.alias] as const] : [])));
    const named = (list: ForwardEvent[]) =>
      list.map((f) => ({
        ...f,
        channelIn: (f.channelIn === f.chanIdIn || f.channelIn === '?') && f.chanIdIn ? (names.get(f.chanIdIn) ?? f.channelIn) : f.channelIn,
        channelOut:
          (f.channelOut === f.chanIdOut || f.channelOut === '?') && f.chanIdOut ? (names.get(f.chanIdOut) ?? f.channelOut) : f.channelOut,
      }));
    return {
      status,
      summary,
      forwards: named(forwards),
      previous: named(previous),
      channels,
      loadedAt: Math.floor(Date.now() / 1000),
    };
  }, [routing, channelsApi, period]);

  useEffect(() => {
    let cancelled = false;
    fetchAll()
      .then((next) => {
        if (cancelled) return;
        setError(null);
        setData(next);
      })
      .catch((e) => !cancelled && setError(errorMessage(e)));
    return () => {
      cancelled = true;
    };
  }, [fetchAll]);

  const onRefresh = async () => {
    setRefreshing(true);
    try {
      setData(await fetchAll());
      setError(null);
    } catch (e) {
      setError(errorMessage(e));
    }
    setRefreshing(false);
  };

  const days = Number(period);
  const view = useMemo(() => {
    if (!data) return null;
    const sum = (list: ForwardEvent[], pick: (f: ForwardEvent) => bigint) => list.reduce((s, f) => s + pick(f), 0n);
    const feeMsat = sum(data.forwards, (f) => f.feeMsat);
    const volume = sum(data.forwards, (f) => f.amountOutSats);
    const prevFee = sum(data.previous, (f) => f.feeMsat);
    const prevVolume = sum(data.previous, (f) => f.amountOutSats);
    const buckets = feeBuckets(data.forwards, days, data.loadedAt);
    return {
      feeMsat,
      volume,
      // Effective rate earned on what was forwarded.
      ppm: volume > 0n ? (feeMsat * 1000n) / volume : 0n,
      feeChange: changePercent(feeMsat, prevFee),
      countChange: changePercent(BigInt(data.forwards.length), BigInt(data.previous.length)),
      volumeChange: changePercent(volume, prevVolume),
      buckets,
      max: buckets.reduce((m, v) => (v > m ? v : m), 0n),
      peers: earningsByPeer(data.forwards).slice(0, 5),
      groups: groupForwards(data.forwards),
      liquidity: data.channels ? liquidityOf(data.channels) : null,
    };
  }, [data, days]);

  if (!routing) {
    return (
      <SafeAreaView style={styles.screen}>
        <View style={styles.content}>
          <Header title={t('dashboard.title')} />
          <Mono style={styles.dim}>{t('dashboard.unsupported')}</Mono>
        </View>
      </SafeAreaView>
    );
  }

  const status = data?.status;
  const summary = data?.summary;
  const hourly = days === 1;
  const bucketLabel = (index: number) => {
    if (!data || !view) return '';
    const size = hourly ? 3600 : 86400;
    const start = (Math.floor(data.loadedAt / size) - (view.buckets.length - 1 - index)) * size;
    const date = new Date(start * 1000);
    return hourly
      ? date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
      : date.toLocaleDateString([], { day: '2-digit', month: '2-digit' });
  };

  return (
    <SafeAreaView style={styles.screen} edges={['top', 'bottom']}>
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.accent} />}>
        <Header title={t('dashboard.title')} />
        <ErrorText>{error}</ErrorText>

        {status ? (
          // One line: is the node fine?
          <View style={styles.statusLine}>
            <View
              style={[
                styles.dot,
                { backgroundColor: status.syncedToChain && status.syncedToGraph ? colors.success : colors.accent },
              ]}
            />
            <Mono style={styles.statusText} numberOfLines={1}>
              {[
                status.alias || t('dashboard.node'),
                status.syncedToChain && status.syncedToGraph ? t('dashboard.synced') : t('dashboard.notSynced'),
                t('dashboard.channelShort', { active: status.activeChannels, total: status.activeChannels + status.inactiveChannels }),
                t('dashboard.peerShort', { peers: status.peers }),
              ].join(' · ')}
            </Mono>
          </View>
        ) : null}

        <Chips
          options={PERIODS.map((p) => ({ value: p, label: t('dashboard.days', { days: p }) }))}
          value={period}
          onChange={(p) => {
            setPeriod(p);
            setBar(null);
            setShown(PAGE);
          }}
        />

        {view ? (
          <Panel label={t('dashboard.earnedIn', { days: period })} accent={colors.borderStrong}>
            <View style={styles.heroRow}>
              <Mono style={styles.hero} adjustsFontSizeToFit numberOfLines={1}>
                {amount.value(view.feeMsat / 1000n)}
              </Mono>
              <Mono style={styles.heroUnit}>{amount.unitLabel}</Mono>
            </View>
            <Mono style={styles.dim}>
              {`${amount.group(view.feeMsat)} msat`}
              {amount.fiatGold(view.feeMsat / 1000n) ? `  ${amount.fiatGold(view.feeMsat / 1000n)}` : ''}
            </Mono>
            <Change value={view.feeChange} days={period} />
            <View style={styles.tiles}>
              <Tile label={t('dashboard.count')} value={String(data?.forwards.length ?? 0)} change={view.countChange} />
              <Tile label={t('dashboard.volume')} value={amount.format(view.volume)} change={view.volumeChange} />
              <Tile label={t('dashboard.effRate')} value={`${amount.group(view.ppm)} ppm`} />
            </View>
          </Panel>
        ) : null}

        {view ? (
          <View style={styles.chartBox}>
            <View style={styles.chartHead}>
              <Label>{hourly ? t('dashboard.perHour') : t('dashboard.perDay')}</Label>
              <Mono style={styles.dim}>
                {bar !== null
                  ? `${bucketLabel(bar)}  +${amount.group(view.buckets[bar] ?? 0n)} msat`
                  : t('dashboard.tapBar')}
              </Mono>
            </View>
            <View style={styles.chart} accessibilityLabel={t('dashboard.chart')}>
              {view.buckets.map((v, i) => (
                <Pressable
                  key={i}
                  style={styles.barHit}
                  onPress={() => setBar(bar === i ? null : i)}
                  accessibilityLabel={`${bucketLabel(i)} ${amount.group(v)} msat`}>
                  <View
                    style={[
                      styles.bar,
                      {
                        backgroundColor: bar === i ? colors.accent : v > 0n ? colors.primary : colors.border,
                        height: view.max > 0n ? Math.max(2, Number((v * 96n) / view.max)) : 2,
                      },
                    ]}
                  />
                </Pressable>
              ))}
            </View>
            <View style={styles.axis}>
              <Mono style={styles.faint}>{bucketLabel(0)}</Mono>
              <Mono style={styles.faint}>{hourly ? t('dashboard.now') : t('dashboard.today')}</Mono>
            </View>
          </View>
        ) : null}

        {view && view.peers.length > 0 ? (
          <Panel label={t('dashboard.topChannels')}>
            {view.peers.map((p) => {
              const share = view.feeMsat > 0n ? Number((p.feeMsat * 1000n) / view.feeMsat) / 10 : 0;
              return (
                <View key={p.name} style={styles.peer}>
                  <View style={styles.peerHead}>
                    <Mono style={styles.peerName} numberOfLines={1}>
                      {p.name}
                    </Mono>
                    <Mono style={[styles.peerFee, { color: colors.success }]}>{`+${amount.group(p.feeMsat)} msat`}</Mono>
                  </View>
                  <View style={styles.track}>
                    <View style={[styles.fill, { width: `${Math.max(2, share)}%`, backgroundColor: colors.primary }]} />
                  </View>
                  <Mono style={styles.faint}>
                    {t('dashboard.peerLine', { count: p.count, volume: amount.format(p.volumeSats), share: share.toFixed(0) })}
                  </Mono>
                </View>
              );
            })}
          </Panel>
        ) : null}

        {view?.liquidity && view.liquidity.total > 0 ? (
          <Panel label={t('dashboard.liquidity')}>
            <LiquidityBar local={view.liquidity.localSats} remote={view.liquidity.remoteSats} />
            <View style={styles.peerHead}>
              <Mono style={styles.dim}>{`↑ ${t('dashboard.outbound')} ${amount.format(view.liquidity.localSats)}`}</Mono>
              <Mono style={styles.dim}>{`${t('dashboard.inbound')} ${amount.format(view.liquidity.remoteSats)} ↓`}</Mono>
            </View>
          </Panel>
        ) : null}

        <View style={styles.sectionRow}>
          <Label>{t('dashboard.forwards')}</Label>
          {view && view.groups.length < (data?.forwards.length ?? 0) ? (
            <Mono style={styles.faint}>{t('dashboard.grouped', { groups: view.groups.length, count: data?.forwards.length ?? 0 })}</Mono>
          ) : null}
        </View>
        {view?.groups.slice(0, shown).map((g) => (
          <GroupRow key={g.key} group={g} open={openGroup === g.key} onToggle={() => setOpenGroup(openGroup === g.key ? null : g.key)} />
        ))}
        {view && view.groups.length > shown ? (
          <Pressable onPress={() => setShown((n) => n + PAGE)} hitSlop={8}>
            <Mono style={styles.more}>{t('dashboard.more', { count: view.groups.length - shown })}</Mono>
          </Pressable>
        ) : null}
        {data && data.forwards.length === 0 ? <Mono style={styles.dim}>{t('dashboard.noForwards')}</Mono> : null}

        {status ? (
          <Panel label={t('dashboard.node')} collapsible defaultOpen={false}>
            <InfoRow
              k="pubkey"
              v={truncateMiddle(status.pubkey, 10)}
              onPress={() => void Clipboard.setStringAsync(status.uris[0] ?? status.pubkey)}
            />
            <InfoRow k={t('dashboard.version')} v={status.version.split(' ')[0]} />
            <InfoRow k={t('dashboard.block')} v={String(status.blockHeight)} />
            <InfoRow
              k={t('dashboard.sync')}
              v={`${status.syncedToChain ? '✓' : '✕'} chain  ${status.syncedToGraph ? '✓' : '✕'} graph`}
            />
            <InfoRow
              k={t('dashboard.channels')}
              v={t('dashboard.channelCounts', {
                active: status.activeChannels,
                inactive: status.inactiveChannels,
                pending: status.pendingChannels,
              })}
            />
            <InfoRow k={t('dashboard.peers')} v={String(status.peers)} />
          </Panel>
        ) : null}

        {summary ? (
          <Panel label={t('dashboard.fees')} collapsible defaultOpen={false}>
            <InfoRow k={t('dashboard.day')} v={amount.format(summary.daySats)} />
            <InfoRow k={t('dashboard.week')} v={amount.format(summary.weekSats)} />
            <InfoRow k={t('dashboard.month')} v={amount.format(summary.monthSats)} strong />
            <InfoRow k={t('dashboard.avgFee')} v={`${summary.averageFeePpm} ppm`} />
          </Panel>
        ) : null}
        {view ? null : error ? null : <Mono style={styles.dim}>{t('common.loading')}</Mono>}
      </ScrollView>
    </SafeAreaView>
  );
}

/** "▲ 12 % vs. previous 7 d" */
function Change({ value, days }: { value: number | null; days: string }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const { t } = usePreferences();
  if (value === null) return null;
  const up = value >= 0;
  return (
    <Mono style={[styles.change, { color: up ? colors.success : colors.danger }]}>
      {`${up ? '▲' : '▼'} ${Math.abs(value).toFixed(value !== 0 && Math.abs(value) < 10 ? 1 : 0)} %  `}
      <Mono style={styles.dim}>{t('dashboard.vsPrevious', { days })}</Mono>
    </Mono>
  );
}

function Tile({ label, value, change }: { label: string; value: string; change?: number | null }) {
  const styles = useStyles();
  const { colors } = useTheme();
  return (
    <View style={styles.tile}>
      <Mono style={styles.tileLabel} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>
        {label}
      </Mono>
      <Mono style={styles.tileValue} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>
        {value}
      </Mono>
      {change !== undefined && change !== null ? (
        <Mono style={[styles.tileChange, { color: change >= 0 ? colors.success : colors.danger }]}>
          {`${change >= 0 ? '▲' : '▼'} ${Math.abs(change).toFixed(0)} %`}
        </Mono>
      ) : null}
    </View>
  );
}

function LiquidityBar({ local, remote }: { local: bigint; remote: bigint }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const total = local + remote;
  const share = total > 0n ? Number((local * 1000n) / total) / 10 : 0;
  return (
    <View style={[styles.track, styles.liqTrack]}>
      <View style={[styles.fill, { width: `${share}%`, backgroundColor: colors.primary }]} />
      <View style={[styles.fill, { flex: 1, backgroundColor: colors.accent, opacity: 0.55 }]} />
    </View>
  );
}

/** One route at one time; several forwards collapse into "3× A → B". */
function GroupRow({ group: g, open, onToggle }: { group: ForwardGroup; open: boolean; onToggle: () => void }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const { t } = usePreferences();
  const amount = useAmount();
  const many = g.events.length > 1;
  const [openForward, setOpenForward] = useState<number | null>(null);
  const time = (s: number) => new Date(s * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  return (
    <View style={styles.forward}>
      <Pressable
        onPress={onToggle}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        style={styles.row}>
        <View style={styles.left}>
          <Mono style={styles.route} numberOfLines={1}>
            {`${open ? '▾' : '▸'} ${many ? `${g.events.length}× ` : ''}${g.channelIn} → ${g.channelOut}`}
          </Mono>
          <Mono style={styles.dim}>
            {many && g.last !== g.first
              ? `${formatTimestamp(g.first).slice(0, 10)} ${time(g.first)}–${time(g.last)}`
              : formatTimestamp(g.last)}
          </Mono>
        </View>
        <View style={styles.right}>
          <Mono style={styles.amount}>{amount.format(g.amountOutSats)}</Mono>
          <Mono style={[styles.dim, { color: colors.success }]}>{`+${amount.group(g.feeMsat)} msat`}</Mono>
        </View>
      </Pressable>
      {open && !many ? <ForwardDetails forward={g.events[0]} /> : null}
      {open && many ? (
        <View style={styles.details}>
          <Mono style={styles.dim}>{t('dashboard.groupHint')}</Mono>
          {g.events.map((f, i) => (
            <View key={`${f.timestamp}-${i}`}>
              <Pressable onPress={() => setOpenForward(openForward === i ? null : i)} style={styles.subRow}>
                <Mono style={styles.dim}>{`${openForward === i ? '▾' : '▸'} ${time(f.timestamp)}`}</Mono>
                <Mono style={styles.dim}>{`${amount.format(f.amountOutSats)}  +${amount.group(f.feeMsat)} msat`}</Mono>
              </Pressable>
              {openForward === i ? <ForwardDetails forward={f} /> : null}
            </View>
          ))}
        </View>
      ) : null}
    </View>
  );
}

/** Expanded forward: both channels, exact amounts, fee and effective rate. */
function ForwardDetails({ forward: f }: { forward: ForwardEvent }) {
  const styles = useStyles();
  const { t } = usePreferences();
  const amount = useAmount();
  const outMsat = f.amountOutMsat ?? f.amountOutSats * 1000n;
  const inMsat = f.amountInMsat ?? f.amountInSats * 1000n;
  // Effective fee rate of this forward: fee / amount forwarded, in parts per million.
  const ppm = outMsat > 0n ? (f.feeMsat * 1_000_000n) / outMsat : 0n;
  const time = new Date(f.timestamp * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  const channel = (alias: string, id?: string) => (id && alias !== id ? `${alias}\n${id}` : alias);
  const copy = (id?: string) => (id ? () => void Clipboard.setStringAsync(id) : undefined);
  return (
    <View style={styles.details}>
      <InfoRow k={t('forward.time')} v={`${formatTimestamp(f.timestamp).slice(0, 10)} ${time}`} />
      <InfoRow k={t('forward.in')} v={channel(f.channelIn, f.chanIdIn)} onPress={copy(f.chanIdIn)} />
      <InfoRow k={t('forward.out')} v={channel(f.channelOut, f.chanIdOut)} onPress={copy(f.chanIdOut)} />
      <InfoRow k={t('forward.amountIn')} v={`${amount.format(f.amountInSats)}\n${amount.group(inMsat)} msat`} />
      <InfoRow k={t('forward.amountOut')} v={`${amount.format(f.amountOutSats)}\n${amount.group(outMsat)} msat`} />
      <InfoRow k={t('forward.fee')} v={`${amount.group(f.feeMsat)} msat`} strong />
      <InfoRow k={t('forward.rate')} v={`${amount.group(ppm)} ppm`} />
      {f.chanIdIn || f.chanIdOut ? <Mono style={styles.dim}>{t('forward.copyHint')}</Mono> : null}
    </View>
  );
}

const useStyles = makeStyles((colors) =>
  StyleSheet.create({
    screen: { flex: 1, backgroundColor: colors.bg },
    content: { padding: space.md, gap: space.md },
    dim: { color: colors.textDim, fontSize: 11 },
    faint: { color: colors.textFaint, fontSize: 10 },
    statusLine: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
    dot: { width: 8, height: 8, borderRadius: 4 },
    statusText: { fontFamily: fonts.medium, fontSize: 12, color: colors.text, flexShrink: 1 },
    heroRow: { flexDirection: 'row', alignItems: 'baseline', gap: space.sm },
    hero: { fontFamily: fonts.bold, fontSize: 34, color: colors.primary, flexShrink: 1 },
    heroUnit: { color: colors.textDim, fontSize: 14 },
    change: { fontFamily: fonts.bold, fontSize: 12 },
    tiles: { flexDirection: 'row', gap: space.sm, marginTop: space.sm },
    tile: {
      flex: 1,
      gap: 2,
      padding: space.sm,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: 6,
    },
    tileLabel: { color: colors.textDim, fontSize: 10, letterSpacing: 0.5 },
    tileValue: { fontFamily: fonts.bold, fontSize: 13, color: colors.text },
    tileChange: { fontSize: 10, fontFamily: fonts.medium },
    chartBox: { gap: 6 },
    chartHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end' },
    chart: {
      flexDirection: 'row',
      alignItems: 'flex-end',
      height: 100,
      borderBottomWidth: 1,
      borderBottomColor: colors.borderStrong,
    },
    barHit: { flex: 1, height: '100%', justifyContent: 'flex-end', paddingHorizontal: 1 },
    bar: { borderTopLeftRadius: 2, borderTopRightRadius: 2 },
    axis: { flexDirection: 'row', justifyContent: 'space-between' },
    peer: { gap: 3, paddingVertical: 4 },
    peerHead: { flexDirection: 'row', justifyContent: 'space-between', gap: space.md },
    peerName: { fontFamily: fonts.medium, fontSize: 12, color: colors.text, flexShrink: 1 },
    peerFee: { fontFamily: fonts.bold, fontSize: 12 },
    track: { height: 6, borderRadius: 3, backgroundColor: colors.border, overflow: 'hidden', flexDirection: 'row' },
    liqTrack: { height: 10, borderRadius: 5 },
    fill: { height: '100%' },
    sectionRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end', marginTop: space.sm },
    more: { fontFamily: fonts.bold, fontSize: 11, color: colors.accent, textAlign: 'center', paddingVertical: space.sm },
    forward: { borderBottomWidth: 1, borderBottomColor: colors.border },
    row: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      gap: space.md,
      paddingVertical: 6,
    },
    subRow: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 4 },
    details: { gap: space.xs, paddingBottom: space.sm, paddingLeft: space.sm },
    left: { flexShrink: 1, gap: 2 },
    right: { alignItems: 'flex-end', gap: 2 },
    route: { fontFamily: fonts.medium, fontSize: 12 },
    amount: { fontFamily: fonts.bold, fontSize: 12 },
  }),
);
