/* =============================================================================
   CCVC admin area - start-up, sign-in, menu and screen switching.
   -----------------------------------------------------------------------------
   Screens live in ./screens/ and are loaded only when opened. Each exports
   { title, render(main, ctx) } and render may return { isDirty(), destroy() }
   so unsaved work is never lost by clicking away.
   ============================================================================= */
import { CONFIG } from '../../../config.js';
import { h, fill } from '../lib/dom.js';
import { icon } from '../lib/icons.js';
import { connect, rpc, currentUser } from './api.js';
import * as api from './api.js';
import {
  button, toast, confirmDialog, formDialog, loading, errorBox, showStatus,
} from './ui.js';

const root = document.getElementById('admin-root');
const siteHome = new URL('../', location.href).href;   // admin/ lives one folder down
const isConfigured = Boolean(CONFIG.supabaseUrl && CONFIG.supabaseAnonKey);

// ---- Menu and routes ------------------------------------------------------------

const lists = (name) => () => import('./screens/lists.js').then((m) => ({ default: m[name] }));
const ROUTES = {
  '':         { label: 'Home',             icon: 'home',     load: () => import('./screens/home.js') },
  schedule:   { label: 'Schedule',         icon: 'calendar', load: () => import('./screens/schedule.js') },
  draws:      { label: 'Draws & scores',   icon: 'trophy',   load: () => import('./screens/draws.js') },
  orders:     { label: 'Merch orders',     icon: 'bag',      load: () => import('./screens/orders.js'),   badge: 'new_orders' },
  products:   { label: 'Merch products',   icon: 'shirt',    load: lists('products') },
  messages:   { label: 'Messages',         icon: 'inbox',    load: () => import('./screens/messages.js'), badge: 'unread_messages' },
  committee:  { label: 'Committee',        icon: 'users',    load: lists('committee') },
  sponsors:   { label: 'Sponsors',         icon: 'heart',    load: lists('sponsors') },
  pages:      { label: 'Pages',            icon: 'layout',   load: () => import('./screens/pages.js') },
  theme:      { label: 'Colours',          icon: 'palette',  load: () => import('./screens/theme.js') },
  settings:   { label: 'Site settings',    icon: 'sliders',  load: () => import('./screens/settings.js') },
  history:    { label: 'Version history',  icon: 'history',  load: () => import('./screens/history.js') },
};
const MENU = [
  { group: null, items: [''] },
  { group: 'Club activity', items: ['schedule', 'draws'] },
  { group: 'Merch', items: ['orders', 'products'] },
  { group: 'People', items: ['messages', 'committee', 'sponsors'] },
  { group: 'Website', items: ['pages', 'theme', 'settings', 'history'] },
];

const state = { user: null, summary: null, current: null, navToken: 0, firstRoute: true };
let shell = null;

// ---- Start ----------------------------------------------------------------------------

boot();

async function boot() {
  if (!isConfigured) return showNotConnected();

  // A sign-in link that has expired or was already used comes back with an error in the address.
  const hash = new URLSearchParams(location.hash.slice(1));
  const linkError = hash.get('error_description');

  try {
    await connect();
  } catch {
    return fill(root, centreCard('Couldn\'t load the admin tools',
      errorBox('Check your internet connection, then refresh the page.', () => location.reload())));
  }
  api.sb.auth.onAuthStateChange((event) => {
    if (event === 'SIGNED_OUT') { state.user = null; showLogin(); }
  });

  state.user = await currentUser();
  if (/access_token|error_description/.test(location.hash)) history.replaceState(null, '', `${location.pathname}#/`);
  if (!state.user) return showLogin(linkError ? friendlyLinkError(linkError) : '');

  let admin = false;
  try { admin = await rpc('is_admin'); } catch (e) {
    return fill(root, centreCard('Couldn\'t reach the database', errorBox(e.message, () => location.reload())));
  }
  if (!admin) return showNotAdmin();
  startShell();
}

function friendlyLinkError(desc) {
  return /expired|invalid/i.test(desc)
    ? 'That sign-in link has expired or was already used. Links work once and last one hour - please request a new one.'
    : `Sign-in didn't work: ${desc}`;
}

function centreCard(title, ...content) {
  return h('main', { class: 'auth-screen', id: 'main' },
    h('div', { class: 'auth-card' },
      h('img', { src: '../assets/img/ccvc-logo.png', alt: '', class: 'auth-logo', width: 142, height: 80 }),
      h('h1', {}, title), content));
}

// ---- Not connected / sign in / not an admin ------------------------------------------------

function showNotConnected() {
  fill(root, centreCard('Admin isn\'t connected yet',
    h('p', {}, 'The website is running on sample content. To use the admin area, your web helper needs to connect it to the club\'s Supabase database.'),
    h('ol', { class: 'steps' },
      h('li', {}, 'Follow the steps in README-SETUP.md (in the website\'s files).'),
      h('li', {}, 'Paste the Supabase address and public key into config.js.'),
      h('li', {}, 'Come back to this page and sign in with your email.')),
    h('a', { class: 'btn btn-outline', href: siteHome }, icon('globe'), 'View the website')));
}

