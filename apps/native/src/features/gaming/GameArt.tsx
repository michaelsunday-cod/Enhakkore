import { View } from 'react-native';
import { SvgXml } from 'react-native-svg';
import { Text } from '@/ui';
import { DRAWINGS, GROUNDS, type Drawing } from './drawings';

/** Which drawing suits a game, by the words in its name. */
const SUITS: readonly [RegExp, Drawing][] = [
  [/minecraft|terraria|craft\b/i, 'blocks'],
  [/roblox|sims|gta|grand theft/i, 'town'],
  [/fortnite|pubg|free fire|warzone|battleground/i, 'island'],
  [/football|\bfc\b|fifa|soccer/i, 'goal'],
  [/racing|gran turismo|forza|need for speed|rocket league|asphalt/i, 'race'],
  [/chess|draughts|ludo|cards?\b|board|uno|bao/i, 'table'],
];
export const groundFor = (name: string) => GROUNDS[[...name].reduce((n, c) => (n * 31 + c.charCodeAt(0)) % 9973, 7) % GROUNDS.length]!;
export const lettersOf = (name: string) => name.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).slice(0, 2).map((w) => [...w][0]).join('').toUpperCase() || '?';

/**
 * One drawing per game and never the same one for two games: the first game it suits gets it, the others
 * get a colour. `shown` is what the page already gave its games, so a game's community wears its game's own.
 */
export function drawingsFor(games: readonly { slug: string; name: string; coverImage?: string | null; game?: { slug: string } | null }[], shown: Record<string, Drawing> = {}): Record<string, Drawing> {
  const used = new Set<Drawing>(Object.values(shown));
  const given: Record<string, Drawing> = {};
  for (const g of games) {
    if (g.coverImage) continue;
    const own = g.game && shown[g.game.slug];
    if (own) {
      given[g.slug] = own;
      continue;
    }
    const found = SUITS.find(([words]) => words.test(g.name))?.[1];
    if (found && !used.has(found)) {
      used.add(found);
      given[g.slug] = found;
    }
  }
  return given;
}

/** The picture of something that has none: our drawing, or its first letters on a bright ground. Decorative. */
export function GameArt({ name, size, drawing }: { name: string; size: number; drawing?: Drawing }) {
  if (drawing) return <View aria-hidden testID={`game-drawing-${drawing}`}><SvgXml xml={DRAWINGS[drawing]} width={size} height={size} /></View>;
  const [ground, words] = groundFor(name);
  return (
    <View aria-hidden testID="game-letters" style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center', backgroundColor: ground }}>
      <Text weight="bold" allowFontScaling={false} style={{ color: words, fontSize: size * 0.34, lineHeight: size * 0.44 }}>{lettersOf(name)}</Text>
    </View>
  );
}
