// Made-up people and things for signed-in.yaml, and the check of what the flow really changed.
// Works only on the throwaway database of start-api.sh. Run from apps/api:
//   node ../native/e2e/maestro/test-data.cjs add      before the app opens
//   node ../native/e2e/maestro/test-data.cjs check    after the flow; fails unless every change reached the server
//   node ../native/e2e/maestro/test-data.cjs votes    after ../ios/votes-safety.yaml, the same for votes and blocking
const { readFileSync } = require('node:fs');
const { createRequire } = require('node:module');
const { join } = require('node:path');

const url = process.env.DATABASE_URL || 'file:/tmp/app-check.db';
if (!url.startsWith('file:')) throw new Error('Only a throwaway SQLite file may be used');
const { PrismaClient } = createRequire(`${process.cwd()}/`)('@prisma/client');
const db = new PrismaClient({ datasourceUrl: url });

const HOUR = 3600_000;
const inHours = (h) => new Date(Date.now() + h * HOUR);
const person = (name, username) =>
  db.user.create({
    data: { name, username, email: `${username}@example.com`, passwordHash: 'no-sign-in', country: 'Tanzania', city: 'Arusha', dateOfBirth: new Date('1994-04-04'), emailVerifiedAt: new Date() },
  });

async function tester() {
  return db.user.findUniqueOrThrow({ where: { email: 'photo.check@example.com' } });
}

async function add() {
  const me = await tester();
  await db.user.update({ where: { id: me.id }, data: { emailVerifiedAt: new Date() } });
  const asha = await person('Asha Sample', 'asha_sample');
  const juma = await person('Juma Sample', 'juma_sample');
  const tanzania = await db.country.findFirst({ where: { name: 'Tanzania' } });
  const city = await db.city.findFirst({ where: { name: 'Arusha' } });
  // Fifteen years old all year round: the app must keep this profile private.
  const neema = await person('Neema Sample', 'neema_sample');
  await db.user.update({ where: { id: neema.id }, data: { dateOfBirth: new Date(Date.now() - 15.5 * 365.25 * 24 * HOUR), bio: 'Only for followers' } });
  const place = { countryId: tanzania?.id ?? null, cityId: city?.id ?? null };

  await db.connection.create({ data: { requesterId: asha.id, addresseeId: me.id, status: 'ACCEPTED', respondedAt: new Date() } });

  // One community the tester is in, and one still waiting for an answer.
  for (const [slug, name, status] of [['sample-runners', 'Sample Runners', 'ACTIVE'], ['sample-readers', 'Sample Readers', 'PENDING']]) {
    await db.community.create({
      data: {
        slug, name, summary: 'Made up for the app check.', status: 'PUBLISHED', accessType: 'APPROVAL', publishedAt: new Date(), createdById: asha.id, chatEnabled: true, ...place,
        members: { create: [{ userId: asha.id, role: 'OWNER' }, { userId: me.id, status }] },
      },
    });
  }

  await db.activity.create({
    data: {
      slug: 'sample-sunset-walk', title: 'Sample Sunset Walk', description: 'Made up for the app check.', status: 'PUBLISHED', joinMode: 'APPROVAL', publishedAt: new Date(),
      startsAt: inHours(72), endsAt: inHours(74), meetingPoint: 'Clock Tower', capacity: 10, organiserName: 'Asha Sample', organiserUserId: asha.id, ...place,
      participants: { create: { userId: me.id, status: 'REQUESTED' } },
    },
  });

  // The chat of the people on one trip.
  const departure = await db.tripDate.findFirstOrThrow({ orderBy: { startDate: 'asc' } });
  const trip = await db.conversation.upsert({
    where: { tripDateId: departure.id },
    create: { tripDateId: departure.id, title: 'Sample trip chat', kind: 'TRIP' },
    update: { title: 'Sample trip chat', archivedAt: null },
  });
  for (const userId of [me.id, asha.id]) await db.conversationMember.create({ data: { conversationId: trip.id, userId } });
  await db.message.create({ data: { conversationId: trip.id, userId: asha.id, body: 'Bus leaves at six' } });

  const invite = await db.gameInvite.create({
    data: { kind: 'FRIENDS', requesterId: juma.id, game: 'EA FC 26', platform: 'PlayStation', slotsNeeded: 2, slotsRemaining: 2, message: 'Two more needed.', expiresAt: inHours(6), recipients: { create: { userId: me.id } } },
  });
  const chat = await db.conversation.create({
    data: { kind: 'GAMING', subjectType: 'GAME_INVITE', subjectId: invite.id, title: 'EA FC 26 sample chat', expiresAt: inHours(18), members: { create: { userId: juma.id, role: 'ORGANIZER' } } },
  });
  await db.gameInvite.update({ where: { id: invite.id }, data: { conversationId: chat.id } });
  await db.notification.create({
    data: { userId: me.id, type: 'GAMING_INVITE', category: 'REQUESTS', title: 'Juma invited you to play', body: 'EA FC 26 on PlayStation', link: `/gaming/invites/${invite.id}` },
  });
  // A real photo at the top of the vote, to see that the phone's clock stays readable over it.
  const server = new URL(process.env.EXPO_PUBLIC_API_URL || 'http://localhost:4000').origin; // as the phone reaches it
  const photo = readFileSync(join(__dirname, 'sample-photo.jpg'));
  await db.storedFile.create({ data: { key: 'public/sample/sample-photo.jpg', contentType: 'image/jpeg', size: photo.length, data: photo } });
  await db.votingCampaign.create({
    data: {
      slug: 'sample-player', coverImage: `${server}/uploads/sample/sample-photo.jpg`, title: 'Sample player of the year', description: 'Made up for the app check.', rules: 'One vote each. You can change it until voting closes.',
      organiserName: 'Asha Sample', createdById: asha.id, origin: 'MEMBER', kind: 'AWARD', category: 'Vote', status: 'PUBLISHED', voteRule: 'ONE_PER_CATEGORY', votesChangeable: true,
      resultsVisibility: 'HIDDEN_UNTIL_CLOSE', opensAt: inHours(-1), closesAt: inHours(72),
      candidates: { create: [{ number: '1', name: 'Hamisi Sample', category: 'Best player', sortOrder: 1 }, { number: '2', name: 'Grace Sample', category: 'Best player', sortOrder: 2 }] },
    },
  });
  console.log('Made-up people and things added');
}

