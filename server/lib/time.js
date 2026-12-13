import { config } from '../config.js';

const dtf = new Intl.DateTimeFormat('en-US', {
  timeZone: config.timezone,
  hourCycle: 'h23',
  year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit',
});

function partsAt(ms) {
  const p = Object.fromEntries(dtf.formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  return p;
}

/** Offset (ms) of APP_TZ from UTC at the given instant. */
function offsetAt(ms) {
  const p = partsAt(ms);
  const asUtc = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second);
  return asUtc - Math.floor(ms / 1000) * 1000;
}

/** Convert a wall-clock date ('YYYY-MM-DD') + time ('HH:MM') in APP_TZ to epoch ms. */
export function zonedToEpoch(date, time = '00:00') {
  if (!date) return null;
  const [y, m, d] = String(date).slice(0, 10).split('-').map(Number);
  const [hh, mm] = String(time || '00:00').split(':').map(Number);
  const guess = Date.UTC(y, m - 1, d, hh || 0, mm || 0);
  let ms = guess - offsetAt(guess);
  ms = guess - offsetAt(ms); // second pass for DST edges
  return ms;
}

/** Today's date (YYYY-MM-DD) in APP_TZ. */
export function todayLocal(ms = Date.now()) {
  const p = partsAt(ms);
  return `${p.year}-${p.month}-${p.day}`;
}

/** Shift a YYYY-MM-DD string by n days. */
export function addDays(date, n) {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

/** SQLite-friendly UTC timestamp ('YYYY-MM-DD HH:MM:SS'). */
export const sqlNow = (ms = Date.now()) => new Date(ms).toISOString().replace('T', ' ').slice(0, 19);
export const sqlToMs = (s) => (s ? Date.parse(String(s).replace(' ', 'T') + (String(s).endsWith('Z') ? '' : 'Z')) : null);

/** Schedule window of an exam as epoch ms, or null when no schedule is set. */
export function examWindow(exam) {
  if (!exam?.tanggal || !exam?.jam_mulai || !exam?.jam_selesai) return null;
  const start = zonedToEpoch(exam.tanggal, exam.jam_mulai);
  let end = zonedToEpoch(exam.tanggal, exam.jam_selesai);
  if (end <= start) end += 24 * 3600 * 1000;
  return { start, end };
}
