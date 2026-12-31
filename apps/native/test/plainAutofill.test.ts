/* The yellow box Android draws over a field filled from saved passwords. */
import config from '../app.config';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { plainAutofill } = require('../plugins/withPlainAutofill');
const styles = () => ({ resources: { $: {}, style: [{ $: { name: 'AppTheme', parent: 'Theme.EdgeToEdge' }, item: [{ $: { name: 'colorPrimary' }, _: '#000' }] }] } });

test('is see-through in the app theme, added once, and nothing else changes', () => {
  const once = plainAutofill(styles());
  const twice = plainAutofill(once);
  expect(twice.resources.style).toHaveLength(1);
  expect(twice.resources.style[0].item).toEqual([
    { $: { name: 'colorPrimary' }, _: '#000' },
    { $: { name: 'android:autofilledHighlight', 'tools:targetApi': '26' }, _: '@android:color/transparent' },
  ]);
});

test('is part of the app that is built', () => {
  expect(config.plugins).toContain('./plugins/withPlainAutofill');
});
