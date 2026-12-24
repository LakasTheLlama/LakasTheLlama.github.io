/* Loading the weekly schedule for admin screens (all sessions, hidden ones too). */
import { sb, q } from './api.js';
import { expandSessions } from '../lib/dates.js';

const hm = (t) => (t ? String(t).slice(0, 5) : t);   // '17:00:00' -> '17:00'

export const normSession = (s) => ({ ...s, start_time: hm(s.start_time), end_time: hm(s.end_time) });
export const normException = (e) => ({ ...e, date: e.on_date, start_time: hm(e.start_time), end_time: hm(e.end_time) });

/** Sessions + exceptions between two dates, expanded into occurrences. */
export async function loadOccurrences(from, to) {
  const [sessions, exceptions] = await Promise.all([
    q(sb.from('schedule_sessions').select('*').order('start_time')),
    q(sb.from('schedule_exceptions').select('*').gte('on_date', from).lte('on_date', to)),
  ]);
  const ss = sessions.map(normSession);
  return { sessions: ss, occurrences: expandSessions(ss, exceptions.map(normException), from, to) };
}
