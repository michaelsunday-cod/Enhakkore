/* Light, Dark or System, remembered on this phone; and the separate test app's configuration. */
import { palettes } from '@enhakkore/design-tokens/redesign';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import fs from 'fs';
import path from 'path';
import { Appearance, View } from 'react-native';
import { memoryStore, setStoreForTests, type KeyValueStore } from '../src/core/storage/store';
import { RedesignThemeProvider, ThemePicker, applySavedTheme, chooseTheme, savedTheme, useColors } from '../src/redesign';

jest.mock('expo-haptics', () => ({ selectionAsync: jest.fn(async () => undefined), impactAsync: jest.fn(async () => undefined), notificationAsync: jest.fn(async () => undefined), ImpactFeedbackStyle: { Light: 'light' }, NotificationFeedbackType: { Success: 'success', Warning: 'warning' } }));

let store: KeyValueStore;
let native: jest.SpyInstance;
beforeEach(() => { store = memoryStore(); setStoreForTests(store); native = jest.spyOn(Appearance, 'setColorScheme').mockImplementation(() => undefined); });
afterEach(async () => { await act(async () => chooseTheme('system')); jest.restoreAllMocks(); setStoreForTests(null); });

const words = { light: 'Light', dark: 'Dark', system: 'System' };
const Ground = () => <View testID="s" style={{ backgroundColor: useColors().surface }} />;
const Page = () => <RedesignThemeProvider><ThemePicker label="Theme" words={words} /><Ground /></RedesignThemeProvider>;
const ground = () => screen.getByTestId('s').props.style.backgroundColor;
const checked = () => (['light', 'dark', 'system'] as const).filter((k) => screen.getByTestId(`theme-${k}`).props.accessibilityState.checked);

describe('the choice', () => {
  it('starts as Light whatever the phone says, applies at once, and is still there after the app restarts', async () => {
    expect(savedTheme()).toBe('light');
    applySavedTheme();
    expect(native).toHaveBeenLastCalledWith('light');
    const first = await render(<Page />);
    expect(checked()).toEqual(['light']);
    expect(ground()).toBe(palettes.light.surface);
    await fireEvent.press(screen.getByTestId('theme-dark'));
    expect(checked()).toEqual(['dark']);
    expect(ground()).toBe(palettes.dark.surface);
    expect(store.getString('settings.theme')).toBe('dark');
    expect(native).toHaveBeenLastCalledWith('dark');
    await first.unmount();
    native.mockClear();
    applySavedTheme();
    expect(native).toHaveBeenCalledWith('dark');
    await render(<Page />);
    expect(ground()).toBe(palettes.dark.surface);
    await fireEvent.press(screen.getByTestId('theme-light'));
    expect(ground()).toBe(palettes.light.surface);
    await fireEvent.press(screen.getByTestId('theme-system'));
    expect(native).toHaveBeenLastCalledWith('auto');
    expect(savedTheme()).toBe('system');
    expect(store.getString('settings.theme')).toBe('system');
  });

  it('anything unknown in storage is Light', () => {
    for (const bad of ['', 'blue', 'DARK', '{}']) { store.set('settings.theme', bad); expect(savedTheme()).toBe('light'); }
  });

  it('works when the phone will not save, until the app closes', async () => {
    setStoreForTests({ ...store, getString: () => { throw new Error('locked'); }, set: () => { throw new Error('full'); } });
    await render(<Page />);
    await fireEvent.press(screen.getByTestId('theme-dark'));
    expect(ground()).toBe(palettes.dark.surface);
  });

  it('signing out does not touch it: only its own file writes that key, and no code empties the whole store', () => {
    const files = (dir: string): string[] => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => { const f = path.join(dir, e.name); return e.isDirectory() ? files(f) : /\.tsx?$/.test(f) ? [f] : []; });
    const src = path.resolve(__dirname, '../src');
    const text = files(src).filter((f) => !f.endsWith('themeChoice.ts') && !f.endsWith(path.join('storage', 'store.ts'))).map((f) => fs.readFileSync(f, 'utf8')).join('\n');
    expect(text).not.toMatch(/['"]settings\.theme['"]|themeKeys/);
    expect(text).not.toMatch(/getStore\(\)\.keys\(\)|clearAll\(\)/);
  });
});

describe('the test app', () => {
  const load = (env: Record<string, string>) => {
    const before = { ...process.env };
    // Start from no variant, whatever the shell running the tests has set.
    delete process.env.ENHAKKORE_TEST_APP;
    delete process.env.ENHAKKORE_PREVIEW_APP;
    Object.assign(process.env, env);
    try { let c: any; jest.isolateModules(() => { c = require('../app.config').default; }); return c; } finally { process.env = before; }
  };
  it('is another app: own name, package and entry, no links, no server, no permissions', () => {
    const real = load({});
    const app = load({ ENHAKKORE_TEST_APP: '1', GOOGLE_SERVICES_FILE: './x.json', ANDROID_VERSION_CODE: '9' });
    expect([app.name, app.android.package, app.scheme]).toEqual(['Enhakkore Test', 'com.enhakkore.designtest', 'enhakkoretest']);
    expect([app.slug, app.scheme, app.android.package]).not.toEqual([real.slug, real.scheme, real.android.package]);
    expect(app.android.intentFilters).toBeUndefined();
    expect(app.android.googleServicesFile).toBeUndefined();
    expect(app.extra.apiUrl).toBeUndefined();
    expect(app.android.blockedPermissions).toEqual(expect.arrayContaining(['android.permission.INTERNET', 'android.permission.CAMERA', 'android.permission.ACCESS_FINE_LOCATION']));
    expect(JSON.stringify(app)).not.toMatch(/onrender|theenhakkore|PlayUploadSigning/);
  });
  it('the preview app is the real app under another name and package, with no links, push or store signing', () => {
    const real = load({});
    const app = load({ ENHAKKORE_PREVIEW_APP: '1', GOOGLE_SERVICES_FILE: './x.json', ANDROID_VERSION_CODE: '9' });
    expect([app.name, app.android.package, app.scheme]).toEqual(['Enhakkore Preview', 'com.enhakkore.app.preview', 'enhakkorepreview']);
    expect(app.android.intentFilters).toBeUndefined();
    expect(app.android.googleServicesFile).toBeUndefined();
    expect(app.android.versionCode).toBeUndefined();
    expect(app.plugins).not.toContain('./plugins/withPlayUploadSigning');
    expect(app.extra.apiUrl).toBe(real.extra.apiUrl);
    expect(app.android.permissions).toEqual(real.android.permissions);
    expect(app.version).toBe(real.version);
  });
  it('the real app is unchanged: light or dark as chosen, same package, and only "1" turns the test or preview app on', () => {
    for (const value of [undefined, '', '0']) {
      const env: Record<string, string> = value === undefined ? {} : { ENHAKKORE_TEST_APP: value, ENHAKKORE_PREVIEW_APP: value };
      const c = load(env);
      expect([c.name, c.android.package, c.scheme, c.userInterfaceStyle]).toEqual(['Enhakkore', 'com.enhakkore.app', 'enhakkore', 'automatic']);
      expect(c.android.intentFilters[0].autoVerify).toBe(true);
    }
  });
});
