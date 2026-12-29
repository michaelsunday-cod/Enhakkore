import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { ACTIVITY_REVIEW_SUMMARY, LARGE_ACTIVITY, TRIP_STAGE_LABELS, chatProblem, communityPath, floatingReserve, inviteTokenFrom, placeFloating, tripStageLabel, type FloatingArea } from '../src';

describe('invitation links to private communities', () => {
  const token = 'Ab_-0123456789xyzQRSTUVW';

  test('the token is read from the address, wherever it stands in it', () => {
    assert.equal(inviteTokenFrom(`?invite=${token}`), token);
    assert.equal(inviteTokenFrom(`?utm=x&invite=${token}&y=1`), token);
  });

  test('nothing, an empty value or something that cannot be a token is no invitation', () => {
    for (const search of ['', '?', '?invite=', '?invite=short', `?invite=${token}<script>`, `?invite=${'a'.repeat(101)}`, '?invite=../../admin', `?other=${token}`]) assert.equal(inviteTokenFrom(search), null, search);
  });

  test('it survives the trip through sign-in as one next= value', () => {
    const next = communityPath('my-club', token);
    assert.equal(next, `/experiences/communities/my-club?invite=${token}`);
    const back = new URLSearchParams(`next=${encodeURIComponent(next)}`).get('next')!;
    assert.equal(inviteTokenFrom(new URL(back, 'https://x.test').search), token);
    assert.equal(communityPath('my-club'), '/experiences/communities/my-club');
  });
});

describe('what a trip page says about registration', () => {
  test('open only while a departure takes applications', () => {
    assert.equal(tripStageLabel('REGISTRATION_OPEN', [{ bookable: false }, { bookable: true }]), 'Registration open');
    assert.equal(tripStageLabel('REGISTRATION_OPEN', [{ bookable: false }]), 'Registration closed');
    assert.equal(tripStageLabel('MINIMUM_REACHED', [{ bookable: false }]), 'Registration closed');
  });
  test('no dates yet, other stages and an unknown code are left as they are', () => {
    assert.equal(tripStageLabel('REGISTRATION_OPEN', []), 'Registration open');
    for (const stage of ['COMPLETED', 'CANCELLED', 'CONFIRMED']) assert.equal(tripStageLabel(stage, [{ bookable: false }]), TRIP_STAGE_LABELS[stage] ?? stage);
    assert.equal(tripStageLabel('SOMETHING_NEW', []), 'SOMETHING_NEW');
    assert.equal(tripStageLabel(null, []), null);
  });
});

describe('a chat that does not open', () => {
  test('refused, missing and malformed links end in an explanation, not a retry', () => {
    for (const status of [400, 403, 404, 410]) {
      const p = chatProblem(status);
      assert.equal(p.title, 'This chat is not available');
      assert.equal(p.retry, false);
    }
    // The server's fixed 403 sentence is shown; a 404 never repeats anything about the chat.
    assert.equal(chatProblem(403, 'Only confirmed participants can open this group chat.').body, 'Only confirmed participants can open this group chat.');
    assert.equal(chatProblem(404, 'Secret chat').body.includes('Secret'), false);
  });
  test('a connection or server problem can be tried again', () => {
    for (const status of [null, 408, 429, 500, 503]) assert.equal(chatProblem(status).retry, true, String(status));
  });
  test('an ended session asks for signing in', () => assert.match(chatProblem(401).title, /Sign in/));
});

describe('the floating button keeps clear of pinned action bars', () => {
  // Small and tall Android phones, a landscape one and a computer. The bar sits on the 60px navigation and is 72px high.
  const screens = [[320, 480], [320, 568], [360, 640], [360, 740], [412, 915], [740, 360], [1280, 800]] as const;
  const area = (width: number, height: number, barTops: number[]): FloatingArea => ({ width, height, size: 60, margin: 12, top: width < 768 ? 72 : 88, bottom: width < 768 ? 84 : 96, barTops });

  test('never overlaps the bar, never leaves the screen, wherever it was left', () => {
    for (const [w, h] of screens) {
      const barTop = h - 60 - 72;
      for (const pos of [{ x: w - 72, y: h - 152 }, { x: 0, y: h }, { x: 9999, y: 9999 }, { x: -50, y: -50 }, { x: w / 2, y: h / 2 }]) {
        const p = placeFloating(pos, area(w, h, [barTop]));
        assert.ok(p.y + 60 <= barTop, `${w}x${h}: ${p.y + 60} is above ${barTop}`);
        assert.ok(p.x >= 0 && p.x + 60 <= w && p.y >= 0, `${w}x${h}: on screen`);
      }
    }
  });
  test('without a bar nothing moves, and a place already clear of the bar is kept', () => {
    assert.deepEqual(placeFloating({ x: 100, y: 200 }, area(360, 640, [])), { x: 100, y: 200 });
    assert.deepEqual(placeFloating({ x: 100, y: 200 }, area(360, 640, [508])), { x: 100, y: 200 });
    assert.equal(floatingReserve(area(360, 640, [])), 84);
  });
  test('something pinned at the top is not a bottom bar', () => assert.equal(floatingReserve(area(360, 640, [10, 700])), 84));
});

test('the review summary states the limit the server uses', () => {
  assert.ok(ACTIVITY_REVIEW_SUMMARY.includes(`up to ${LARGE_ACTIVITY} people`));
});
