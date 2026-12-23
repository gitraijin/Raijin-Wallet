import { useLocalSearchParams } from 'expo-router';

import { PriceChart } from '@/components/PriceChart';
import { Header, Screen } from '@/components/ui';
import { CHART_RANGES } from '@/lib/price-history';
import { useT } from '@/preferences/PreferencesContext';

/** The price chart from the home screen's balance card, full screen. */
export default function Chart() {
  const t = useT();
  const { range } = useLocalSearchParams<{ range?: string }>();
  return (
    <Screen>
      <Header title={t('chart.title')} />
      <PriceChart full initialRange={CHART_RANGES.find((r) => r === range)} />
    </Screen>
  );
}
