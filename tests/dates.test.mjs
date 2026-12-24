// Unit tests for assets/js/lib/dates.js.  Run:  node --test tests/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  todayISO, nowTime, addDays, weekday, startOfWeek, weekDates, isISODate,
  formatTime, formatDate, formatWeekRange, expandSessions, defaultRoundIndex,
} from '../assets/js/lib/dates.js';

test('today is worked out in Sydney time, not UTC', () => {
  // 20 Dec 2026 14:30 UTC = 21 Dec 01:30 AEDT (UTC+11)
  assert.equal(todayISO(new Date('2026-12-20T14:30:00Z')), '2026-12-21');
  // 20 Jun 2026 13:30 UTC = 20 Jun 23:30 AEST (UTC+10)
  assert.equal(todayISO(new Date('2026-06-20T13:30:00Z')), '2026-06-20');
  assert.equal(nowTime(new Date('2026-12-20T14:30:00Z')), '01:30');
});

test('date arithmetic is safe across daylight saving changes', () => {
  // DST starts in NSW on Sun 4 Oct 2026; ends Sun 5 Apr 2026.
  assert.equal(addDays('2026-10-03', 1), '2026-10-04');
  assert.equal(addDays('2026-10-04', 1), '2026-10-05');
  assert.equal(addDays('2026-04-05', 7), '2026-04-12');
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(addDays('2028-02-28', 1), '2028-02-29');
});

test('weekdays and weeks start on Monday', () => {
  assert.equal(weekday('2026-12-21'), 1); // Monday
  assert.equal(weekday('2026-12-27'), 7); // Sunday
  assert.equal(startOfWeek('2026-12-27'), '2026-12-21');
  assert.deepEqual(weekDates('2026-12-23'), [
    '2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24', '2026-12-25', '2026-12-26', '2026-12-27']);
  assert.ok(isISODate('2026-02-28'));
  assert.ok(!isISODate('2026-02-30'));
  assert.ok(!isISODate('12/04/2026'));
});

test('times and dates read naturally in Australian English', () => {
  assert.equal(formatTime('17:30'), '5:30 pm');
  assert.equal(formatTime('00:05'), '12:05 am');
  assert.equal(formatTime('12:00', { short: true }), '12 pm');
  assert.equal(formatDate('2026-04-12', 'long'), 'Sunday 12 April 2026');
  assert.equal(formatDate('2026-04-12', 'short'), 'Sun 12 Apr');
  assert.equal(formatWeekRange('2026-12-23'), 'Mon 21 – Sun 27 Dec 2026');
  assert.equal(formatWeekRange('2026-12-30'), 'Mon 28 Dec – Sun 3 Jan 2027');
});

const scrim = { id: 's1', title: 'Scrimmage', kind: 'weekly', weekday: 5, start_date: '2026-01-09', end_date: null,
                start_time: '19:00', end_time: '21:00', venue: 'Niagara Park Stadium' };
const svl = { id: 's2', title: "Men's Div 2", kind: 'weekly', weekday: 6, start_date: '2026-05-02', end_date: '2026-08-29',
              start_time: '14:00', end_time: '16:00', venue: 'Sydney Olympic Park' };
const bbq = { id: 's3', title: 'Club BBQ', kind: 'once', weekday: null, start_date: '2027-01-02', end_date: null,
              start_time: '18:00', end_time: '21:00', venue: 'Niagara Park Stadium' };

test('weekly sessions repeat on their weekday within their date range', () => {
  const occ = expandSessions([scrim, svl], [], '2026-12-21', '2027-01-03');
  assert.deepEqual(occ.map((o) => o.date), ['2026-12-25', '2027-01-01']); // SVL season is over
  const inSeason = expandSessions([svl], [], '2026-04-27', '2026-05-10');
  assert.deepEqual(inSeason.map((o) => o.date), ['2026-05-02', '2026-05-09']);
  const ended = expandSessions([svl], [], '2026-08-24', '2026-09-06');
  assert.deepEqual(ended.map((o) => o.date), ['2026-08-29']);
});

test('one-off events appear only on their date', () => {
  assert.equal(expandSessions([bbq], [], '2026-12-28', '2027-01-03').length, 1);
  assert.equal(expandSessions([bbq], [], '2027-01-04', '2027-01-10').length, 0);
});

test('"cancel this week only" cancels one occurrence and keeps the rest', () => {
  const ex = [{ session_id: 's1', date: '2026-12-25', cancelled: true, note: 'Christmas Day - no session' }];
  const occ = expandSessions([scrim], ex, '2026-12-21', '2027-01-03');
  assert.equal(occ.length, 2);
  assert.equal(occ[0].cancelled, true);
  assert.equal(occ[0].note, 'Christmas Day - no session');
  assert.equal(occ[1].cancelled, false);
});

test('a one-week change of time or venue is flagged as changed', () => {
  const ex = [{ session_id: 's1', date: '2027-01-01', cancelled: false, start_time: '18:00', end_time: null, venue: 'Terrigal Stadium' }];
  const [o] = expandSessions([scrim], ex, '2027-01-01', '2027-01-01');
  assert.equal(o.start, '18:00');
  assert.equal(o.end, '21:00');
  assert.equal(o.venue, 'Terrigal Stadium');
  assert.equal(o.changed, true);
});

test('occurrences are sorted by date then time', () => {
  const early = { ...scrim, id: 'e', start_time: '17:30', end_time: '19:00' };
  const occ = expandSessions([scrim, early, bbq], [], '2026-12-25', '2027-01-02');
  assert.deepEqual(occ.map((o) => `${o.date} ${o.start}`),
    ['2026-12-25 17:30', '2026-12-25 19:00', '2027-01-01 17:30', '2027-01-01 19:00', '2027-01-02 18:00']);
});

test('draws open on this week, else the next round, else the latest', () => {
  const rounds = [{ play_date: '2026-12-13' }, { play_date: '2026-12-27' }, { play_date: '2026-12-20' }, { play_date: '2027-01-03' }];
  assert.equal(defaultRoundIndex(rounds, '2026-12-21'), 1);   // Sun 27th is in the week of Mon 21st
  assert.equal(defaultRoundIndex(rounds, '2026-12-20'), 2);   // Sunday itself
  const gap = [{ play_date: '2026-04-12' }, { play_date: '2027-02-07' }];
  assert.equal(defaultRoundIndex(gap, '2026-12-21'), 1);      // off-season: next round
  const past = [{ play_date: '2026-04-12' }, { play_date: '2026-05-30' }];
  assert.equal(defaultRoundIndex(past, '2026-12-21'), 1);     // season over: latest
  assert.equal(defaultRoundIndex([], '2026-12-21'), -1);
});
