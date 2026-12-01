import assert from 'node:assert/strict';
import test from 'node:test';
import { dayHours, dayLabel, dayStart, hourStart, moveDay, moveHour, vlogGesture } from '../src/utils/vlog-timeline.ts';

// The mobile app uses the device's local calendar. Exercise it in Pacific time,
// including the 23-hour and 25-hour days encountered by this project's user.
process.env.TZ = 'America/Los_Angeles';
const time = value => new Date(value).getTime();
const clip = (id, capturedAt) => ({ id, capturedAt, uri: `${id}.mp4`, groupId: 'weekend', author: 'You', caption: '' });

test('one latest clip per hour, ordered chronologically, skipping empty hours', () => {
  const now = time('2026-10-19T15:45:00-07:00');
  const posts = [clip('old-3pm', '2026-10-19T15:05:00-07:00'), clip('1pm', '2026-10-19T13:10:00-07:00'), clip('new-3pm', '2026-10-19T15:40:00-07:00')];
  const slots = dayHours(posts, now, now);
  assert.deepEqual(slots.map(slot => slot.post?.id), ['1pm', 'new-3pm']);
  assert.equal(slots[moveHour(1, -1, slots.length)].post.id, '1pm');
  assert.equal(moveHour(0, -1, slots.length), 0);
  assert.equal(moveHour(1, 1, slots.length), 1);
});

test('a missing current hour has one blank placeholder after earlier recordings', () => {
  const now = time('2026-10-19T16:30:00-07:00');
  const slots = dayHours([clip('1pm', '2026-10-19T13:00:00-07:00'), clip('3pm', '2026-10-19T15:00:00-07:00')], now, now);
  assert.deepEqual(slots.map(slot => slot.post?.id ?? null), ['1pm', '3pm', null]);
  assert.equal(slots[2].hour, hourStart(now));
});

test('each completely empty day has exactly one blank page', () => {
  const now = time('2026-10-19T16:30:00-07:00');
  const yesterday = moveDay(dayStart(now), -1, now);
  assert.deepEqual(dayHours([], yesterday, now), [{ hour: yesterday, post: null }]);
  assert.deepEqual(dayHours([], now, now), [{ hour: hourStart(now), post: null }]);
  assert.equal(moveHour(0, -1, 1), 0);
  assert.equal(moveHour(0, 1, 1), 0);
});

test('future recordings and malformed timestamps never appear', () => {
  const now = time('2026-10-19T15:30:00-07:00');
  const posts = [clip('same-hour-future', '2026-10-19T15:59:00-07:00'), clip('tomorrow', '2026-10-20T13:00:00-07:00'), clip('invalid', 'invalid')];
  assert.deepEqual(dayHours(posts, now, now), [{ hour: hourStart(now), post: null }]);
  assert.equal(moveDay(dayStart(now), 1, now), dayStart(now));
  assert.equal(moveDay(moveDay(dayStart(now), -1, now), 1, now), dayStart(now));
});

test('recordings use local dates across midnight, and a past day opens at its latest clip', () => {
  const now = time('2026-10-20T00:15:00-07:00');
  const yesterday = moveDay(dayStart(now), -1, now);
  const posts = [clip('last-night', '2026-10-20T06:59:00Z'), clip('today', '2026-10-20T07:05:00Z')];
  assert.deepEqual(dayHours(posts, yesterday, now).map(slot => slot.post?.id), ['last-night']);
  assert.deepEqual(dayHours(posts, now, now).map(slot => slot.post?.id), ['today']);
});

test('day navigation crosses daylight saving using calendar days, not 24-hour offsets', () => {
  const spring = time('2026-03-09T00:00:00-07:00');
  const beforeSpring = moveDay(spring, -1, spring);
  assert.equal(new Date(beforeSpring).getDate(), 8);
  assert.equal((spring - beforeSpring) / 3_600_000, 23);
  const fall = time('2026-11-02T00:00:00-08:00');
  const beforeFall = moveDay(fall, -1, fall);
  assert.equal(new Date(beforeFall).getDate(), 1);
  assert.equal((fall - beforeFall) / 3_600_000, 25);
});

test('the two repeated 1am hours remain distinct when daylight saving ends', () => {
  const now = time('2026-11-01T02:30:00-08:00');
  const posts = [clip('first-1am', '2026-11-01T01:15:00-07:00'), clip('second-1am', '2026-11-01T01:15:00-08:00')];
  const slots = dayHours(posts, now, now);
  assert.deepEqual(slots.map(slot => slot.post?.id ?? null), ['first-1am', 'second-1am', null]);
  assert.equal(slots[1].hour - slots[0].hour, 3_600_000);
});

test('day popups label today, yesterday, and older dates across year boundaries', () => {
  const now = time('2027-01-01T12:00:00-08:00');
  assert.equal(dayLabel(now, now), 'today');
  assert.equal(dayLabel(time('2026-12-31T12:00:00-08:00'), now), 'yesterday');
  assert.equal(dayLabel(time('2026-12-30T12:00:00-08:00'), now), 'Dec 30, 2026');
});

test('taps change hours, horizontal swipes change days, and dragging never counts as a tap', () => {
  assert.deepEqual(vlogGesture(0, 0, 20, 390), { kind: 'hour', direction: -1 });
  assert.deepEqual(vlogGesture(3, 2, 350, 390), { kind: 'hour', direction: 1 });
  assert.deepEqual(vlogGesture(100, 8, 200, 390), { kind: 'day', direction: -1 });
  assert.deepEqual(vlogGesture(-100, 8, 200, 390), { kind: 'day', direction: 1 });
  assert.equal(vlogGesture(20, 0, 200, 390), null);
  assert.equal(vlogGesture(8, 90, 200, 390), null);
});
