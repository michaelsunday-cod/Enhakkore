/* A photo being sent must not wait for the iPhone to be idle. */
import fs from 'fs';
import path from 'path';
import config from '../app.config';
import app from '../package.json';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { promptPhotos } = require('../plugins/withPromptPhotos');
const library = fs.readFileSync(path.join(__dirname, '../node_modules/expo-image-manipulator/ios/ImageManipulatorContext.swift'), 'utf8');

test('no step of making a photo smaller is left at background priority', () => {
  const ready = promptPhotos(library);
  expect(ready).not.toContain('.background');
  expect(ready.match(/Task\(priority: \.userInitiated\)/g)).toHaveLength(3);
  expect(promptPhotos(ready)).toBe(ready);
});

test('a library that no longer fits stops the build', () => {
  expect(() => promptPhotos('Task { }')).toThrow('has changed');
});

test('is part of the iPhone app that is built, from source', () => {
  expect(config.plugins).toContain('./plugins/withPromptPhotos');
  expect(app.expo.autolinking.ios.buildFromSource).toEqual(['expo-image-manipulator']);
});
