import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

/** The owner decided not to pay for an automatic check of photos. Posting one must never call a paid service, whatever keys are set. */
test('posting a photo in a recap or a chat uses no paid photo check', () => {
  const src = path.join(__dirname, '../src');
  for (const file of ['services/safety.ts', 'services/contentScreening.ts', 'routes/recaps.ts', 'routes/groupChats.ts', 'routes/conversations.ts', 'routes/messages.ts', 'routes/uploads.ts', 'routes/me.ts']) {
    assert.doesNotMatch(fs.readFileSync(path.join(src, file), 'utf8'), /anthropic|sexualImages/i, file);
  }
});