function showLogin(message = '') {
  const status = h('div', { class: 'form-status', role: 'status', 'aria-live': 'polite' });
  const email = h('input', { id: 'login-email', type: 'email', name: 'email', autocomplete: 'email', required: true, spellcheck: 'false',
    value: localStorage.getItem('ccvc:admin:last-email') || null, 'aria-describedby': 'login-hint' });
  const submit = button('Email me a sign-in link', { type: 'submit', icon: 'mail', class: 'btn-block' });
  const form = h('form', { novalidate: true, class: 'login-form' },
    status,
    h('div', { class: 'field' },
      h('label', { for: 'login-email' }, 'Your email address'),
      h('p', { class: 'hint', id: 'login-hint' }, 'Use the email the committee added to the admin list.'),
      email),
    submit);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const value = email.value.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value)) {
      email.setAttribute('aria-invalid', 'true');
      showStatus(status, 'error', 'Please enter your full email address.');
      email.focus();
      return;
    }
    email.setAttribute('aria-invalid', 'false');
    submit.disabled = true;
    showStatus(status, 'info', 'Sending…');
    const { error } = await api.sb.auth.signInWithOtp({
      email: value,
      options: { emailRedirectTo: `${location.origin}${location.pathname}`, shouldCreateUser: true },
    });
    submit.disabled = false;
    if (error) {
      const m = error.message || '';
      showStatus(status, 'error',
        /admin list/i.test(m) ? 'That email isn\'t on the admin list. Ask a committee member who is an admin to add you (Site settings → Admins).'
          : /rate|seconds|too many/i.test(m) ? 'Too many sign-in emails were requested. Please wait a few minutes and try again.'
            : /fetch|network/i.test(m) ? 'Couldn\'t reach the server. Check your internet connection.'
              : `Couldn't send the email: ${m}`);
      return;
    }
    localStorage.setItem('ccvc:admin:last-email', value);
    showCheckEmail(value);
  });
  fill(root, centreCard('CCVC Admin',
    h('p', { class: 'lead' }, 'Sign in with your email - we\'ll send you a link. No password needed.'),
    form,
    h('p', { class: 'auth-foot' }, h('a', { href: siteHome }, '← Back to the website'))));
  if (message) showStatus(status, 'error', message);
  email.focus();
}

function showCheckEmail(address) {
  const again = button('Use a different email', { kind: 'outline', onClick: () => showLogin() });
  fill(root, centreCard('Check your email',
    h('p', { class: 'lead' }, 'We\'ve sent a sign-in link to ', h('strong', {}, address), '.'),
    h('ul', { class: 'tips' },
      h('li', {}, 'Open the email and tap "Log In" - you can open it on your phone or this computer.'),
      h('li', {}, 'The link works once and lasts one hour.'),
      h('li', {}, 'Nothing after a few minutes? Check your spam or junk folder.')),
    again));
  root.querySelector('h1').setAttribute('tabindex', '-1');
  root.querySelector('h1').focus();
}

function showNotAdmin() {
  fill(root, centreCard('Not an admin yet',
    h('p', {}, 'You\'re signed in as ', h('strong', {}, state.user.email), ', but that email isn\'t on the club\'s admin list.'),
    h('p', {}, 'Ask a committee member who is an admin to add you under Site settings → Admins, then sign in again.'),
    button('Sign out', { kind: 'outline', icon: 'log-out', onClick: () => api.sb.auth.signOut() })));
}

// ---- Signed-in shell ------------------------------------------------------------------------

