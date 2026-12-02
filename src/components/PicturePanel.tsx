import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Avatar } from '@/avatar/Avatar';
import { pickAvatar, removeAvatar } from '@/avatar/pick';
import { useAvatar } from '@/avatar/store';
import { Button, ErrorText, Mono, Panel } from '@/components/ui';
import { errorMessage } from '@/lib/format';
import { useT } from '@/preferences/PreferencesContext';
import { makeStyles, space } from '@/theme';

/** Settings → picture: an own image (PNG, JPEG, GIF, WebP) instead of the Raijin mark. */
export function PicturePanel() {
  const styles = useStyles();
  const t = useT();
  const avatar = useAvatar();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const pick = async () => {
    setError(null);
    setBusy(true);
    try {
      await pickAvatar();
    } catch (e) {
      setError(errorMessage(e) === 'too-large' ? t('picture.tooLarge') : errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Panel label={t('picture.title')} collapsible defaultOpen={false}>
      <View style={styles.row}>
        <Avatar size={72} />
        <Mono style={styles.hint}>{t('picture.hint')}</Mono>
      </View>
      <ErrorText>{error}</ErrorText>
      <Button label={avatar ? t('picture.change') : t('picture.choose')} variant="secondary" loading={busy} onPress={pick} />
      {avatar ? <Button label={t('picture.remove')} variant="ghost" onPress={() => void removeAvatar()} /> : null}
    </Panel>
  );
}

const useStyles = makeStyles((colors) =>
  StyleSheet.create({
    row: { flexDirection: 'row', alignItems: 'center', gap: space.md },
    hint: { flex: 1, color: colors.textDim, fontSize: 12, lineHeight: 18 },
  }),
);
