// Unit tests for the admin area's pure logic: CSV, typed-in times/dates/prices,
// and the Google Sheet draw import.   Run:  npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseCSV, toCSV } from '../assets/js/lib/csv.js';
import { parseTimeInput, parseDateInput, addMinutes, minutesOf } from '../assets/js/lib/dates.js';
import { parseMoney, centsToInput, slugify } from '../assets/js/lib/format.js';
import { parseMatchText, sheetToRounds, nextRoundName } from '../assets/js/admin/draw-import.js';

test('CSV: quotes, commas, new lines, CRLF and a trailing blank line', () => {
  const text = 'Name,Note\r\n"Smith, Jane","She said ""hi"""\r\nBob,"two\nlines"\r\n\r\n';
  assert.deepEqual(parseCSV(text), [['Name', 'Note'], ['Smith, Jane', 'She said "hi"'], ['Bob', 'two\nlines']]);
  assert.deepEqual(parseCSV('\uFEFFa,b\n1,'), [['a', 'b'], ['1', '']], 'BOM stripped, empty last cell kept');
});

test('CSV export escapes and blocks spreadsheet formulas', () => {
  const csv = toCSV([{ a: 'x,y', b: 'say "hi"', c: '=HYPERLINK("evil")', d: 5 }], [
    { key: 'a', label: 'A' }, { key: 'b', label: 'B' }, { key: 'c', label: 'C' }, { key: 'd', label: 'D' }]);
  assert.equal(csv, 'A,B,C,D\r\n"x,y","say ""hi""","\'=HYPERLINK(""evil"")",5\r\n');
  assert.deepEqual(parseCSV(csv)[1], ['x,y', 'say "hi"', '\'=HYPERLINK("evil")', '5']);
});

test('times typed the way people type them', () => {
  const cases = { '5pm': '17:00', '5 PM': '17:00', '5:30 pm': '17:30', '17:30': '17:30', '6.55pm': '18:55',
    '9am': '09:00', '12pm': '12:00', '12am': '00:00', '0900': '09:00', '1730': '17:30', '7': '07:00', ' 18:55 ': '18:55' };
  for (const [input, out] of Object.entries(cases)) assert.equal(parseTimeInput(input), out, input);
  for (const bad of ['', '25:00', '13pm', 'noon-ish', '5:75']) assert.equal(parseTimeInput(bad), null, bad);
  assert.equal(addMinutes('23:30', 60), '23:59', 'clamped to the same day');
  assert.equal(addMinutes('17:00', 75), '18:15');
  assert.equal(minutesOf('18:55'), 1135);
});

test('dates typed in Australian order', () => {
  assert.equal(parseDateInput('12/4/26'), '2026-04-12');
  assert.equal(parseDateInput('12/04/2026'), '2026-04-12');
  assert.equal(parseDateInput('2026-04-12'), '2026-04-12');
  assert.equal(parseDateInput('31/2/2026'), null, 'no 31 February');
  assert.equal(parseDateInput('hello'), null);
});

test('prices typed in dollars become cents', () => {
  assert.equal(parseMoney('70'), 7000);
  assert.equal(parseMoney('$70.50'), 7050);
  assert.equal(parseMoney('1,234.5'), 123450);
  assert.equal(parseMoney('0'), 0);
  assert.equal(parseMoney(''), null);
  assert.equal(parseMoney('-5'), null);
  assert.equal(parseMoney('abc'), null);
  assert.equal(centsToInput(7000), '70');
  assert.equal(centsToInput(7050), '70.50');
  assert.equal(slugify("SVL Men's Div 2!"), 'svl-mens-div-2');
});

test('match cell text: "Team v Team duty Team"', () => {
  assert.deepEqual(parseMatchText("Hugo's v Pookies duty Red Devils"), { team_a: "Hugo's", team_b: 'Pookies', duty_team: 'Red Devils' });
  assert.deepEqual(parseMatchText('Aces vs. Blockers'), { team_a: 'Aces', team_b: 'Blockers', duty_team: '' });
  assert.deepEqual(parseMatchText('Aces V Blockers (Duty: Diggers)'), { team_a: 'Aces', team_b: 'Blockers', duty_team: 'Diggers' });
  assert.equal(parseMatchText(''), null);
  assert.equal(parseMatchText('BYE'), null);
});

test('the club\'s Google Sheet layout (Date / Time / Court columns) becomes rounds', () => {
  const rows = parseCSV([
    'Date,Time,Court 1 (near entrance),Court 2,Court 3',
    "12/4/26,5:00 PM,Hugo's v Pookies duty Red Devils,Braussies v Spike it duty Change ups,Zingerbox v Island Kids duty Hit That",
    ",6:55 PM,Pookies v Red Devils duty Hugo's,,Hit That v Spike it duty Zingerbox",
    '19/4/26,5:00 PM,A v B duty C,Washout,',
  ].join('\n'));
  const { rounds, warnings } = sheetToRounds(rows);
  assert.equal(rounds.length, 2);
  assert.equal(rounds[0].play_date, '2026-04-12');
  assert.equal(rounds[0].fixtures.length, 5);
  assert.deepEqual(rounds[0].fixtures[0], { start_time: '17:00', court: 'Court 1', team_a: "Hugo's", team_b: 'Pookies', duty_team: 'Red Devils', score_a: null, score_b: null, result_note: '' });
  assert.equal(rounds[0].fixtures[3].start_time, '18:55');
  assert.equal(rounds[0].fixtures[4].court, 'Court 3');
  assert.equal(rounds[1].fixtures.length, 1);
  assert.match(warnings.join(' '), /Washout/, 'unreadable cells are reported, not silently dropped');
});

test('a simple list layout (one game per row) also imports', () => {
  const rows = parseCSV([
    'Date,Time,Court,Home,Away,Duty,Home score,Away score',
    '2026-05-03,17:00,Court 1,Aces,Blockers,Diggers,2,1',
    '2026-05-03,18:55,Court 2,Setters,Spikers,,,',
    '2026-05-10,17:00,Court 1,Aces,Setters,,,',
  ].join('\n'));
  const { rounds } = sheetToRounds(rows);
  assert.equal(rounds.length, 2);
  assert.equal(rounds[0].fixtures[0].score_a, 2);
  assert.equal(rounds[0].fixtures[1].score_a, null);
  assert.equal(rounds[1].play_date, '2026-05-10');
});

test('a list without dates goes into one round; nonsense is rejected clearly', () => {
  const { rounds } = sheetToRounds(parseCSV('Time,Team A,Team B\n5pm,Aces,Blockers'));
  assert.equal(rounds.length, 1);
  assert.equal(rounds[0].play_date, null);
  assert.throws(() => sheetToRounds(parseCSV('foo,bar\n1,2')), /couldn't find/i);
});

test('next round name continues the numbering', () => {
  assert.equal(nextRoundName([{ name: 'Week 1' }, { name: 'Week 6' }]), 'Week 7');
  assert.equal(nextRoundName([{ name: 'Round 3' }]), 'Round 4');
  assert.equal(nextRoundName([{ name: 'Grand final' }]), 'Round 2');
  assert.equal(nextRoundName([]), 'Round 1');
});
