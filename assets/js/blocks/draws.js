/* =============================================================================
   Weekly draws & results.
   - Competition tabs (e.g. Social Comp, SVL Men's Div 2) when there's more than one.
   - Round picker: previous / next buttons + a dropdown; opens on this week's round.
   - "Courts" layout (our own social comp): games grouped by time slot, one card
     per court with both teams, scores and the duty team.
   - "List" layout (outside leagues): one card per game with date, venue, result.
   - "Highlight my team" makes it easy to spot your games on a phone; the choice is
     remembered on this device.
   data.competitions: list of competition slugs to show ([] = all).
   ============================================================================= */
import { h, link, nextId, fill, append } from '../lib/dom.js';
import { icon } from '../lib/icons.js';
import { formatDate, formatTime, defaultRoundIndex } from '../lib/dates.js';
import { sectionHead, section, emptyState, button } from './_shared.js';

const TEAM_KEY = 'ccvc:my-team';
const rememberTeam = (comp, team) => { try { localStorage.setItem(`${TEAM_KEY}:${comp}`, team); } catch { /* ignore */ } };
const recallTeam = (comp) => { try { return localStorage.getItem(`${TEAM_KEY}:${comp}`) || ''; } catch { return ''; } };

function winner(f) {
  if (f.score_a === null || f.score_a === undefined || f.score_b === null || f.score_b === undefined) return null;
  return f.score_a > f.score_b ? 'a' : f.score_b > f.score_a ? 'b' : 'draw';
}

function teamRow(name, score, isWinner, mine, side) {
  return h('div', { class: ['match-team', `side-${side}`, isWinner && 'is-winner', mine && name === mine && 'is-mine-team'] },
    h('span', { class: 'name' }, name || 'TBC'),
    score !== null && score !== undefined ? h('span', { class: 'score' }, score) : null);
}

function courtsView(round, comp, mine) {
  const bySlot = new Map();
  for (const f of round.fixtures) {
    const key = f.time || '';
    if (!bySlot.has(key)) bySlot.set(key, []);
    bySlot.get(key).push(f);
  }
  return [...bySlot.entries()].map(([time, fixtures]) => h('section', { class: 'slot', 'aria-label': time ? `Games at ${formatTime(time)}` : 'Games' },
    h('h4', { class: 'slot-time' }, icon('clock'), time ? formatTime(time) : 'Time TBC'),
    h('div', { class: 'matches' }, fixtures.map((f) => {
      const w = winner(f);
      const involved = mine && [f.team_a, f.team_b, f.duty].includes(mine);
      return h('article', { class: ['card', 'match', involved && 'is-mine', mine && !involved && 'is-dimmed'] },
        f.court ? h('span', { class: 'match-court' }, f.court) : null,
        h('div', { class: 'match-teams' },
          teamRow(f.team_a, f.score_a, w === 'a', mine, 'a'),
          h('span', { class: 'match-vs' }, 'vs'),
          teamRow(f.team_b, f.score_b, w === 'b', mine, 'b')),
        f.result ? h('span', { class: 'match-result' }, f.result) : null,
        comp.has_duty && f.duty ? h('span', { class: ['match-duty', mine === f.duty && 'is-mine-team'] },
          'Duty: ', h('strong', {}, f.duty)) : null);
    }))));
}

function listView(round, comp, mine) {
  return h('div', { class: 'match-list' }, round.fixtures.map((f) => {
    const hasScore = f.score_a !== null && f.score_a !== undefined;
    const involved = mine && [f.team_a, f.team_b].includes(mine);
    return h('article', { class: ['card', 'fixture', involved && 'is-mine'] },
      h('div', { class: 'fixture-when' },
        formatDate(round.play_date, 'short'),
        h('span', {}, [f.time ? formatTime(f.time) : '', f.court || comp.venue].filter(Boolean).join(' · '))),
      h('div', { class: 'fixture-teams' }, f.team_a || 'TBC', h('span', { class: 'vs' }, 'vs'), f.team_b || 'TBC'),
      h('div', { class: 'fixture-score' },
        hasScore ? `${f.score_a} – ${f.score_b}` : '',
        f.result ? h('div', { class: 'match-result' }, f.result) : null));
  }));
}

