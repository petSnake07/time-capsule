import assert from 'node:assert/strict';
import test from 'node:test';
import { dayStart, groupDayHours, hourStart } from '../src/utils/vlog-timeline.ts';

process.env.TZ = 'America/Los_Angeles';
const time = value => new Date(value).getTime();
const now = time('2026-10-19T15:30:00-07:00');
const clip = (userId, at, id = `${userId}-${at}`) => ({ id, userId, capturedAt: at, uri: 'https://demo/video', author: userId, caption: '' });

test('group hours are the union of recorded member hours, skip gaps, and include the current blank', () => {
  const posts = [clip('a', '2026-10-19T13:10:00-07:00'), clip('b', '2026-10-19T11:20:00-07:00')];
  const hours = groupDayHours(posts, ['a', 'b'], dayStart(now), now);
  assert.deepEqual(hours.map(hour => new Date(hour.hour).getHours()), [11, 13, 15]);
  assert.deepEqual(Object.keys(hours[0].posts), ['b']);
  assert.deepEqual(Object.keys(hours[1].posts), ['a']);
  assert.deepEqual(hours[2].posts, {});
  assert.ok(hours.every(hour => !hour.complete));
});

test('a dot is yellow only when every current member posted for that hour', () => {
  const a = clip('a', '2026-10-19T15:10:00-07:00');
  const b = clip('b', '2026-10-19T15:20:00-07:00');
  assert.equal(groupDayHours([a], ['a', 'b'], now, now)[0].complete, false);
  const complete = groupDayHours([a, b], ['a', 'b'], now, now);
  assert.equal(complete.length, 1);
  assert.equal(complete[0].complete, true);
  assert.equal(groupDayHours([a], ['a'], now, now)[0].complete, true);
  assert.equal(groupDayHours([], [], now, now)[0].complete, false);
});

test('empty days have one blank slot and former/nonmembers and future clips do not count', () => {
  const posts = [clip('former', '2026-10-19T13:00:00-07:00'), clip('a', '2026-10-19T16:00:00-07:00')];
  const hours = groupDayHours(posts, ['a', 'b'], now, now);
  assert.equal(hours.length, 1);
  assert.equal(hours[0].hour, hourStart(now));
  assert.deepEqual(hours[0].posts, {});
  const yesterday = time('2026-10-18T00:00:00-07:00');
  assert.deepEqual(groupDayHours(posts, ['a', 'b'], yesterday, now), [{ hour: yesterday, posts: {}, complete: false }]);
});

test('members share the same hour slot and repeated daylight-saving hours stay distinct', () => {
  const current = time('2026-11-01T03:00:00-08:00');
  const posts = [clip('a', '2026-11-01T01:10:00-07:00'), clip('b', '2026-11-01T01:20:00-07:00'), clip('a', '2026-11-01T01:15:00-08:00')];
  const hours = groupDayHours(posts, ['a', 'b'], current, current);
  assert.equal(hours.length, 3);
  assert.equal(hours[0].complete, true);
  assert.equal(hours[1].complete, false);
  assert.equal(hours[1].hour - hours[0].hour, 3_600_000);
});

test('legacy duplicates choose the latest member clip without changing the source array', () => {
  const posts = [clip('a', '2026-10-19T13:01:00-07:00', 'older'), clip('a', '2026-10-19T13:10:00-07:00', 'latest')];
  const hours = groupDayHours(posts, ['a'], now, now);
  assert.equal(hours[0].posts.a.id, 'latest');
  assert.deepEqual(posts.map(post => post.id), ['older', 'latest']);
});
