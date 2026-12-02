import { useEffect, useState } from 'react';
import { StyleSheet } from 'react-native';

import { Button, ErrorText, Input, Label, Mono, Panel } from '@/components/ui';
import { errorMessage } from '@/lib/format';
import { DEFAULT_SP_SERVER, getCustomSpServer, getSpWifiOnly, setCustomSpServer, setSpWifiOnly } from '@/onchain/spscan';
import { useT } from '@/preferences/PreferencesContext';
import { makeStyles } from '@/theme';
import { useWallet } from '@/wallet/WalletContext';

/**
 * Settings → Silent payments: the index server (BlindBit Oracle) the app
 * scans for incoming silent payments. RaijinHub's by default; people with
 * their own node enter theirs (LAN, tailnet or .onion, which goes over Tor).
 */
export function SilentPaymentsPanel() {
  const styles = useStyles();
  const t = useT();
  const { nodes, activeNode, retry } = useWallet();
  const [value, setValue] = useState('');
  const [saved, setSaved] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [wifiOnly, setWifiOnly] = useState(false);

  useEffect(() => {
    void getSpWifiOnly().then(setWifiOnly);
    void getCustomSpServer().then((v) => {
      setValue(v ?? '');
      setSaved(v ?? '');
    });
  }, []);

  if (!nodes.some((n) => n.kind === 'onchain')) return null;

  const save = async (next: string | null) => {
    setError(null);
    try {
      await setCustomSpServer(next);
      const v = (await getCustomSpServer()) ?? '';
      setSaved(v);
      setValue(v);
      // Reconnect, so the next scan uses the new server.
      if (activeNode?.kind === 'onchain') void retry();
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  return (
    <Panel label={t('sp.title')} collapsible defaultOpen={false}>
      <Mono style={styles.hint}>{t('sp.intro')}</Mono>
      <Label>{t('electrum.spServer')}</Label>
      <Input
        value={value}
        onChangeText={setValue}
        placeholder={DEFAULT_SP_SERVER}
        autoCapitalize="none"
        autoCorrect={false}
        keyboardType="url"
      />
      <ErrorText>{error}</ErrorText>
      {value.trim() !== saved ? (
        <Button label={t('common.save')} variant="secondary" onPress={() => save(value.trim() || null)} />
      ) : null}
      {saved ? <Button label={t('electrum.useDefault')} variant="ghost" onPress={() => save(null)} /> : null}
      <Mono style={styles.hint}>{t('sp.active', { server: saved || DEFAULT_SP_SERVER })}</Mono>
      <Button
        label={wifiOnly ? t('sp.wifiOnlyOff') : t('sp.wifiOnlyOn')}
        variant="ghost"
        onPress={async () => {
          await setSpWifiOnly(!wifiOnly);
          setWifiOnly(!wifiOnly);
        }}
      />
      <Mono style={styles.hint}>{t(wifiOnly ? 'sp.wifiOnlyActive' : 'sp.wifiHint')}</Mono>
    </Panel>
  );
}

const useStyles = makeStyles((colors) =>
  StyleSheet.create({
    hint: { color: colors.textDim, fontSize: 12, lineHeight: 18 },
  }),
);