function competitionPanel(comp, today) {
  const rounds = [...comp.rounds].sort((a, b) => a.play_date.localeCompare(b.play_date));
  const panel = h('div', { class: 'draw-panel' });
  if (!rounds.length) {
    panel.append(emptyState('The draw for this competition hasn\'t been published yet.', 'calendar'));
    return panel;
  }

  let index = defaultRoundIndex(rounds, today);
  let mine = recallTeam(comp.slug);
  const teams = [...new Set(rounds.flatMap((r) => r.fixtures.flatMap((f) => [f.team_a, f.team_b])).filter(Boolean))].sort();
  if (!teams.includes(mine)) mine = '';

  const selectId = nextId('round');
  const roundSelect = h('select', { id: selectId },
    rounds.map((r, i) => h('option', { value: i }, `${r.name} · ${formatDate(r.play_date, 'short')}`)));
  const prev = h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Previous round' }, icon('chevron-left'));
  const next = h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Next round' }, icon('chevron-right'));

  const teamId = nextId('team');
  const teamSelect = h('select', { id: teamId },
    h('option', { value: '' }, 'All teams'), teams.map((t) => h('option', { value: t, selected: t === mine || null }, t)));

  const body = h('div', { 'aria-live': 'polite' });
  const draw = () => {
    const r = rounds[index];
    roundSelect.value = String(index);
    prev.disabled = index === 0;
    next.disabled = index === rounds.length - 1;
    const when = r.play_date === today ? 'Today' : formatDate(r.play_date, 'long');
    fill(body,
      h('div', { class: 'round-head' }, h('h3', {}, r.name), h('span', { class: 'round-date' }, when)),
      r.notes ? h('p', { class: 'round-notes' }, r.notes) : null,
      r.fixtures.length
        ? (comp.layout === 'list' ? listView(r, comp, mine) : courtsView(r, comp, mine))
        : emptyState('No games entered for this round yet.'));
  };

  prev.addEventListener('click', () => { index -= 1; draw(); });
  next.addEventListener('click', () => { index += 1; draw(); });
  roundSelect.addEventListener('change', () => { index = Number(roundSelect.value); draw(); });
  teamSelect.addEventListener('change', () => { mine = teamSelect.value; rememberTeam(comp.slug, mine); draw(); });
  draw();

  append(panel, [
    h('div', { class: 'toolbar' },
      prev,
      h('div', { class: 'round-select' }, h('label', { class: 'sr-only', for: selectId }, 'Choose a round'), roundSelect),
      next,
      h('span', { class: 'spacer' }),
      teams.length > 2 ? h('div', { class: 'team-select' }, h('label', { for: teamId }, 'Highlight my team'), teamSelect) : null),
    body,
    comp.external_url ? link(comp.external_url, { class: 'draw-external' }, 'Full draw and ladder on Volleyball NSW', icon('external')) : null]);
  return panel;
}

export function render(data, ctx) {
  const all = ctx.data.draws?.competitions || [];
  const wanted = data.competitions?.length ? all.filter((c) => data.competitions.includes(c.slug)) : all;
  const today = ctx.data.draws?.today || ctx.today;

  let content;
  if (!wanted.length) {
    content = emptyState(ctx.editable ? 'No draws yet. Add a competition under "Draws" in the admin menu.' : 'Draws will be published here soon.', 'calendar');
  } else if (wanted.length === 1) {
    content = competitionPanel(wanted[0], today);
  } else {
    // Accessible tabs: arrow keys move between tabs.
    const tablist = h('div', { class: 'tabs', role: 'tablist', 'aria-label': 'Competitions' });
    const panels = wanted.map((c) => h('div', { role: 'tabpanel', id: nextId('panel'), tabindex: '0' }, competitionPanel(c, today)));
    const tabs = wanted.map((c, i) => h('button', {
      class: 'tab', role: 'tab', type: 'button', id: nextId('tab'), 'aria-controls': panels[i].id,
    }, c.name));
    const select = (i, focus) => {
      tabs.forEach((t, j) => { t.setAttribute('aria-selected', String(i === j)); t.tabIndex = i === j ? 0 : -1; panels[j].hidden = i !== j; });
      if (focus) tabs[i].focus();
    };
    tabs.forEach((t, i) => {
      panels[i].setAttribute('aria-labelledby', t.id);
      t.addEventListener('click', () => select(i));
      t.addEventListener('keydown', (e) => {
        if (e.key === 'ArrowRight') select((i + 1) % tabs.length, true);
        if (e.key === 'ArrowLeft') select((i - 1 + tabs.length) % tabs.length, true);
      });
    });
    tablist.append(...tabs);
    select(0);
    content = h('div', {}, tablist, panels);
  }

  return section('soft', 'draws',
    sectionHead(data),
    content,
    data.button?.label ? h('div', { class: 'section-foot' }, button(data.button, 'button', { arrow: true })) : null);
}
