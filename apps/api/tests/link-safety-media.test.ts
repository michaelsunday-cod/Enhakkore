import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import webpush from 'web-push';
import { env } from '../src/env';
import { SsrfBlockedError, safeFetch } from '../src/lib/urlGuard';
import { assertPushEndpoint, pushAgent } from '../src/services/push';
import { readPublicUpload } from '../src/services/storage/publicFile';
import { startApi, type Api } from './helpers';

/**
 * Browser push notifications reach out to addresses a member supplied, so they
 * go through the shared link safety check (lib/urlGuard).
 * A plain TCP listener on this machine stands in for an internal service: if
 * any test connects to it, the server could have been pointed inward.
 */
let internal: net.Server;
let internalPort = 0;
let hits = 0;

before(async () => {
  internal = net.createServer((socket) => {
    hits += 1;
    socket.destroy();
  });
  await new Promise<void>((resolve) => internal.listen(0, '127.0.0.1', resolve));
  internalPort = (internal.address() as net.AddressInfo).port;
});

after(async () => {
  await new Promise<void>((resolve) => internal.close(() => resolve()));
});

describe('addresses and files the server reads itself', () => {
  test('a name that resolves to loopback is refused at connect time', async () => {
    hits = 0;
    await assert.rejects(safeFetch('http://localhost/a.png', { timeoutMs: 3000 }), (e: unknown) => e instanceof SsrfBlockedError);
    assert.equal(hits, 0);
  });

  test('path tricks stay inside public storage', async () => {
    const rel = `link-safety-test/${crypto.randomUUID()}.png`;
    const onDisk = path.join(env.storage.localDir, 'public', rel);
    fs.mkdirSync(path.dirname(onDisk), { recursive: true });
    fs.writeFileSync(onDisk, 'picture');
    try {
      assert.equal((await readPublicUpload(rel))?.bytes.toString(), 'picture');
      for (const trick of [`../private/${rel}`, `../public/${rel}`, 'link-safety-test/missing.png']) assert.equal(await readPublicUpload(trick).catch(() => null), null, trick);
    } finally {
      fs.rmSync(path.dirname(onDisk), { recursive: true, force: true });
    }
  });
});

describe('browser push only goes to public push services', () => {
  test('endpoint shape: https, normal port, no literal private address', () => {
    assert.doesNotThrow(() => assertPushEndpoint('https://fcm.googleapis.com/fcm/send/abc'));
    assert.doesNotThrow(() => assertPushEndpoint('https://updates.push.services.mozilla.com/wpush/v2/abc'));
    assert.throws(() => assertPushEndpoint('http://fcm.googleapis.com/fcm/send/abc'), /https/);
    assert.throws(() => assertPushEndpoint('https://push.example.org:8443/abc'), /port/);
    assert.throws(() => assertPushEndpoint('https://127.0.0.1/abc'));
    assert.throws(() => assertPushEndpoint('https://169.254.169.254/latest'));
    assert.throws(() => assertPushEndpoint('https://[fd00::1]/abc'));
  });

  test('a send to a name that resolves to an internal address is refused before connecting', async () => {
    hits = 0;
    const ecdh = crypto.createECDH('prime256v1');
    ecdh.generateKeys();
    const sub = { endpoint: `https://localhost:${internalPort}/push`, keys: { p256dh: ecdh.getPublicKey().toString('base64url'), auth: crypto.randomBytes(16).toString('base64url') } };
    const vapid = webpush.generateVAPIDKeys();
    await assert.rejects(
      webpush.sendNotification(sub, JSON.stringify({ title: 't' }), { TTL: 60, timeout: 3000, agent: pushAgent, vapidDetails: { subject: 'mailto:test@example.org', ...vapid } }),
      (e: unknown) => e instanceof SsrfBlockedError,
    );
    assert.equal(hits, 0, 'the internal service was never contacted');
  });

  describe('subscribe route', () => {
    let api: Api;
    let token = '';
    before(async () => {
      api = await startApi();
      token = (await api.register('pushsafe')).token;
    });
    after(async () => {
      await api.close();
    });
    const keys = { p256dh: 'BExampleKeyExampleKeyExampleKey', auth: 'authkey123' };

    test('refuses endpoints that are not public https push services', async () => {
      for (const endpoint of ['http://push.example.org/a', 'https://push.example.org:8443/a', 'https://127.0.0.1/a', 'https://[::1]/a', 'https://169.254.169.254/a']) {
        const res = await api.request('POST', '/me/push/subscribe', { token, body: { endpoint, keys } });
        assert.equal(res.status, 422, `${endpoint} → ${res.status}`);
      }
      const ok = await api.request('POST', '/me/push/subscribe', { token, body: { endpoint: `https://fcm.googleapis.com/fcm/send/${crypto.randomUUID()}`, keys } });
      assert.equal(ok.status, 201);
    });
  });
});
