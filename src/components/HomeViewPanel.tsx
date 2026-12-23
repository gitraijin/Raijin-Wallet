import { StyleSheet, View } from 'react-native';

import { Button, Label, Mono, Panel, Segmented } from '@/components/ui';
import type { TKey } from '@/i18n';
import {
  HIDDEN_PARTS,
  HOME_BLOCKS,
  HOME_TX_COUNTS,
  type HiddenPart,
  type HomeTxCount,
  usePreferences,
} from '@/preferences/PreferencesContext';
import { useSecurity } from '@/security/SecurityContext';
import { makeStyles, space } from '@/theme';
import { useWallet } from '@/wallet/WalletContext';

const PART_LABEL: Record<HiddenPart, TKey> = {
  send: 'homeView.send',
  cashu: 'homeView.cashu',
  channels: 'homeView.channels',
};

/**
 * Per wallet: what its home screen shows. A wallet that strangers pay into
 * (a shop counter, a tip jar) can hide sending, ecash and channels. Showing
 * them again asks for the PIN, so whoever holds the phone cannot just undo it.
 */
export function HomeViewPanel() {
  const styles = useStyles();
  const prefs = usePreferences();
  const { t } = prefs;
  const { activeNode, backend } = useWallet();
  const security = useSecurity();
  if (!activeNode) return null;
  const hidden = prefs.homeHide[activeNode.id] ?? [];
  const parts = HIDDEN_PARTS.filter((p) => p !== 'channels' || backend?.channels || hidden.includes(p));

  const save = (next: HiddenPart[]) => {
    const all = { ...prefs.homeHide };
    if (next.length) all[activeNode.id] = next;
    else delete all[activeNode.id];
    prefs.update({ homeHide: all });
  };

  const set = async (part: HiddenPart, show: boolean) => {
    if (show === !hidden.includes(part)) return;
    if (show && security.pinSet && !(await security.authenticate(t('homeView.unlock')))) return;
    save(show ? hidden.filter((p) => p !== part) : [...hidden, part]);
  };

  const receiveOnly = parts.every((p) => hidden.includes(p));

  return (
    <Panel label={t('homeView.title')} collapsible defaultOpen={false}>
      <Label>{t('simple.title')}</Label>
      <Segmented
        options={[
          { value: 'on', label: t('common.on') },
          { value: 'off', label: t('common.off') },
        ]}
        value={prefs.simple ? 'on' : 'off'}
        onChange={(v) => prefs.update({ simple: v === 'on' })}
      />
      <Mono style={[styles.dim, styles.after]}>{t('simple.hint')}</Mono>
      <Mono style={styles.dim}>{t('homeView.intro', { name: activeNode.name })}</Mono>
      {parts.map((part) => (
        <View key={part} style={styles.part}>
          <Label>{t(PART_LABEL[part])}</Label>
          <Segmented
            options={[
              { value: 'show', label: t('homeView.show') },
              { value: 'hide', label: t('homeView.hide') },
            ]}
            value={hidden.includes(part) ? 'hide' : 'show'}
            onChange={(v) => void set(part, v === 'show')}
          />
        </View>
      ))}
      <Button
        label={receiveOnly ? t('homeView.showAll') : t('homeView.receiveOnly')}
        variant="ghost"
        onPress={async () => {
          if (receiveOnly) {
            if (security.pinSet && !(await security.authenticate(t('homeView.unlock')))) return;
            save([]);
          } else {
            save([...parts]);
          }
        }}
      />
      <Mono style={styles.dim}>{security.pinSet ? t('homeView.pinNote') : t('homeView.noPinNote')}</Mono>
      <Label style={styles.gap}>{t('homeView.txCount')}</Label>
      <Segmented
        options={HOME_TX_COUNTS.map((n) => ({ value: String(n), label: n === 0 ? t('common.off') : String(n) }))}
        value={String(prefs.homeTxCount)}
        onChange={(v) => prefs.update({ homeTxCount: Number(v) as HomeTxCount })}
      />
      <Mono style={styles.dim}>{t('homeView.txCountHint')}</Mono>
      <Label style={styles.gap}>{t('homeView.arrange')}</Label>
      <Mono style={styles.dim}>{t('homeView.arrangeHint')}</Mono>
      <Button label={t('home.arrangeReset')} variant="ghost" onPress={() => prefs.update({ homeOrder: HOME_BLOCKS, homeSwap: [] })} />
    </Panel>
  );
}

const useStyles = makeStyles((colors) =>
  StyleSheet.create({
    dim: { color: colors.textDim, fontSize: 12, lineHeight: 18 },
    gap: { marginTop: space.sm },
    after: { marginBottom: space.sm },
    part: { gap: space.xs },
  }),
);