function startShell() {
  const nav = h('nav', { class: 'admin-nav', id: 'admin-nav', 'aria-label': 'Admin' },
    MENU.map(({ group, items }) => h('div', { class: 'nav-group' },
      group ? h('h2', {}, group) : null,
      h('ul', { role: 'list' }, items.map((key) => {
        const r = ROUTES[key];
        return h('li', {}, h('a', { href: `#/${key}`, dataset: { route: key } },
          icon(r.icon), h('span', {}, r.label),
          r.badge ? h('span', { class: 'nav-badge', dataset: { badge: r.badge }, hidden: true }) : null));
      })))),
    h('div', { class: 'nav-foot' },
      h('a', { href: siteHome, target: '_blank', rel: 'noopener' }, icon('globe'), h('span', {}, 'View website'),
        h('span', { class: 'sr-only' }, ' (opens in a new tab)')),
      h('button', { type: 'button', onclick: signOut }, icon('log-out'), h('span', {}, 'Sign out')),
      h('p', { class: 'nav-user' }, 'Signed in as ', h('strong', {}, state.user.email))));

  const menuBtn = h('button', { type: 'button', class: 'menu-btn', 'aria-expanded': 'false', 'aria-controls': 'admin-nav' },
    icon('menu'), h('span', {}, 'Menu'));
  const setMenu = (open) => {
    menuBtn.setAttribute('aria-expanded', String(open));
    document.body.classList.toggle('nav-open', open);
  };
  menuBtn.addEventListener('click', () => setMenu(menuBtn.getAttribute('aria-expanded') !== 'true'));
  nav.addEventListener('click', (e) => { if (e.target.closest('a')) setMenu(false); });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && document.body.classList.contains('nav-open')) { setMenu(false); menuBtn.focus(); }
  });

  const publishArea = h('div', { class: 'publish-area' });
  const main = h('main', { class: 'admin-main', id: 'main', tabindex: '-1' });
  shell = { nav, main, publishArea };

  fill(root,
    h('a', { class: 'skip-link', href: '#main' }, 'Skip to content'),
    h('header', { class: 'admin-top' },
      menuBtn,
      h('a', { class: 'admin-brand', href: '#/' },
        h('img', { src: '../assets/img/ccvc-logo.png', alt: '', width: 71, height: 40 }),
        h('span', {}, 'CCVC Admin')),
      publishArea),
    h('div', { class: 'admin-layout' }, nav, main));
  root.removeAttribute('aria-busy');

  window.addEventListener('hashchange', route);
  window.addEventListener('beforeunload', (e) => {
    if (state.current?.handle?.isDirty?.()) e.preventDefault();
  });
  route();
  refreshSummary();
  setInterval(refreshSummary, 120_000);
}

async function signOut() {
  if (state.current?.handle?.isDirty?.() && !(await leaveConfirm())) return;
  await api.sb.auth.signOut();
}

const leaveConfirm = () => confirmDialog({
  title: 'Leave without saving?', message: 'You have changes on this screen that haven\'t been saved yet.',
  confirmLabel: 'Leave without saving', cancelLabel: 'Stay here',
});

// ---- Summary (badges + publish status) ---------------------------------------------------------

async function refreshSummary() {
  try { state.summary = await rpc('admin_summary'); } catch { return; }
  const s = state.summary;
  shell.nav.querySelectorAll('[data-badge]').forEach((b) => {
    const n = s[b.dataset.badge] || 0;
    b.hidden = !n;
    b.textContent = n;
    b.setAttribute('aria-label', `${n} new`);
  });
  renderPublish();
}

function renderPublish() {
  const s = state.summary || {};
  fill(shell.publishArea, s.unpublished
    ? [h('span', { class: 'publish-pill is-pending' }, icon('alert'), h('span', {}, 'Changes not live yet')),
       button('Publish', { kind: 'accent', small: true, icon: 'upload', onClick: publish })]
    : h('span', { class: 'publish-pill' }, icon('check'), h('span', {}, 'Website up to date')));
}

async function publish() {
  const done = await formDialog({
    title: 'Publish changes',
    subtitle: 'Everyone visiting the website will see your changes straight away.',
    fields: [{ name: 'note', label: 'What changed?', type: 'text', maxlength: 120,
      hint: 'A short note for the version history, e.g. "Updated the ticker".' }],
    saveLabel: 'Publish now',
    onSave: (v) => rpc('publish_site', { p_note: v.note || null }),
  });
  if (done !== null) {
    toast('Published! The website now shows your changes.');
    refreshSummary();
    window.dispatchEvent(new CustomEvent('ccvc:published'));
  }
}

// ---- Router ----------------------------------------------------------------------------

async function route() {
  const path = location.hash.replace(/^#\/?/, '');
  const [name = '', ...params] = path.split('/');
  const key = name in ROUTES ? name : '';
  const prev = state.current;
  if (prev && prev.path === path) return;
  if (prev?.handle?.isDirty?.()) {
    if (!(await leaveConfirm())) {
      history.replaceState(null, '', `#/${prev.path}`);
      return;
    }
  }
  prev?.handle?.destroy?.();
  const token = ++state.navToken;
  state.current = { path, handle: null };

  shell.nav.querySelectorAll('a[data-route]').forEach((a) => {
    if (a.dataset.route === key) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  });
  fill(shell.main, loading());
  const r = ROUTES[key];
  try {
    const screen = (await r.load()).default;
    if (token !== state.navToken) return;
    document.title = `${screen.title} · CCVC Admin`;
    shell.main.replaceChildren();
    const ctx = { user: state.user, params, refreshSummary, navigate: (p) => { location.hash = `#/${p}`; }, summary: () => state.summary };
    state.current.handle = (await screen.render(shell.main, ctx)) || null;
  } catch (e) {
    if (token !== state.navToken) return;
    console.error(e);
    fill(shell.main, errorBox(e.message || 'This screen couldn\'t be loaded.', () => { state.current = null; route(); }));
  }
  if (!state.firstRoute) (shell.main.querySelector('h1') || shell.main).focus();
  state.firstRoute = false;
}
