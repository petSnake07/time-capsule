import type { CalendarEvent } from '../types/calendar';

export const EVENT_COLORS = [
  { name: 'Blue', hex: '#DCE5FF' },
  { name: 'Coral', hex: '#FADDD8' },
  { name: 'Mint', hex: '#D5EDE1' },
  { name: 'Amber', hex: '#F9E6BA' },
  { name: 'Lavender', hex: '#E8DDF5' },
] as const;

export function calendarDay(time: number): number {
  const date = new Date(time);
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}

export function addCalendarDays(time: number, count: number): number {
  const date = new Date(time);
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + count).getTime();
}

export function calendarMonth(time: number, offset = 0): number {
  const date = new Date(time);
  return new Date(date.getFullYear(), date.getMonth() + offset, 1).getTime();
}

export function validateCalendarEvent(event: CalendarEvent): void {
  if (!event.id || !event.title.trim() || event.title.trim().length > 80) {
    throw new Error('Enter an event title of up to 80 characters.');
  }
  const start = Date.parse(event.startAt);
  const end = Date.parse(event.endAt);
  if (!Number.isFinite(start) || !Number.isFinite(end)) throw new Error('Choose a valid start and end date.');
  if (end <= start) throw new Error('The end date and time must be after the start.');
  if (!/^#[0-9a-f]{6}$/i.test(event.color)) throw new Error('Choose a label color.');
  if (event.note !== undefined && typeof event.note !== 'string') throw new Error('The note must be text.');
}

/** Local, inclusive date spans; precise start/end instants stay on the event. */
export type CalendarSegment = {
  event: CalendarEvent;
  startColumn: number;
  endColumn: number;
  lane: number;
  continuesBefore: boolean;
  continuesAfter: boolean;
};
export type CalendarWeek = { days: number[]; segments: CalendarSegment[]; lanes: number };

export function calendarWeeks(month: number, events: CalendarEvent[]): CalendarWeek[] {
  const first = calendarMonth(month);
  const date = new Date(first);
  const offset = (date.getDay() + 6) % 7; // Monday is column zero.
  const start = addCalendarDays(first, -offset);
  const daysInMonth = new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate();
  const count = Math.ceil((offset + daysInMonth) / 7);
  const sorted = [...events].sort((a, b) => Date.parse(a.startAt) - Date.parse(b.startAt)
    || Date.parse(b.endAt) - Date.parse(a.endAt) || a.id.localeCompare(b.id));

  return Array.from({ length: count }, (_, weekIndex) => {
    const days = Array.from({ length: 7 }, (_, column) => addCalendarDays(start, weekIndex * 7 + column));
    const occupied: number[] = [];
    const segments: CalendarSegment[] = [];
    for (const event of sorted) {
      const eventStart = calendarDay(Date.parse(event.startAt));
      const eventEnd = calendarDay(Date.parse(event.endAt));
      const columns = days.flatMap((day, column) => day >= eventStart && day <= eventEnd ? [column] : []);
      if (!columns.length) continue;
      const startColumn = columns[0];
      const endColumn = columns[columns.length - 1];
      const mask = ((1 << (endColumn - startColumn + 1)) - 1) << startColumn;
      let lane = occupied.findIndex(value => (value & mask) === 0);
      if (lane < 0) lane = occupied.length;
      occupied[lane] = (occupied[lane] ?? 0) | mask;
      segments.push({ event, startColumn, endColumn, lane,
        continuesBefore: eventStart < days[0], continuesAfter: eventEnd > days[6] });
    }
    return { days, segments, lanes: occupied.length };
  });
}

/** Include ongoing events and optionally limit how far ahead new events start. */
export function upcomingCalendarEvents(events: CalendarEvent[], now: number, until = Infinity): CalendarEvent[] {
  return events.filter(event => Date.parse(event.endAt) > now && Date.parse(event.startAt) <= until)
    .sort((a, b) => Date.parse(a.startAt) - Date.parse(b.startAt) || a.id.localeCompare(b.id));
}

export function calendarTime(value: string): string {
  return new Date(value).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true })
    .replace(/\s/g, '').toLowerCase();
}

export function calendarBarTime(event: CalendarEvent): string {
  const start = calendarTime(event.startAt);
  return calendarDay(Date.parse(event.startAt)) === calendarDay(Date.parse(event.endAt))
    ? start : `${start}–${calendarTime(event.endAt)}`;
}

export function calendarEventRange(event: CalendarEvent): string {
  const date = (value: string) => new Date(value).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  return calendarDay(Date.parse(event.startAt)) === calendarDay(Date.parse(event.endAt))
    ? `${date(event.startAt)} · ${calendarTime(event.startAt)}–${calendarTime(event.endAt)}`
    : `${date(event.startAt)}, ${calendarTime(event.startAt)} – ${date(event.endAt)}, ${calendarTime(event.endAt)}`;
}

export function sampleCalendarEvents(now: number): CalendarEvent[] {
  const start = new Date(addCalendarDays(now, 1));
  start.setHours(19, 0, 0, 0);
  return [{ id: 'sample-movie-night', title: 'Movie Night', startAt: start.toISOString(),
    endAt: new Date(start.getTime() + 2 * 3_600_000).toISOString(), color: EVENT_COLORS[0].hex,
    location: 'Local Theater', isSample: true }];
}

/** Shared queue prevents first-load seeding or simultaneous saves losing events. */
export function createCalendarStore(
  read: () => Promise<string | null>,
  write: (value: string) => Promise<void>,
  initial: () => CalendarEvent[] = () => [],
) {
  let pending: Promise<void> = Promise.resolve();
  function enqueue<T>(task: () => Promise<T>): Promise<T> {
    const operation = pending.then(task);
    pending = operation.then(() => undefined, () => undefined);
    return operation;
  }
  async function load(): Promise<CalendarEvent[]> {
    const raw = await read();
    if (raw === null) {
      const events = initial();
      await write(JSON.stringify(events));
      return events;
    }
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) throw new Error('Saved calendar events could not be read.');
    for (const event of parsed) {
      if (!event || typeof event !== 'object' || typeof event.id !== 'string'
        || typeof event.title !== 'string' || typeof event.startAt !== 'string'
        || typeof event.endAt !== 'string' || typeof event.color !== 'string'
        || (event.note !== undefined && typeof event.note !== 'string')
        || (event.location !== undefined && typeof event.location !== 'string')
        || (event.isSample !== undefined && typeof event.isSample !== 'boolean')) {
        throw new Error('Saved calendar events could not be read.');
      }
      validateCalendarEvent(event);
    }
    return parsed;
  }
  return {
    load: () => enqueue(load),
    add: (event: CalendarEvent) => enqueue(async () => {
      validateCalendarEvent(event);
      const events = await load();
      if (events.some(previous => previous.id === event.id)) throw new Error('This event is already saved.');
      const updated = [...events, { ...event, title: event.title.trim() }];
      await write(JSON.stringify(updated));
      return updated;
    }),
    update: (event: CalendarEvent) => enqueue(async () => {
      validateCalendarEvent(event);
      const events = await load();
      if (!events.some(previous => previous.id === event.id)) throw new Error('This event is no longer available.');
      const updated = events.map(previous => previous.id === event.id
        ? { ...previous, ...event, title: event.title.trim(), note: event.note?.trim() ?? '' } : previous);
      await write(JSON.stringify(updated));
      return updated;
    }),
    remove: (id: string) => enqueue(async () => {
      const events = await load();
      const updated = events.filter(event => event.id !== id);
      if (updated.length !== events.length) await write(JSON.stringify(updated));
      return updated;
    }),
  };
}
