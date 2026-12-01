import assert from 'node:assert/strict';
import test from 'node:test';
import { addCalendarDays, calendarBarTime, calendarDay, calendarEventRange, calendarMonth, calendarWeeks, createCalendarStore, sampleCalendarEvents, upcomingCalendarEvents, validateCalendarEvent } from '../src/utils/calendar.ts';

process.env.TZ = 'America/Los_Angeles';
const time = value => new Date(value).getTime();
const event = (id, startAt, endAt, extra = {}) => ({ id, title: id, startAt, endAt, color: '#DCE5FF', ...extra });
const month = time('2026-10-01T00:00:00-07:00');

test('month grids begin on Monday, cover every date, and handle leap years', () => {
  for (const value of ['2026-10-01T00:00:00-07:00', '2028-02-01T00:00:00-08:00', '2026-03-01T00:00:00-08:00']) {
    const first = time(value);
    const weeks = calendarWeeks(first, []);
    assert.ok(weeks.length >= 4 && weeks.length <= 6);
    assert.ok(weeks.every(week => week.days.length === 7 && new Date(week.days[0]).getDay() === 1 && new Date(week.days[6]).getDay() === 0));
    const dates = weeks.flatMap(week => week.days).filter(day => calendarMonth(day) === first);
    const date = new Date(first);
    assert.equal(dates.length, new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate());
    assert.equal(new Set(dates).size, dates.length);
  }
});

test('a Monday–Wednesday event is one continuous, inclusive three-day bar', () => {
  const clip = event('Trip', '2026-10-19T09:00:00-07:00', '2026-10-21T17:30:00-07:00');
  const segments = calendarWeeks(month, [clip]).flatMap(week => week.segments);
  assert.equal(segments.length, 1);
  assert.deepEqual([segments[0].startColumn, segments[0].endColumn, segments[0].lane], [0, 2, 0]);
  assert.equal(segments[0].continuesBefore, false);
  assert.equal(segments[0].continuesAfter, false);
  assert.equal(calendarBarTime(clip), '9:00am–5:30pm');
});

test('single-day grid entries show one time while event details retain both times', () => {
  const clip = event('Dinner', '2026-10-19T19:04:00-07:00', '2026-10-19T21:35:00-07:00');
  assert.equal(calendarBarTime(clip), '7:04pm');
  assert.match(calendarEventRange(clip), /7:04pm–9:35pm/);
  const [segment] = calendarWeeks(month, [clip]).flatMap(week => week.segments);
  assert.equal(segment.startColumn, segment.endColumn);
});

test('bars continue across Sunday/Monday and month/year boundaries', () => {
  const clip = event('New Year trip', '2026-12-31T10:00:00-08:00', '2027-01-05T18:00:00-08:00');
  const segments = calendarWeeks(time('2027-01-01T00:00:00-08:00'), [clip]).flatMap(week => week.segments);
  assert.equal(segments.length, 2);
  assert.deepEqual(segments.map(part => [part.startColumn, part.endColumn, part.continuesBefore, part.continuesAfter]), [[3, 6, false, true], [0, 1, true, false]]);
  assert.equal(calendarMonth(time('2026-12-19T00:00:00-08:00'), 1), time('2027-01-01T00:00:00-08:00'));
});

test('overlapping events occupy different lanes and disjoint spans can share a lane', () => {
  const events = [
    event('trip', '2026-10-19T09:00:00-07:00', '2026-10-21T18:00:00-07:00'),
    event('meeting', '2026-10-20T12:00:00-07:00', '2026-10-20T13:00:00-07:00'),
    event('dinner', '2026-10-22T18:00:00-07:00', '2026-10-22T19:00:00-07:00'),
  ];
  const week = calendarWeeks(month, events).find(week => week.segments.length === 3);
  const [trip, meeting, dinner] = week.segments;
  assert.notEqual(trip.lane, meeting.lane);
  assert.equal(trip.lane, dinner.lane);
  assert.equal(week.lanes, 2);
});

test('multiweek spans cover local calendar dates through 23/25-hour daylight-saving days', () => {
  for (const [first, last] of [
    ['2026-03-07T09:00:00-08:00', '2026-03-09T17:00:00-07:00'],
    ['2026-10-31T09:00:00-07:00', '2026-11-02T17:00:00-08:00'],
  ]) {
    const clip = event('DST', first, last);
    const weeks = calendarWeeks(calendarMonth(time(last)), [clip]);
    const covered = weeks.flatMap(week => week.segments.flatMap(part => week.days.slice(part.startColumn, part.endColumn + 1)));
    assert.deepEqual(covered, [calendarDay(time(first)), addCalendarDays(time(first), 1), calendarDay(time(last))]);
  }
});

test('upcoming events include ongoing events, exclude finished events, and sort by start', () => {
  const now = time('2026-10-19T12:00:00-07:00');
  const ongoing = event('ongoing', '2026-10-18T10:00:00-07:00', '2026-10-20T10:00:00-07:00');
  const future = event('future', '2026-10-21T10:00:00-07:00', '2026-10-21T11:00:00-07:00');
  const finished = event('finished', '2026-10-19T11:00:00-07:00', '2026-10-19T12:00:00-07:00');
  assert.deepEqual(upcomingCalendarEvents([future, finished, ongoing], now).map(event => event.id), ['ongoing', 'future']);
});

