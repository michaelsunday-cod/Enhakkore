import assert from 'node:assert/strict';
import fs from 'node:fs';
import { after, before, describe, test } from 'node:test';
import { env } from '../src/env';
import { prisma, startApi, type Api } from './helpers';

/** Private messages carry only files uploaded here, as group and trip chats do. */
let api: Api;
let site = '';
const stamp = Date.now().toString(36);

before(async () => {
  api = await startApi();
  site = api.base.replace(/\/api$/, '');
});
after(async () => api.close());

describe('attachments in private messages', () => {
  test('an address on another website is refused and nothing is stored; an uploaded file is sent', async () => {
    const a = await api.register('dmfile-a');
    const b = await api.register('dmfile-b');
    const chat = await prisma.conversation.create({
      data: { title: 'Direct', kind: 'DIRECT', directKey: [a.id, b.id].sort().join(':'), requestStatus: 'ACCEPTED', requestedById: a.id, members: { create: [{ userId: a.id }, { userId: b.id }] } },
    });
    const send = (attachments: string[], kind = 'IMAGE') => api.request('POST', `/messages/${chat.id}/messages`, { token: a.token, body: { kind, body: 'Look', attachments } });
    const own = `${site}/uploads/dm-${stamp}.jpg`;
    for (const url of ['https://tracker.example/who.jpg', 'https://tracker.example/uploads/who.jpg', 'javascript:alert(1)', 'data:image/png;base64,AAAA', `${site}/not-a-file`]) {
      for (const kind of ['IMAGE', 'DOCUMENT', 'TEXT']) assert.equal((await send([url], kind)).status, 400, `${kind} ${url}`);
    }
    assert.equal((await send([own, 'https://tracker.example/who.jpg'])).status, 400, 'one bad file stops the message');
    assert.equal(await prisma.message.count({ where: { conversationId: chat.id } }), 0);
    const ok = await send([own]);
    assert.equal(ok.status, 201, JSON.stringify(ok.body));
    assert.deepEqual(ok.body.attachments, [own]);
    assert.equal((await send([], 'TEXT')).status, 201, 'words alone still go');
  });

  test('the address of an upload folder answers "not found"', async () => {
    fs.mkdirSync(`${env.storage.localDir}/public/folder-${stamp}`, { recursive: true });
    for (const end of ['', '/']) assert.equal((await fetch(`${site}/uploads/folder-${stamp}${end}`)).status, 404);
  });
});
