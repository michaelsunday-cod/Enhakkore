import { Image } from 'expo-image';
import { sized } from '@/core/images';
import { View } from 'react-native';
import { Text, useTheme } from '@/ui';
import { initialsOf } from './format';

/** A person (round) or a group (`square`: a rounded square), as a picture or two letters. */
export function Avatar({ name, uri, size = 48, square = false }: { name: string; uri: string | null; size?: number; square?: boolean }) {
  const t = useTheme();
  const borderRadius = square ? Math.round(size * 0.27) : size / 2;
  if (uri) return <Image source={{ uri: sized(uri, size) }} style={{ width: size, height: size, borderRadius, backgroundColor: t.colors.surfaceRaised }} contentFit="cover" accessibilityIgnoresInvertColors />;
  return (
    <View style={{ width: size, height: size, borderRadius, backgroundColor: t.colors.surfaceRaised, borderWidth: 1, borderColor: t.colors.border, alignItems: 'center', justifyContent: 'center' }}>
      <Text weight="bold" maxFontSizeMultiplier={1} style={{ color: t.colors.text, fontSize: size * 0.34, lineHeight: size * 0.44 }}>
        {initialsOf(name)}
      </Text>
    </View>
  );
}