test('Home upcoming events include ongoing events and starts through exactly 24 hours away', () => {
  const now = time('2026-10-19T12:00:00-07:00');
  const until = now + 24 * 60 * 60 * 1000;
  const events = [
    event('later', '2026-10-20T12:00:00.001-07:00', '2026-10-20T13:00:00-07:00'),
    event('boundary', '2026-10-20T12:00:00-07:00', '2026-10-20T13:00:00-07:00'),
    event('tonight', '2026-10-19T19:00:00-07:00', '2026-10-19T21:00:00-07:00'),
    event('finished', '2026-10-19T10:00:00-07:00', '2026-10-19T12:00:00-07:00'),
    event('ongoing', '2026-10-18T10:00:00-07:00', '2026-10-21T10:00:00-07:00'),
    event('now', '2026-10-19T12:00:00-07:00', '2026-10-19T13:00:00-07:00'),
  ];
  const originalOrder = events.map(event => event.id);
  assert.deepEqual(upcomingCalendarEvents(events, now, until).map(event => event.id), ['ongoing', 'now', 'tonight', 'boundary']);
  assert.deepEqual(events.map(event => event.id), originalOrder);
  assert.equal(upcomingCalendarEvents(events, now).at(-1).id, 'later');
  assert.deepEqual(upcomingCalendarEvents([], now, until), []);
});

test('Home uses 24 elapsed hours across daylight-saving changes', () => {
  for (const value of ['2026-03-07T12:00:00-08:00', '2026-10-31T12:00:00-07:00']) {
    const now = time(value);
    const until = now + 24 * 60 * 60 * 1000;
    const atBoundary = event('boundary', new Date(until).toISOString(), new Date(until + 3_600_000).toISOString());
    const afterBoundary = event('later', new Date(until + 1).toISOString(), new Date(until + 3_600_000).toISOString());
    assert.deepEqual(upcomingCalendarEvents([afterBoundary, atBoundary], now, until), [atBoundary]);
  }
});

test('advancing the Home window drops finished events and includes newly upcoming events', () => {
  const now = time('2026-10-19T12:00:00-07:00');
  const events = [
    event('near', '2026-10-19T12:30:00-07:00', '2026-10-19T13:00:00-07:00'),
    event('later', '2026-10-20T12:30:00-07:00', '2026-10-20T13:00:00-07:00'),
  ];
  const day = 24 * 60 * 60 * 1000;
  assert.deepEqual(upcomingCalendarEvents(events, now, now + day).map(event => event.id), ['near']);
  const nextHour = now + 3_600_000;
  assert.deepEqual(upcomingCalendarEvents(events, nextHour, nextHour + day).map(event => event.id), ['later']);
});

test('event validation rejects empty titles, invalid dates, reversed/equal times and invalid colors', () => {
  const valid = event('test', '2026-10-19T12:00:00-07:00', '2026-10-19T13:00:00-07:00');
  assert.doesNotThrow(() => validateCalendarEvent(valid));
  for (const changes of [{ title: '  ' }, { startAt: 'invalid' }, { endAt: valid.startAt }, { endAt: '2026-10-18T12:00:00-07:00' }, { color: 'bad' }]) {
    assert.throws(() => validateCalendarEvent({ ...valid, ...changes }));
  }
});

test('saved events survive reload with exact timestamps/color and only seed the sample once', async () => {
  let raw = null;
  let seeds = 0;
  const read = async () => raw;
  const write = async next => { raw = next; };
  const initial = () => { seeds++; return sampleCalendarEvents(time('2026-10-19T12:00:00-07:00')); };
  const store = createCalendarStore(read, write, initial);
  await store.load();
  const added = event('custom', '2026-10-23T11:07:00-07:00', '2026-10-25T16:43:00-07:00', { title: '  Weekend  ', color: '#D5EDE1' });
  await store.add(added);
  const reloaded = await createCalendarStore(read, write, initial).load();
  assert.equal(seeds, 1);
  assert.equal(reloaded[0].isSample, true);
  assert.deepEqual(reloaded[1], { ...added, title: 'Weekend' });
});

test('concurrent initial load and saves do not overwrite one another', async () => {
  let raw = null;
  const store = createCalendarStore(async () => raw, async next => { raw = next; });
  await Promise.all([
    store.load(),
    store.add(event('one', '2026-10-19T10:00:00-07:00', '2026-10-19T11:00:00-07:00')),
    store.add(event('two', '2026-10-19T12:00:00-07:00', '2026-10-19T13:00:00-07:00')),
  ]);
  assert.deepEqual((await store.load()).map(event => event.id), ['one', 'two']);
});

