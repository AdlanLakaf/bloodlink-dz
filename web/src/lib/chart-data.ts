import { dayLabel, type ColumnPoint, type Series } from '@/components/charts';
import { fmtInt } from './format';
import type { Analytics } from './types';

// Turns /analytics rows into chart points + finding titles, shared by the
// national Overview and the "My hospital / My centre" page.

export const URGENCY: Series[] = [
  { key: 'normal', name: 'Normal', tone: 'u1' },
  { key: 'urgent', name: 'Urgent', tone: 'u2' },
  { key: 'emergency', name: 'Emergency', tone: 'u3' },
];
export const EXPIRY: Series[] = [
  { key: 'red_cells', name: 'Red cells', tone: 'accent' },
  { key: 'other', name: 'Plasma and platelets', tone: 'muted' },
];

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
const plural = (n: number, one: string, many = `${one}s`) => `${fmtInt(n)} ${n === 1 ? one : many}`;

export function demand(a: Analytics, who: 'national' | 'mine') {
  const rows = a.requests_daily;
  const points: ColumnPoint[] = rows.map((r) => ({
    key: r.day,
    short: dayLabel(r.day),
    values: { normal: r.normal, urgent: r.urgent, emergency: r.emergency },
    tip: `${dayLabel(r.day)}\n${r.normal + r.urgent + r.emergency} bags requested\n${r.emergency} emergency · ${r.urgent} urgent · ${r.normal} normal`,
  }));
  const total = sum(rows.map((r) => r.normal + r.urgent + r.emergency));
  const emerg = sum(rows.map((r) => r.emergency));
  const title =
    total === 0
      ? who === 'national' ? 'No bags were requested in the last 30 days' : 'You requested no blood in the last 30 days'
      : `${who === 'national' ? 'Hospitals' : 'You'} asked for ${plural(total, 'bag')} in 30 days; ${Math.round((emerg / total) * 100)}% were emergencies`;
  const table = {
    head: ['Day', 'Normal', 'Urgent', 'Emergency', 'Requests', 'Fulfilled'],
    num: [1, 2, 3, 4, 5],
    rows: rows.map((r) => [dayLabel(r.day), r.normal, r.urgent, r.emergency, r.requests, r.fulfilled]),
  };
  return { points, title, table };
}

export function flow(a: Analytics) {
  const rows = a.requests_daily;
  const points: ColumnPoint[] = rows.map((r) => ({
    key: r.day,
    short: dayLabel(r.day),
    values: { opened: r.requests, fulfilled: r.fulfilled },
    tip: `${dayLabel(r.day)}\n${r.requests} opened\n${r.fulfilled} fulfilled`,
  }));
  const opened = sum(rows.map((r) => r.requests));
  const closed = sum(rows.map((r) => r.fulfilled));
  const diff = opened - closed;
  const title =
    diff > 0
      ? `${plural(opened, 'request')} opened, ${fmtInt(closed)} fulfilled: the backlog grew by ${fmtInt(diff)} in 30 days`
      : `${fmtInt(closed)} requests fulfilled against ${fmtInt(opened)} opened: the backlog shrank in 30 days`;
  const series: Series[] = [
    { key: 'opened', name: 'Opened', tone: 'u3' },
    { key: 'fulfilled', name: 'Fulfilled', tone: 'u1' },
  ];
  return { points, series, title, table: demand(a, 'national').table };
}

export function expiry(a: Analytics) {
  const rows = a.expiring_daily;
  const points: ColumnPoint[] = rows.map((r) => ({
    key: r.day,
    short: dayLabel(r.day),
    values: { red_cells: r.red_cells, other: r.other },
    tip: `${dayLabel(r.day)}\n${r.red_cells} red-cell bags expire\n${r.other} plasma or platelets`,
  }));
  const week = sum(rows.slice(0, 7).map((r) => r.red_cells));
  const peak = rows.reduce((p, r) => (r.red_cells > p.red_cells ? r : p), rows[0]);
  const title =
    week === 0
      ? 'No red-cell bag expires this week'
      : `${plural(week, 'red-cell bag')} expire this week; the most (${fmtInt(peak.red_cells)}) on ${dayLabel(peak.day)}`;
  const table = {
    head: ['Day', 'Red cells', 'Plasma and platelets'],
    num: [1, 2],
    rows: rows.map((r) => [dayLabel(r.day), r.red_cells, r.other]),
  };
  return { points, title, table };
}

export function collections(a: Analytics) {
  const rows = a.collected_weekly;
  const points: ColumnPoint[] = rows.map((r, i) => ({
    key: r.week,
    short: dayLabel(r.week),
    values: { bags: r.bags },
    tip: `Week of ${dayLabel(r.week)}${i === rows.length - 1 ? ' (so far)' : ''}\n${fmtInt(r.bags)} bags collected`,
  }));
  const done = rows.slice(0, -1); // the current week is not over yet
  const peak = done.reduce((p, r) => (r.bags > p.bags ? r : p), done[0]);
  const last = done[done.length - 1];
  const title =
    peak.bags === 0
      ? 'No bags were collected in the last 12 weeks'
      : last.bags < peak.bags * 0.5
        ? `Collections fell from ${fmtInt(peak.bags)} bags a week (${dayLabel(peak.week)}) to ${fmtInt(last.bags)} last week`
        : `${fmtInt(last.bags)} bags collected last week; the 12-week peak was ${fmtInt(peak.bags)}`;
  const table = { head: ['Week of', 'Bags collected'], num: [1], rows: rows.map((r) => [dayLabel(r.week), r.bags]) };
  return { points, title, table, series: [{ key: 'bags', name: 'Bags collected', tone: 'u2' }] as Series[] };
}
