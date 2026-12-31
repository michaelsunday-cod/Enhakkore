/**
 * Android paints a yellow box over a field it filled from the saved passwords. On our sign-in page that
 * looked like a fault, so the box is made see-through; filling in works as before.
 * `expo prebuild` writes android/ fresh on every build, so the line is added here.
 */
const { AndroidConfig, withAndroidStyles } = require('expo/config-plugins');

const plainAutofill = (styles) =>
  AndroidConfig.Styles.assignStylesValue(styles, {
    add: true,
    parent: AndroidConfig.Styles.getAppThemeGroup(),
    name: 'android:autofilledHighlight',
    value: '@android:color/transparent',
    // The attribute came with Android 8; older phones have no autofill and ignore it.
    targetApi: '26',
  });

module.exports = (config) =>
  withAndroidStyles(config, (c) => {
    c.modResults = plainAutofill(c.modResults);
    return c;
  });
module.exports.plainAutofill = plainAutofill;
