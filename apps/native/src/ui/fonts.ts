import { InstrumentSerif_400Regular } from '@expo-google-fonts/instrument-serif/400Regular';
import { SchibstedGrotesk_400Regular } from '@expo-google-fonts/schibsted-grotesk/400Regular';
import { SchibstedGrotesk_500Medium } from '@expo-google-fonts/schibsted-grotesk/500Medium';
import { SchibstedGrotesk_600SemiBold } from '@expo-google-fonts/schibsted-grotesk/600SemiBold';
import { SchibstedGrotesk_700Bold } from '@expo-google-fonts/schibsted-grotesk/700Bold';
import { fonts } from '@enhakkore/design-tokens';

/**
 * Passed to expo-font's useFonts: token family name → bundled file.
 * One import per weight, never the package index: the index pulls in every
 * weight of the family, and each one ships inside the app.
 * `fonts.display` is the bold weight, already listed; the serif is only for the logo's name.
 */
export const FONT_FILES = {
  [fonts.body]: SchibstedGrotesk_400Regular,
  [fonts.bodyMedium]: SchibstedGrotesk_500Medium,
  [fonts.bodySemibold]: SchibstedGrotesk_600SemiBold,
  [fonts.bodyBold]: SchibstedGrotesk_700Bold,
  [fonts.wordmark]: InstrumentSerif_400Regular,
};