async function check() {
  const me = await tester();
  const invite = await db.gameInvite.findFirstOrThrow({ where: { game: 'EA FC 26' } });
  const left = async (slug) => {
    const row = await db.communityMember.findFirst({ where: { userId: me.id, community: { slug } } });
    return !row || !['ACTIVE', 'PENDING'].includes(row.status);
  };
  const asked = await db.activityParticipant.findFirst({ where: { userId: me.id, activity: { slug: 'sample-sunset-walk' } } });
  // The photo sent in the trip chat: one message, and its file opens from the server.
  const photos = await db.message.findMany({ where: { userId: me.id, kind: 'IMAGE' } });
  const file = photos.length === 1 ? JSON.parse(photos[0].attachments)[0] : null;
  const opened = file ? await fetch(`http://localhost:4000${new URL(file).pathname}`).catch(() => null) : null;
  const results = {
    'message stored in the trip chat': (await db.message.count({ where: { userId: me.id, body: 'I will be there', conversation: { tripDateId: { not: null } } } })) === 1,
    'photo sent once, with its words': photos.length === 1 && photos[0].body === 'The view from the top',
    'the photo opens from the server': !!opened?.ok && (opened.headers.get('content-type') ?? '').startsWith('image/'),
    'friend removed': (await db.connection.count({ where: { addresseeId: me.id, status: 'ACCEPTED' } })) === 0,
    'activity request taken back': !asked || !['REQUESTED', 'APPROVED', 'CONFIRMED', 'WAITLISTED'].includes(asked.status),
    'community request taken back': await left('sample-readers'),
    'the other community kept': !(await left('sample-runners')),
    'gaming invitation accepted': (await db.gameInviteResponse.count({ where: { inviteId: invite.id, userId: me.id, status: 'ACCEPTED' } })) === 1,
  };
  report(results);
}

function report(results) {
  for (const [what, ok] of Object.entries(results)) console.log(`${ok ? 'yes' : 'NO '}  ${what}`);
  if (Object.values(results).includes(false)) process.exitCode = 1;
}

/** After ../ios/votes-safety.yaml. */
async function votes() {
  const me = await tester();
  const cast = await db.vote.findMany({ where: { userId: me.id, campaign: { slug: 'sample-player' } }, include: { candidate: true } });
  const made = await db.votingCampaign.findMany({ where: { createdById: me.id }, include: { candidates: true } });
  const neema = await db.user.findUniqueOrThrow({ where: { username: 'neema_sample' } });
  report({
    'one vote counted, for the second choice': cast.length === 1 && cast[0].status === 'COUNTED' && cast[0].candidate.name === 'Grace Sample',
    'the new question is open, once, with both answers': made.length === 1 && made[0].status === 'PUBLISHED' && made[0].candidates.map((c) => c.name).sort().join() === 'Lake,Mountain',
    'its maker chose live results': made[0]?.resultsVisibility === 'LIVE',
    'the young person was blocked, then unblocked': (await db.block.count({ where: { blockerId: me.id, blockedId: neema.id } })) === 0,
    'no private message reached the young person': (await db.conversation.count({ where: { kind: 'DIRECT', AND: [{ members: { some: { userId: me.id } } }, { members: { some: { userId: neema.id } } }] } })) === 0,
  });
}

({ add, check, votes })[process.argv[2]]().catch((e) => { console.error(e); process.exitCode = 1; }).finally(() => db.$disconnect());
