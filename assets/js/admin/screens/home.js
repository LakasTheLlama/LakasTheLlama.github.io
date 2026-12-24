/* Admin home: what needs attention, this week at a glance, shortcuts. */
import { h, fill } from '../../lib/dom.js';
import { icon } from '../../lib/icons.js';
import { todayISO, startOfWeek, addDays, formatDate, formatTimeRange } from '../../lib/dates.js';
import { sb, q, rpc } from '../api.js';
import { pageHeader, loading, errorBox, formatStamp } from '../ui.js';
import { loadOccurrences } from '../schedule-data.js';

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function stat(href, iconName, value, label, alert) {
  return h('a', { class: ['stat-card', alert && 'is-alert'], href }, icon(iconName), h('div', {}, h('strong', {}, value), h('span', {}, label)));
}

export default {
  title: 'Home',
  async render(main, ctx) {
    const hour = Number(new Intl.DateTimeFormat('en-AU', { timeZone: 'Australia/Sydney', hour: 'numeric', hourCycle: 'h23' }).format(new Date()));
    const hello = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
    const body = h('div', {}, loading());
    main.append(pageHeader(hello, 'Here\'s what\'s happening at the club. Pick a task from the menu, or start with one below.'), body);

    async function load() {
      fill(body, loading());
      try {
        const today = todayISO();
        const [summary, week, nextRound] = await Promise.all([
          rpc('admin_summary'),
          loadOccurrences(startOfWeek(today), addDays(startOfWeek(today), 6)),
          q(sb.from('draw_rounds').select('name, play_date, competitions(name)').gte('play_date', today).order('play_date').limit(1)),
        ]);
        ctx.refreshSummary();
        const occ = week.occurrences.filter((o) => o.session.is_visible);
        const cancelled = occ.filter((o) => o.cancelled).length;
        const last = summary.last_published;

        fill(body,
          h('div', { class: 'stat-grid' },
            stat('#/orders', 'bag', summary.new_orders, summary.new_orders === 1 ? 'new merch request' : 'new merch requests', summary.new_orders > 0),
            stat('#/messages', 'inbox', summary.unread_messages, summary.unread_messages === 1 ? 'unread message' : 'unread messages', summary.unread_messages > 0),
            stat('#/settings', summary.unpublished ? 'alert' : 'check', summary.unpublished ? 'Draft' : 'Live',
              summary.unpublished ? 'changes waiting - press Publish at the top' : `website up to date${last ? ` (last published ${formatStamp(last.at)})` : ''}`,
              summary.unpublished)),

          h('div', { class: 'grid-2 align-top' },
            h('section', { class: 'panel', 'aria-labelledby': 'wk-h' },
              h('h2', { id: 'wk-h' }, 'This week'),
              occ.length
                ? h('ul', { class: 'today-list', role: 'list' }, occ.map((o) => h('li', {},
                  h('time', { datetime: o.date }, formatDate(o.date, 'short')),
                  h('span', {}, h('strong', {}, o.session.title), ` · ${formatTimeRange(o.start, o.end)}`,
                    o.cancelled ? h('span', { class: 'chip is-bad' }, ' Cancelled') : o.changed ? h('span', { class: 'chip is-info' }, ' Changed') : null))))
                : h('p', { class: 'muted' }, 'Nothing on the schedule this week.'),
              h('p', { class: 'small muted' }, cancelled ? `${plural(cancelled, 'session')} cancelled this week. ` : '',
                h('a', { href: '#/schedule' }, 'Open the schedule →'))),

            h('section', { class: 'panel', 'aria-labelledby': 'qk-h' },
              h('h2', { id: 'qk-h' }, 'Common tasks'),
              h('div', { class: 'quick-links' },
                h('a', { href: '#/draws' }, icon('trophy'), nextRound[0]
                  ? `Enter scores or edit the draw (next: ${nextRound[0].competitions?.name || ''} ${formatDate(nextRound[0].play_date, 'dm')})`
                  : 'Enter scores or add next week\'s draw'),
                h('a', { href: '#/schedule' }, icon('ban'), 'Cancel a session this week'),
                h('a', { href: '#/settings/ticker' }, icon('info'), 'Change the scrolling news ticker'),
                h('a', { href: '#/products' }, icon('shirt'), 'Mark merch in or out of stock'),
                h('a', { href: '#/sponsors' }, icon('heart'), 'Add a sponsor')))));
      } catch (e) {
        fill(body, errorBox(e.message, load));
      }
    }
    load();
  },
};