test('failed storage writes keep earlier events and permit retry', async () => {
  let raw = '[]';
  let fail = true;
  const store = createCalendarStore(async () => raw, async next => { if (fail) throw new Error('Storage unavailable'); raw = next; });
  const added = event('retry', '2026-10-19T10:00:00-07:00', '2026-10-19T11:00:00-07:00');
  await assert.rejects(store.add(added), /Storage unavailable/);
  assert.equal(raw, '[]');
  fail = false;
  assert.deepEqual(await store.add(added), [added]);
  await assert.rejects(store.add(added), /already saved/);
});

test('corrupt stored data is reported and never overwritten by Add', async () => {
  for (const raw of ['not-json', '{}', '[{"id":"incomplete"}]']) {
    let writes = 0;
    const store = createCalendarStore(async () => raw, async () => { writes++; });
    await assert.rejects(store.load());
    await assert.rejects(store.add(event('new', '2026-10-19T10:00:00-07:00', '2026-10-19T11:00:00-07:00')));
    assert.equal(writes, 0);
  }
});

test('notes persist across reloads and older events without a note still load', async () => {
  const legacy = event('legacy', '2026-10-19T10:00:00-07:00', '2026-10-19T11:00:00-07:00');
  let raw = JSON.stringify([legacy]);
  const store = createCalendarStore(async () => raw, async next => { raw = next; });
  const added = event('notes', '2026-10-20T10:00:00-07:00', '2026-10-20T11:00:00-07:00', { note: 'Bring snacks\nMeet outside.' });
  await store.add(added);
  assert.deepEqual(await store.load(), [legacy, added]);
});

test('editing replaces the existing event, updates its span, and can clear a note', async () => {
  const original = event('edit', '2026-10-19T10:00:00-07:00', '2026-10-19T11:00:00-07:00', { note: 'Before', location: 'Theater' });
  const other = event('other', '2026-10-22T10:00:00-07:00', '2026-10-22T11:00:00-07:00');
  let raw = JSON.stringify([original, other]);
  const store = createCalendarStore(async () => raw, async next => { raw = next; });
  const changed = { ...original, title: '  Trip  ', endAt: '2026-10-21T18:00:00-07:00', color: '#D5EDE1', note: ' After ' };
  const saved = await store.update(changed);
  assert.deepEqual(saved, [{ ...changed, title: 'Trip', note: 'After' }, other]);
  assert.equal(calendarWeeks(month, saved).flatMap(week => week.segments).find(segment => segment.event.id === 'edit').endColumn, 2);
  await store.update({ ...saved[0], note: '  ' });
  assert.equal((await store.load())[0].note, '');
});

test('deleting the last event stays empty on reload and never restores the sample', async () => {
  let raw = null;
  let seeds = 0;
  const initial = () => { seeds++; return sampleCalendarEvents(time('2026-10-19T12:00:00-07:00')); };
  const store = createCalendarStore(async () => raw, async next => { raw = next; }, initial);
  const [sample] = await store.load();
  assert.deepEqual(await store.remove(sample.id), []);
  assert.deepEqual(await createCalendarStore(async () => raw, async next => { raw = next; }, initial).load(), []);
  assert.equal(seeds, 1);
  assert.deepEqual(await store.remove(sample.id), []);
});

test('simultaneous edit/delete/add preserve all changes and stale edits do not resurrect events', async () => {
  const first = event('first', '2026-10-19T10:00:00-07:00', '2026-10-19T11:00:00-07:00');
  const second = { ...first, id: 'second' };
  const third = { ...first, id: 'third' };
  let raw = JSON.stringify([first, second]);
  const store = createCalendarStore(async () => raw, async next => { raw = next; });
  await Promise.all([store.update({ ...first, note: 'Edited' }), store.remove(second.id), store.add(third)]);
  assert.deepEqual(await store.load(), [{ ...first, note: 'Edited' }, third]);
  await assert.rejects(store.update({ ...second, note: 'Stale' }), /no longer available/);
  assert.equal((await store.load()).length, 2);
});

test('failed edits and deletes keep saved events intact and permit retry', async () => {
  const original = event('keep', '2026-10-19T10:00:00-07:00', '2026-10-19T11:00:00-07:00', { note: 'Original' });
  let raw = JSON.stringify([original]);
  let fail = true;
  const store = createCalendarStore(async () => raw, async next => { if (fail) throw new Error('Storage unavailable'); raw = next; });
  await assert.rejects(store.update({ ...original, note: 'Change' }), /Storage unavailable/);
  await assert.rejects(store.remove(original.id), /Storage unavailable/);
  assert.deepEqual(await store.load(), [original]);
  fail = false;
  await store.update({ ...original, note: 'Change' });
  assert.equal((await store.load())[0].note, 'Change');
  assert.deepEqual(await store.remove(original.id), []);
});

test('invalid notes and invalid edited time ranges cannot overwrite stored events', async () => {
  const original = event('keep', '2026-10-19T10:00:00-07:00', '2026-10-19T11:00:00-07:00');
  let raw = JSON.stringify([original]);
  const store = createCalendarStore(async () => raw, async next => { raw = next; });
  await assert.rejects(store.update({ ...original, note: 123 }));
  await assert.rejects(store.update({ ...original, endAt: original.startAt }));
  assert.deepEqual(await store.load(), [original]);
});
