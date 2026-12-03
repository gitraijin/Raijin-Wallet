import { Image } from 'expo-image';
import { View } from 'react-native';

import { BrandMark } from '@/components/BrandMark';
import { useTheme } from '@/theme';

import { useAvatar } from './store';

/** The user's picture (round, GIFs animate) or the Raijin mark. */
export function Avatar({ size }: { size: number }) {
  const uri = useAvatar();
  const { colors, mark } = useTheme();
  if (!uri) return <BrandMark size={size} color={mark} />;
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        overflow: 'hidden',
        borderWidth: 1.5,
        borderColor: colors.primary,
        backgroundColor: colors.surface,
      }}>
      <Image source={{ uri }} style={{ width: '100%', height: '100%' }} contentFit="cover" autoplay />
    </View>
  );
}
