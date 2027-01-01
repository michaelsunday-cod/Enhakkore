/**
 * Expo's picture library makes a photo smaller at iOS's "background" priority, which a busy iPhone may
 * put off for a minute or more: Send kept spinning. Someone is waiting for that photo, so it runs as work they
 * asked for. The library comes ready-built; `buildFromSource` in package.json builds this one from the
 * source changed here, and a library update that no longer fits stops the build instead of passing quietly.
 */
const fs = require('fs');
const path = require('path');
const { withDangerousMod } = require('expo/config-plugins');

const SLOW = 'Task(priority: .background)';
const PROMPT = 'Task(priority: .userInitiated)';

const promptPhotos = (swift) => {
  if (!swift.includes(SLOW) && !swift.includes(PROMPT)) throw new Error('expo-image-manipulator has changed: look at plugins/withPromptPhotos.js again.');
  return swift.replaceAll(SLOW, PROMPT);
};

module.exports = (config) =>
  withDangerousMod(config, [
    'ios',
    (c) => {
      const library = path.dirname(require.resolve('expo-image-manipulator/package.json', { paths: [c.modRequest.projectRoot] }));
      const file = path.join(library, 'ios/ImageManipulatorContext.swift');
      fs.writeFileSync(file, promptPhotos(fs.readFileSync(file, 'utf8')));
      return c;
    },
  ]);
module.exports.promptPhotos = promptPhotos;
