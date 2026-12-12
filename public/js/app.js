import * as S from '../shared/stats.js';
import * as Act from '../shared/activity.js';
import * as I from '../shared/insights.js';
import * as A from '../shared/assisted.js';
import * as R from '../shared/reminders.js';
import * as P from '../shared/permissions.js';
import { timeChart, heatmap, ring, movingAverage, showTooltip, hideTooltip } from './charts.js';
import { createSyncStore } from './sync.js';
import { normalizeServerUrl } from './config.js';
import * as Reminders from './reminders.js';
import * as AndroidPermissions from './permissions.js';

const HOME_VIEW_KEY = 'homeView';
function getSavedHomeView() {
  try {
    return localStorage.getItem(HOME_VIEW_KEY) === 'summary' ? 'summary' : 'categories';
  } catch {
    return 'categories';
  }
}
function saveHomeView(mode) {
  state.homeView = mode === 'summary' ? 'summary' : 'categories';
  try {
    localStorage.setItem(HOME_VIEW_KEY, state.homeView);
  } catch {
    /* storage full or unavailable: the preference just is not persisted */
  }
}

const CARD_STATES_KEY = 'collapsibleCards';
const DEFAULT_CARD_OPEN = {
  'sleep.dash.streaks': false,
  'sleep.dash.insights': false,
};
function loadCardStates() {
  try {
    const raw = localStorage.getItem(CARD_STATES_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}
function isCardOpen(id) {
  if (typeof state.cardOpen[id] === 'boolean') return state.cardOpen[id];
  return DEFAULT_CARD_OPEN[id] ?? true;
}
function setCardOpen(id, open) {
  state.cardOpen[id] = Boolean(open);
  try {
    localStorage.setItem(CARD_STATES_KEY, JSON.stringify(state.cardOpen));
  } catch {
    /* storage full or unavailable: the preference just is not persisted */
  }
}

const store = createSyncStore();
const state = {
  doc: null,
  settings: null,
  statsRange: '30',
  weeklySummaryMode: 'table',
  weeklySummaryMetric: 'score',
  homeView: getSavedHomeView(),
  cardOpen: loadCardStates(),
  activityWeekStart: null,
  activityCalYear: null,
  activityCalMonth: null,
  activityTrendsRange: '12w',
  expandedChart: null,
};
const main = document.getElementById('view');
const esc = (s) =>
  String(s ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
const todayKey = () => S.toKey(new Date());
const longDate = (k) =>
  S.fromKey(k).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
const shortDate = (k) =>
  S.fromKey(k).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });

const ICONS = {
  moon: '<path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/>',
  bed: '<path d="M2 4v16"/><path d="M2 8h18a2 2 0 0 1 2 2v10"/><path d="M2 17h20"/><path d="M6 8v9"/>',
  sunrise:
    '<path d="M12 2v8"/><path d="m4.93 10.93 1.41 1.41"/><path d="M2 18h2"/><path d="M20 18h2"/><path d="m19.07 10.93-1.41 1.41"/><path d="M22 22H2"/><path d="m8 6 4-4 4 4"/><path d="M16 18a4 4 0 0 0-8 0"/>',
  clock: '<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>',
  screen: '<rect width="14" height="20" x="5" y="2" rx="2"/><path d="M12 18h.01"/>',
  noScreen: '<rect width="14" height="20" x="5" y="2" rx="2"/><path d="M2 2l20 20"/>',
  outOfBed:
    '<circle cx="15" cy="4.5" r="2"/><path d="m10 10.5 3-2 3 2 2.5-1.5"/><path d="m13 8.5-1.5 5.5 3.5 2.5 1.5 4.5"/><path d="m11.5 14-3 3.5-2.5 1"/><path d="M4 9h3"/><path d="M3 13h3"/>',
  edit: '<path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/>',
  plus: '<path d="M12 5v14"/><path d="M5 12h14"/>',
  battery: '<rect width="16" height="10" x="2" y="7" rx="2"/><line x1="22" x2="22" y1="11" y2="13"/>',
  flame:
    '<path d="M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.38-.5-2-1-3-1.07-2.14-.22-4.05 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.15.43-2.29 1-3a2.5 2.5 0 0 0 2.5 2.5Z"/>',
  target: '<circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="2"/>',
  bulb: '<path d="M15 14c.2-1 .7-1.7 1.5-2.5 1-.9 1.5-2.2 1.5-3.5A6 6 0 0 0 6 8c0 1 .2 2.2 1.5 3.5.7.7 1.3 1.5 1.5 2.5"/><path d="M9 18h6"/><path d="M10 22h4"/>',
  calendar:
    '<rect width="18" height="18" x="3" y="4" rx="2"/><path d="M16 2v4"/><path d="M8 2v4"/><path d="M3 10h18"/>',
  star: '<polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  checkCircle: '<circle cx="12" cy="12" r="10"/><path d="m9 12 2 2 4-4"/>',
  alert:
    '<circle cx="12" cy="12" r="10"/><line x1="12" x2="12" y1="8" y2="12"/><line x1="12" x2="12.01" y1="16" y2="16"/>',
  save: '<path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2Z"/><polyline points="17 21 17 13 7 13 7 21"/><polyline points="7 3 7 8 15 8"/>',
  chart: '<path d="M3 3v18h18"/><path d="M18 17V9"/><path d="M13 17V5"/><path d="M8 17v-3"/>',
  history: '<path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/><path d="M12 7v5l4 2"/>',
  database:
    '<ellipse cx="12" cy="5" rx="9" ry="3"/><path d="M3 5v14a9 3 0 0 0 18 0V5"/><path d="M3 12a9 3 0 0 0 18 0"/>',
  download:
    '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" x2="12" y1="15" y2="3"/>',
  chevronDown: '<path d="m6 9 6 6 6-6"/>',
  chevronUp: '<path d="m18 15-6-6-6 6"/>',
  chevronRight: '<path d="m9 18 6-6-6-6"/>',
  sparkles:
    '<path d="M9.937 15.5A2 2 0 0 0 8.5 14.063l-6.135-1.582a.5.5 0 0 1 0-.962L8.5 9.936A2 2 0 0 0 9.937 8.5l1.582-6.135a.5.5 0 0 1 .963 0L14.063 8.5A2 2 0 0 0 15.5 9.937l6.135 1.581a.5.5 0 0 1 0 .964L15.5 14.063a2 2 0 0 0-1.437 1.437l-1.582 6.135a.5.5 0 0 1-.963 0z"/><path d="M20 3v4"/><path d="M22 5h-4"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2"/><path d="M12 20v2"/><path d="m4.93 4.93 1.41 1.41"/><path d="m17.66 17.66 1.41 1.41"/><path d="M2 12h2"/><path d="M20 12h2"/><path d="m6.34 17.66-1.41 1.41"/><path d="m19.07 4.93-1.41 1.41"/>',
  moonStars: '<path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/><path d="M19 3v4"/><path d="M21 5h-4"/>',
  maximize:
    '<polyline points="15 3 21 3 21 9"/><polyline points="9 21 3 21 3 15"/><line x1="21" x2="14" y1="3" y2="10"/><line x1="3" x2="10" y1="21" y2="14"/>',
  x: '<line x1="18" x2="6" y1="6" y2="18"/><line x1="6" x2="18" y1="6" y2="18"/>',
  bell: '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/>',
  settings:
    '<path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"/><circle cx="12" cy="12" r="3"/>',
  server:
    '<rect width="20" height="8" x="2" y="2" rx="2" ry="2"/><rect width="20" height="8" x="2" y="14" rx="2" ry="2"/><line x1="6" x2="6.01" y1="6" y2="6"/><line x1="6" x2="6.01" y1="18" y2="18"/>',
  smartphone: '<rect width="14" height="20" x="5" y="2" rx="2" ry="2"/><path d="M12 18h.01"/>',
  shieldCheck:
    '<path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"/><path d="m9 12 2 2 4-4"/>',
  user: '<path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>',
  arrowLeft: '<path d="m12 19-7-7 7-7"/><path d="M19 12H5"/>',
  trendUp: '<path d="M7 17 17 7"/><path d="M7 7h10v10"/>',
  trendDown: '<path d="m7 7 10 10"/><path d="M17 7v10H7"/>',
  trendFlat: '<path d="M5 12h14"/><path d="m12 5 7 7-7 7"/>',
  activity:
    '<circle cx="15.5" cy="4.5" r="2"/><path d="M6.5 11.5 9 9l4.5.5 2.5 2.5 3.5-1"/><path d="M13.5 9.5 10.5 14.5 15 16l-.5 5"/><path d="M10.5 14.5 7.5 18 4 17"/>',
  footprints:
    '<path d="M4 16v-2.38C4 11.5 2.97 10.5 3 8c.03-2.72 1.49-6 4.5-6C9.37 2 10 3.8 10 5.5c0 3.11-2 5.66-2 8.68V16a2 2 0 1 1-4 0Z"/><path d="M20 20v-2.38c0-2.12 1.03-3.12 1-5.62-.03-2.72-1.49-6-4.5-6C14.63 6 14 7.8 14 9.5c0 3.11 2 5.66 2 8.68V20a2 2 0 1 0 4 0Z"/><path d="M16 17h4"/><path d="M4 13h4"/>',
  trophy:
    '<path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6"/><path d="M18 9h1.5a2.5 2.5 0 0 0 0-5H18"/><path d="M4 22h16"/><path d="M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22"/><path d="M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22"/><path d="M18 2H6v7a6 6 0 0 0 12 0V2Z"/>',
  dashboard:
    '<rect width="7" height="9" x="3" y="3" rx="1"/><rect width="7" height="5" x="14" y="3" rx="1"/><rect width="7" height="9" x="14" y="12" rx="1"/><rect width="7" height="5" x="3" y="16" rx="1"/>',
  eye: '<path d="M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0"/><circle cx="12" cy="12" r="3"/>',
};
const ico = (name) => `<svg class="ico" viewBox="0 0 24 24" aria-hidden="true">${ICONS[name] || ''}</svg>`;

function collapsibleCardInnerHtml({
  id,
  titleHtml,
  label,
  summaryHtml = '',
  headExtraHtml = '',
  headClass = '',
  bodyHtml = '',
  bodyClass = '',
}) {
  const open = isCardOpen(id);
  const bodyId = `cbody-${id.replace(/[^a-z0-9_-]/gi, '-')}`;
  const actionLabel = `${open ? 'Collapse' : 'Expand'} ${label}`;
  return `
    <div class="card-head collapsible-head${headClass ? ` ${headClass}` : ''}">
      <div class="collapsible-head-main">
        <div class="collapsible-title">
          <h3>${titleHtml}</h3>
          ${summaryHtml ? `<span class="collapsible-summary"${open ? ' hidden' : ''}>${summaryHtml}</span>` : ''}
        </div>
        ${headExtraHtml ? `<div class="collapsible-head-extra"${open ? '' : ' hidden'}>${headExtraHtml}</div>` : ''}
      </div>
      <button type="button" class="collapse-chevron-btn" aria-expanded="${open}" aria-controls="${bodyId}" aria-label="${esc(actionLabel)}" title="${esc(actionLabel)}">${ico('chevronDown')}</button>
    </div>
    <div id="${bodyId}" class="collapsible-body${bodyClass ? ` ${bodyClass}` : ''}"${open ? '' : ' hidden'}>
      ${bodyHtml}
    </div>`;
}

function collapsibleCard({ id, tag = 'section', cardClass = '', cardId = '', ...rest }) {
  const open = isCardOpen(id);
  const cls = ['card', 'collapsible-card', cardClass, open ? '' : 'is-collapsed'].filter(Boolean).join(' ');
  return `<${tag}${cardId ? ` id="${esc(cardId)}"` : ''} class="${cls}" data-collapsible="${esc(id)}" data-collapsible-label="${esc(rest.label)}">${collapsibleCardInnerHtml({ id, ...rest })}</${tag}>`;
}

function wireCollapsibles(root = main, onExpandMap = {}) {
  const cards = root.matches?.('[data-collapsible]') ? [root] : [...root.querySelectorAll('[data-collapsible]')];

  for (const card of cards) {
    const id = card.dataset.collapsible;
    const label = card.dataset.collapsibleLabel || 'section';
    const head = card.querySelector(':scope > .collapsible-head');
    const body = card.querySelector(':scope > .collapsible-body');
    const btn = head?.querySelector('.collapse-chevron-btn');
    const summary = head?.querySelector('.collapsible-summary');
    const extra = head?.querySelector('.collapsible-head-extra');
    if (!head || !body || !btn) continue;

    const toggle = () => {
      const next = !isCardOpen(id);
      setCardOpen(id, next);
      hideTooltip();
      card.classList.toggle('is-collapsed', !next);
      body.hidden = !next;
      if (summary) summary.hidden = next;
      if (extra) extra.hidden = !next;
      btn.setAttribute('aria-expanded', String(next));
      const actionLabel = `${next ? 'Collapse' : 'Expand'} ${label}`;
      btn.setAttribute('aria-label', actionLabel);
      btn.setAttribute('title', actionLabel);
      if (next && typeof onExpandMap[id] === 'function') {
        onExpandMap[id](body, card);
      }
    };

    head.onclick = (ev) => {
      if (ev.target.closest('a, button:not(.collapse-chevron-btn), input, select, textarea, label, [role="tab"]')) {
        return;
      }
      toggle();
    };
  }
}

const METRICS = {
  sleepHours: { label: 'Sleep', icon: ico('bed'), fmt: S.formatHours, hint: 'last night' },
  bedtime: { label: 'Bedtime', icon: ico('moon'), fmt: S.formatBedtime },
  wake: { label: 'Wake-up', icon: ico('sunrise'), fmt: S.formatMinutes },
  outOfBed: { label: 'Out of bed', icon: ico('clock'), fmt: (v) => `${Math.round(v)} min` },
  screenInBed: { label: 'Screen in bed', icon: ico('noScreen'), fmt: (v) => `${Math.round(v)} min` },
  steps: { label: 'Steps', icon: ico('footprints'), fmt: Act.formatSteps },
};
const CHIP_ORDER = ['sleepHours', 'wake', 'outOfBed', 'bedtime', 'screenInBed'];
const GLANCE_ORDER = ['bedtime', 'screenInBed', 'sleepHours', 'wake', 'outOfBed'];
const STATUS_TEXT = { ideal: 'Ideal', goal: 'On goal', warning: 'Below goal', critical: 'Critical' };
const STATUS_COLOR = {
  perfect: 'var(--perfect)',
  ideal: 'var(--ideal)',
  goal: 'var(--goal)',
  warning: 'var(--warning)',
  critical: 'var(--critical)',
  severe: 'var(--severe)',
};

// ---------------- data ----------------

function syncAndroidRemindersSoon() {
  if (!state.doc || !state.settings || !Reminders.isAndroidRemindersSupported()) return;
  Reminders.syncAndroidReminders({ settings: state.settings, entries: state.doc.entries })
    .then((status) => {
      if (status) AndroidPermissions.setCachedPermissionsStatus(status);
    })
    .catch(() => {});
}

function refreshStateFromStore() {
  state.doc = store.doc;
  state.doc.entries ||= {};
  state.doc.settings ||= {};
  state.settings = S.mergeSettings(state.doc.settings);
  syncAndroidRemindersSoon();
}

async function load() {
  await store.init();
  refreshStateFromStore();
}

async function saveEntries(updatedEntriesByKey) {
  await store.commitEntries(updatedEntriesByKey);
  refreshStateFromStore();
}

async function saveSettings(sectionsPatch) {
  await store.commitSettings(sectionsPatch);
  refreshStateFromStore();
}

function updateSyncPill(info = store.getStatus()) {
  const pill = document.getElementById('sync-pill');
  if (!pill) return;
  const labelEl = pill.querySelector('.sync-label');
  let cls = 'sync-idle';
  let text = 'Synced';
  let title = 'Synced with server — click to sync now';

  if (info.status === 'syncing') {
    cls = 'sync-syncing';
    text = 'Syncing…';
    title = 'Synchronizing with server…';
  } else if (info.status === 'synced') {
    cls = 'sync-ok';
    text = info.pendingCount ? `Pending (${info.pendingCount})` : 'Synced';
    title = info.lastSyncedAt
      ? `Synced at ${new Date(info.lastSyncedAt).toLocaleTimeString()} (rev ${info.lastSyncedRev}) — click to sync`
      : 'Synced — click to sync now';
  } else if (info.status === 'offline') {
    cls = 'sync-offline';
    text = info.pendingCount ? `Offline (${info.pendingCount})` : 'Offline';
    title = info.pendingCount
      ? `Offline — ${info.pendingCount} change(s) queued locally and will sync automatically`
      : 'Offline — changes are saved locally and sync automatically when reconnected';
  } else if (info.status === 'auth-required') {
    cls = 'sync-warn';
    text = 'Token needed';
    title = 'Server requires an API token — click to configure in Settings';
  } else if (info.status === 'unconfigured') {
    cls = 'sync-warn';
    text = 'Connect server';
    title = 'Set your server URL in Settings → Backend connection';
  } else if (info.status === 'error') {
    cls = 'sync-err';
    text = info.pendingCount ? `Retry (${info.pendingCount})` : 'Sync error';
    title = info.lastError || 'Sync failed — click to retry';
  }

  pill.className = `sync-pill ${cls}`;
  pill.title = title;
  if (labelEl) labelEl.textContent = text;
}

function connectionBannerHtml() {
  const info = store.getStatus();
  if (info.status === 'unconfigured') {
    return `<div class="card sync-banner"><div><strong>Connect your Lifestyle Assistant server</strong><p class="muted small">You can log offline right now. Add your Tailscale server URL in <b>Settings → Backend connection</b> to sync with your other devices.</p></div><a class="btn primary" href="#/settings/backend">Configure server</a></div>`;
  }
  if (info.status === 'auth-required') {
    return `<div class="card sync-banner sync-banner-warn"><div><strong>API token required</strong><p class="muted small">Your server requires a Bearer token to sync. Enter your token in <b>Settings → Backend connection</b>.</p></div><a class="btn primary" href="#/settings/backend">Enter token</a></div>`;
  }
  return '';
}

const entries = () => state.doc.entries;
const isLogged = (key) => S.hasSleepData(entries()[key]);
const loggedKeys = () => Object.keys(entries()).filter(isLogged).sort();
const activityLoggedKeys = () => Act.activityLogKeys(entries());
const isValidDateKey = (k) => typeof k === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(k);
const dashboardHash = (key) => (!isValidDateKey(key) || key >= todayKey() ? '#/dashboard' : `#/dashboard/${key}`);
const activityOverviewHash = (key) =>
  !isValidDateKey(key) || key >= todayKey() ? '#/move/overview' : `#/move/overview/${key}`;
const context = (asOf = todayKey()) => I.buildContext(entries(), state.settings, asOf);

// ---------------- ui helpers ----------------

function toast(msg, kind = 'ok') {
  const t = document.createElement('div');
  t.className = `toast toast-${kind}`;
  t.innerHTML = msg;
  document.getElementById('toasts').appendChild(t);
  setTimeout(() => t.classList.add('show'), 10);
  setTimeout(() => {
    t.classList.remove('show');
    setTimeout(() => t.remove(), 300);
  }, 3500);
}

let activeStampModal = null;
let activeStampConfirm = null;
let sidebarOpen = false;

function syncModalScrollLock() {
  document.body.classList.toggle('modal-open', Boolean(state.expandedChart || activeStampModal || sidebarOpen));
}

function getSidebarEls() {
  return {
    sidebar: document.getElementById('app-sidebar'),
    backdrop: document.getElementById('sidebar-backdrop'),
    trigger: document.getElementById('sidebar-open'),
  };
}

function setSidebarOpen(next) {
  const { sidebar, backdrop, trigger } = getSidebarEls();
  if (!sidebar || !backdrop) return;
  sidebarOpen = Boolean(next);
  sidebar.classList.remove('is-dragging');
  backdrop.classList.remove('is-dragging');
  sidebar.style.transform = '';
  backdrop.style.opacity = '';
  sidebar.classList.toggle('is-open', sidebarOpen);
  sidebar.setAttribute('aria-hidden', String(!sidebarOpen));
  backdrop.hidden = !sidebarOpen;
  if (sidebarOpen) {
    requestAnimationFrame(() => backdrop.classList.add('is-open'));
  } else {
    backdrop.classList.remove('is-open');
  }
  if (trigger) trigger.setAttribute('aria-expanded', String(sidebarOpen));
  syncModalScrollLock();
}

function closeSidebar() {
  if (!sidebarOpen) {
    const { sidebar, backdrop } = getSidebarEls();
    sidebar?.classList.remove('is-dragging', 'is-open');
    if (sidebar) sidebar.style.transform = '';
    if (backdrop) {
      backdrop.classList.remove('is-dragging', 'is-open');
      backdrop.style.opacity = '';
      backdrop.hidden = true;
    }
    return;
  }
  setSidebarOpen(false);
}

function updateSidebarActive(view) {
  const activeKey =
    view === 'home'
      ? 'home'
      : view === 'move' || view === 'activity'
        ? 'move'
        : view === 'profile'
          ? 'profile'
          : view === 'data'
            ? 'data'
            : view === 'settings'
              ? 'settings'
              : 'sleep';
  document.querySelectorAll('#app-sidebar [data-sidebar-route]').forEach((a) => {
    a.classList.toggle('active', a.dataset.sidebarRoute === activeKey);
  });
}

function hasScrolledHorizontalAncestor(target) {
  let el = target instanceof Element ? target : null;
  while (el && el !== document.body) {
    if (el.scrollWidth > el.clientWidth + 2 && el.scrollLeft > 0) {
      return true;
    }
    el = el.parentElement;
  }
  return false;
}

function setupSidebar() {
  const { sidebar, backdrop, trigger } = getSidebarEls();
  if (!sidebar || !backdrop) return;

  trigger?.addEventListener('click', () => setSidebarOpen(!sidebarOpen));
  document.getElementById('sidebar-close')?.addEventListener('click', closeSidebar);
  backdrop.addEventListener('click', closeSidebar);
  sidebar.querySelectorAll('a, [data-sidebar-close]').forEach((el) => {
    el.addEventListener('click', () => closeSidebar());
  });

  // Left-edge swipe-to-open and swipe-left-to-close for touch / tablet devices
  const EDGE_ZONE_PX = 56;
  const LOCK_PX = 10;
  let gesture = null;

  const resetGesture = () => {
    if (!gesture) return;
    const { wasDragging } = gesture;
    gesture = null;
    if (wasDragging) {
      sidebar.classList.remove('is-dragging');
      backdrop.classList.remove('is-dragging');
      sidebar.style.transform = '';
      backdrop.style.opacity = '';
    }
  };

  window.addEventListener(
    'touchstart',
    (ev) => {
      if (ev.touches.length !== 1) {
        resetGesture();
        return;
      }
      if (state.expandedChart || activeStampModal || activeStampConfirm) return;
      const t = ev.touches[0];
      if (!sidebarOpen) {
        if (t.clientX > EDGE_ZONE_PX) return;
        if (hasScrolledHorizontalAncestor(ev.target)) return;
        gesture = {
          mode: 'open',
          startX: t.clientX,
          startY: t.clientY,
          lastX: t.clientX,
          startTime: performance.now(),
          locked: false,
          wasDragging: false,
          width: sidebar.getBoundingClientRect().width || 290,
        };
      } else {
        gesture = {
          mode: 'close',
          startX: t.clientX,
          startY: t.clientY,
          lastX: t.clientX,
          startTime: performance.now(),
          locked: false,
          wasDragging: false,
          width: sidebar.getBoundingClientRect().width || 290,
        };
      }
    },
    { passive: true },
  );

  window.addEventListener(
    'touchmove',
    (ev) => {
      if (!gesture || ev.touches.length !== 1) return;
      const t = ev.touches[0];
      const dx = t.clientX - gesture.startX;
      const dy = t.clientY - gesture.startY;
      gesture.lastX = t.clientX;

      if (!gesture.locked) {
        if (Math.hypot(dx, dy) < LOCK_PX) return;
        const isHorizontal = Math.abs(dx) > Math.abs(dy) * 1.15;
        const rightDir = gesture.mode === 'open' ? dx > 0 : dx < 0;
        if (!isHorizontal || !rightDir) {
          gesture = null;
          return;
        }
        gesture.locked = true;
        gesture.wasDragging = true;
        sidebar.classList.add('is-dragging');
        backdrop.classList.add('is-dragging');
        backdrop.hidden = false;
      }

      ev.preventDefault();
      const w = gesture.width;
      const progress =
        gesture.mode === 'open' ? Math.max(0, Math.min(1, dx / w)) : Math.max(0, Math.min(1, 1 + dx / w));
      const offsetX = (progress - 1) * w;
      sidebar.style.transform = `translate3d(${offsetX.toFixed(1)}px, 0, 0)`;
      backdrop.style.opacity = String(progress.toFixed(3));
    },
    { passive: false },
  );

  const finishGesture = () => {
    if (!gesture) return;
    const g = gesture;
    gesture = null;
    if (!g.wasDragging) return;
    const dx = g.lastX - g.startX;
    const elapsed = Math.max(1, performance.now() - g.startTime);
    const vx = dx / elapsed;
    const shouldOpen =
      g.mode === 'open' ? dx > g.width * 0.28 || vx > 0.35 : !(Math.abs(dx) > g.width * 0.26 || vx < -0.35);
    setSidebarOpen(shouldOpen);
  };

  window.addEventListener('touchend', finishGesture, { passive: true });
  window.addEventListener(
    'touchcancel',
    () => {
      if (!gesture) return;
      const shouldStayOpen = sidebarOpen;
      resetGesture();
      setSidebarOpen(shouldStayOpen);
    },
    { passive: true },
  );
}

function closeStampConfirm() {
  if (!activeStampConfirm) return;
  const { el, hideTimer, removeTimer } = activeStampConfirm;
  clearTimeout(hideTimer);
  clearTimeout(removeTimer);
  activeStampConfirm = null;
  el.remove();
}

function showStampConfirm({ mode, time, detailHtml = '', durationMs = 1800 }) {
  closeStampConfirm();
  const meta =
    mode === 'wake'
      ? { icon: 'sun', title: 'Wake-up registered', sub: "You're all set — good morning!" }
      : mode === 'outOfBed'
        ? { icon: 'outOfBed', title: 'Out of bed registered', sub: "You're all set — have a great day!" }
        : { icon: 'moonStars', title: 'Bedtime registered', sub: "You're all set — sleep well!" };

  const el = document.createElement('div');
  el.id = 'stamp-confirm';
  el.className = 'stamp-confirm';
  el.setAttribute('role', 'status');
  el.setAttribute('aria-live', 'polite');
  el.style.setProperty('--confirm-duration', `${durationMs}ms`);
  el.innerHTML = `
    <div class="stamp-confirm-card stamp-confirm-${esc(mode)}">
      <div class="stamp-confirm-badge">
        ${ico(meta.icon)}
        <span class="stamp-confirm-check" aria-hidden="true">${ico('check')}</span>
      </div>
      <h2 class="stamp-confirm-title">${esc(meta.title)}</h2>
      <div class="stamp-confirm-time">${esc(time)}</div>
      ${detailHtml ? `<div class="stamp-confirm-detail">${detailHtml}</div>` : ''}
      <p class="stamp-confirm-sub">${esc(meta.sub)}</p>
      <div class="stamp-confirm-timer" aria-hidden="true"><span></span></div>
    </div>`;
  document.body.appendChild(el);

  const dismiss = () => {
    if (!activeStampConfirm || activeStampConfirm.el !== el) return;
    clearTimeout(activeStampConfirm.hideTimer);
    el.classList.remove('show');
    el.classList.add('hide');
    activeStampConfirm.removeTimer = setTimeout(() => {
      if (activeStampConfirm?.el === el) activeStampConfirm = null;
      el.remove();
    }, 260);
  };

  el.onclick = dismiss;
  const hideTimer = setTimeout(dismiss, durationMs);
  activeStampConfirm = { el, hideTimer, removeTimer: null };
  requestAnimationFrame(() => requestAnimationFrame(() => el.classList.add('show')));
}

function closeStampModal({ cancelled = true } = {}) {
  if (!activeStampModal) return;
  const { el, onCancel } = activeStampModal;
  activeStampModal = null;
  el.remove();
  syncModalScrollLock();
  if (cancelled && onCancel) onCancel();
}

function openSleepScreenModal({ time, startWithDefer = false, onComplete, onCancel }) {
  closeStampModal({ cancelled: false });
  const modal = document.createElement('div');
  modal.id = 'stamp-modal';
  modal.className = 'stamp-modal';
  modal.setAttribute('role', 'dialog');
  modal.setAttribute('aria-modal', 'true');
  modal.setAttribute('aria-labelledby', 'stamp-modal-title');
  document.body.appendChild(modal);

  let step = startWithDefer ? 'defer' : 'choice';
  let delayMin = 0;
  let selectedTime = time;
  let busy = false;
  activeStampModal = { el: modal, onCancel };
  syncModalScrollLock();

  const submitAnswer = async ({ screenInBedMin = null, screenInBedPending = false } = {}) => {
    if (busy) return;
    busy = true;
    modal.querySelectorAll('button, input').forEach((n) => {
      n.disabled = true;
    });
    try {
      const ok = await onComplete({
        time: selectedTime,
        delayMin,
        screenInBedMin,
        screenInBedPending,
      });
      if (ok !== false) {
        closeStampModal({ cancelled: false });
      } else {
        busy = false;
        modal.querySelectorAll('button, input').forEach((n) => {
          n.disabled = false;
        });
      }
    } catch (err) {
      busy = false;
      modal.querySelectorAll('button, input').forEach((n) => {
        n.disabled = false;
      });
      toast(`Could not save: ${esc(err.message)}`, 'error');
    }
  };

  const render = () => {
    const isDeferred = delayMin > 0;
    const pillHtml =
      step === 'defer'
        ? `${ico('clock')} Deferred bedtime · Now ${esc(time)}`
        : `${ico('moonStars')} Bedtime · ${esc(selectedTime)}${isDeferred ? ` (+${delayMin}m)` : ''}`;

    let bodyHtml;
    if (step === 'defer') {
      const deferChoices = [5, 10, 15]
        .map((m) => {
          const target = A.addMinutesToTime(time, m) || time;
          return `<button type="button" class="stamp-defer-btn" data-delay="${m}"><strong>+${m} min</strong><small>at ${esc(target)}</small></button>`;
        })
        .join('');
      bodyHtml = `
        <div class="stamp-modal-head">
          <h2 id="stamp-modal-title">In how many minutes are you going to sleep?</h2>
          <p>Your bedtime will be registered automatically for that time.</p>
        </div>
        <div class="stamp-defer-grid">${deferChoices}</div>
        <button type="button" class="stamp-now-btn" id="stamp-defer-now">
          <span class="stamp-now-btn-main">${ico('moonStars')} I am going to sleep right now</span>
          <span class="stamp-now-btn-time">at ${esc(time)}</span>
        </button>`;
    } else if (step === 'choice') {
      bodyHtml = `
        <div class="stamp-modal-head">
          <h2 id="stamp-modal-title">${isDeferred ? 'Will you use a screen in bed?' : 'Did you use a screen in bed?'}</h2>
          <p>Phone, tablet, or laptop before going to sleep.</p>
        </div>
        <div class="stamp-yn-grid">
          <button type="button" class="stamp-yn-btn stamp-yn-no" id="stamp-ans-no">
            <span class="stamp-yn-ico">${ico('noScreen')}</span>
            <span><strong>No</strong><br><small>No screen · 0 min</small></span>
          </button>
          <button type="button" class="stamp-yn-btn stamp-yn-yes" id="stamp-ans-yes">
            <span class="stamp-yn-ico">${ico('screen')}</span>
            <span><strong>Yes</strong><br><small>Set duration</small></span>
          </button>
        </div>
        <div class="stamp-modal-foot${startWithDefer ? '' : ' is-single'}">
          ${startWithDefer ? '<button type="button" class="stamp-foot-link" id="stamp-back">← Back</button>' : ''}
          <button type="button" class="stamp-foot-link" id="stamp-skip">Skip — just log bedtime</button>
        </div>`;
    } else {
      bodyHtml = `
        <div class="stamp-modal-head">
          <h2 id="stamp-modal-title">${isDeferred ? 'How long will you use a screen?' : 'How long did you use a screen?'}</h2>
          <p>Tap a duration, enter exact minutes, or decide tomorrow morning.</p>
        </div>
        <div class="stamp-duration-grid">
          ${[15, 30, 45, 60, 90, 120].map((m) => `<button type="button" class="stamp-dur-btn" data-min="${m}">${m} min</button>`).join('')}
        </div>
        <form id="stamp-custom-form" class="stamp-custom-form" autocomplete="off">
          <label for="stamp-custom-min">Or enter exact minutes</label>
          <div class="stamp-custom-row">
            <input type="number" id="stamp-custom-min" min="0" step="1" inputmode="numeric" placeholder="e.g. 25" required>
            <button type="submit" class="btn primary">${ico('check')} Confirm</button>
          </div>
        </form>
        <button type="button" class="stamp-idk-btn" id="stamp-idk">
          ${ico('clock')}
          <span class="stamp-idk-text">
            <span>I don't know yet</span>
            <small>Ask me tomorrow morning</small>
          </span>
        </button>
        <div class="stamp-modal-foot">
          <button type="button" class="stamp-foot-link" id="stamp-back">← Back</button>
          <button type="button" class="stamp-foot-link" id="stamp-skip">Skip — just log bedtime</button>
        </div>`;
    }

    modal.innerHTML = `
      <div class="stamp-modal-panel">
        <div class="stamp-modal-top">
          <span class="stamp-time-pill">${pillHtml}</span>
          <button type="button" class="stamp-modal-close" id="stamp-modal-close" aria-label="Cancel">${ico('x')}</button>
        </div>
        ${bodyHtml}
      </div>`;

    document.getElementById('stamp-modal-close').onclick = () => closeStampModal({ cancelled: true });
    const skipBtn = document.getElementById('stamp-skip');
    if (skipBtn) skipBtn.onclick = () => submitAnswer({ screenInBedMin: null, screenInBedPending: false });

    if (step === 'defer') {
      modal.querySelectorAll('.stamp-defer-btn').forEach((btn) => {
        btn.onclick = () => {
          delayMin = Number(btn.dataset.delay);
          selectedTime = A.addMinutesToTime(time, delayMin) || time;
          step = 'choice';
          render();
        };
      });
      document.getElementById('stamp-defer-now').onclick = () => {
        delayMin = 0;
        selectedTime = time;
        step = 'choice';
        render();
      };
    } else if (step === 'choice') {
      const backBtn = document.getElementById('stamp-back');
      if (backBtn) {
        backBtn.onclick = () => {
          step = 'defer';
          render();
        };
      }
      document.getElementById('stamp-ans-no').onclick = () =>
        submitAnswer({ screenInBedMin: 0, screenInBedPending: false });
      document.getElementById('stamp-ans-yes').onclick = () => {
        step = 'duration';
        render();
      };
    } else {
      document.getElementById('stamp-back').onclick = () => {
        step = 'choice';
        render();
      };
      document.getElementById('stamp-idk').onclick = () =>
        submitAnswer({ screenInBedMin: null, screenInBedPending: true });
      modal.querySelectorAll('.stamp-dur-btn').forEach((btn) => {
        btn.onclick = () => submitAnswer({ screenInBedMin: Number(btn.dataset.min), screenInBedPending: false });
      });
      const customForm = document.getElementById('stamp-custom-form');
      const customInput = document.getElementById('stamp-custom-min');
      customForm.onsubmit = (ev) => {
        ev.preventDefault();
        const raw = customInput.value.trim();
        const val = Number(raw);
        if (raw === '' || Number.isNaN(val) || val < 0) {
          customInput.focus();
          return;
        }
        submitAnswer({ screenInBedMin: Math.round(val), screenInBedPending: false });
      };
    }
  };

  modal.onclick = (ev) => {
    if (ev.target === modal && !busy) closeStampModal({ cancelled: true });
  };
  render();
}

function objectiveText(metric) {
  const t = S.tiers(state.settings.objectives, metric);
  if (!t) return '';
  const f = METRICS[metric]?.fmt || String;
  const op = t.lowerIsBetter ? '≤' : '≥';
  return `Ideal ${op} ${f(t.ideal)} · Goal ${op} ${f(t.goal)} · Critical ${f(t.critical)}`;
}

function scoreStatus(s) {
  if (s == null) return null;
  if (s >= 100) return 'perfect';
  if (s >= 85) return 'ideal';
  if (s >= 70) return 'goal';
  if (s >= 50) return 'warning';
  if (s >= 25) return 'critical';
  return 'severe';
}

function scoreColor(s) {
  const st = scoreStatus(s);
  return st ? STATUS_COLOR[st] : 'var(--muted)';
}

function spreadMarkers(markers) {
  const items = markers.map((m, idx) => ({
    ...m,
    idx,
    pct: +(Math.max(0, Math.min(1, m.progress)) * 100).toFixed(1),
    dx: 0,
  }));
  const groups = new Map();
  for (const item of items) {
    const bucket = Math.round(item.pct * 2);
    if (!groups.has(bucket)) groups.set(bucket, []);
    groups.get(bucket).push(item);
  }
  const step = 4;
  for (const group of groups.values()) {
    const n = group.length;
    if (n <= 1) continue;
    const pct = group[0].pct;
    group.forEach((item, i) => {
      if (pct >= 96) item.dx = -(n - 1 - i) * step;
      else if (pct <= 4) item.dx = i * step;
      else item.dx = (i - (n - 1) / 2) * step;
    });
  }
  return items;
}

function progressBar(p, color = 'var(--accent)', markers = []) {
  const pct = +(Math.max(0, Math.min(1, p)) * 100).toFixed(1);
  if (!markers.length) {
    return `<div class="bar"><div style="width:${pct}%;background:${color}"></div></div>`;
  }
  const dots = spreadMarkers(markers)
    .map((m, i) => {
      const left = m.dx ? `calc(${m.pct}% + ${m.dx}px)` : `${m.pct}%`;
      const attrs = m.key
        ? ` data-day="${esc(m.key)}" data-metric="${esc(m.metric || '')}" title="" tabindex="0" role="button" aria-label="${esc(m.title || m.key)}"`
        : m.title
          ? ` title="${esc(m.title)}"`
          : '';
      return `<span class="bar-marker" style="left:${left};--marker-color:${m.color};z-index:${i + 1}"${attrs}></span>`;
    })
    .join('');
  return `<div class="bar has-markers"><div class="bar-track"><div class="bar-fill" style="width:${pct}%;background:${color}"></div></div>${dots}</div>`;
}

// ---------------- landing page (categories) ----------------

const TREND_META = {
  up: { icon: 'trendUp', label: 'Trending up' },
  down: { icon: 'trendDown', label: 'Trending down' },
  flat: { icon: 'trendFlat', label: 'Stable' },
};

function scoreTrendTitle(trend, today) {
  if (!trend?.direction) return '';
  const dayLabel =
    trend.lastKey === today ? 'today' : trend.lastKey === S.addDays(today, -1) ? 'yesterday' : shortDate(trend.lastKey);
  const delta = trend.delta ?? 0;
  const roundedDelta = Math.abs(delta) < 0.05 ? '0.0' : `${delta > 0 ? '+' : ''}${delta.toFixed(1)}`;
  if (trend.direction === 'up') return `Improved due to ${dayLabel} (${roundedDelta} pts)`;
  if (trend.direction === 'down') return `Decreased due to ${dayLabel} (${roundedDelta} pts)`;
  return `Stable despite ${dayLabel} (${roundedDelta} pts)`;
}

const SLEEP_HEATMAP_LEGEND =
  '<span class="legend"><i class="hm-0"></i>&lt;25 <i class="hm-1"></i>25+ <i class="hm-2"></i>50+ <i class="hm-3"></i>70+ <i class="hm-4"></i>85+ <i class="hm-5"></i>100</span>';
const ACTIVITY_HEATMAP_LEGEND =
  '<span class="legend"><i class="act-hm-0"></i>Sedentary <i class="act-hm-1"></i>Light <i class="act-hm-2"></i>Moderate <i class="act-hm-3"></i>Goal <i class="act-hm-4"></i>Peak</span>';
const ACTIVITY_LEVEL_COLORS = ['var(--act-0)', 'var(--act-1)', 'var(--act-2)', 'var(--act-3)', 'var(--act-stretch)'];
const activityHeatClass = (level) => (level == null ? 'hm-empty' : `act-hm-${Math.max(0, Math.min(4, level))}`);

function renderSleepHeatmap(container, { endDate = todayKey(), selectedKey = null } = {}) {
  if (!container) return;
  const e = entries();
  const hmKeys = S.dateRange(S.addDays(endDate, -364), endDate);
  heatmap(container, {
    keys: hmKeys,
    values: Object.fromEntries(
      hmKeys.map((k) => [k, S.hasSleepData(e[k]) ? (S.dayScore(e, k, state.settings)?.score ?? -1) : null]),
    ),
    label: (v) => (v === -1 ? 'Logged (no score)' : `Score: <b>${v}</b>`),
    selectedKey,
    onClick: (k) => {
      location.hash = dashboardHash(k);
    },
  });
}

function renderActivityHeatmap(container, { endDate = todayKey(), selectedKey = null } = {}) {
  if (!container) return;
  const e = entries();
  const obj = Act.activityObjectives(state.settings);
  const hmKeys = S.dateRange(S.addDays(endDate, -364), endDate);
  heatmap(container, {
    keys: hmKeys,
    values: Object.fromEntries(hmKeys.map((k) => [k, Act.stepIntensityLevel(Act.daySteps(e, k), obj)])),
    classFor: activityHeatClass,
    label: (level, k) => {
      const st = Act.daySteps(e, k);
      const status = Act.stepStatus(st, obj);
      const dist = obj.showDistance && st != null ? ` · ~${Act.formatDistance(st, obj)}` : '';
      return `<b>${Act.formatSteps(st)}</b> steps${dist}${status ? `<br><span class="tt-muted">${Act.STEP_STATUS_LABELS[status]}</span>` : ''}`;
    },
    selectedKey,
    onClick: (k) => {
      location.hash = activityOverviewHash(k);
    },
  });
}

// Add future categories (and their landing-page summaries) here as they are implemented.
const CATEGORIES = [
  {
    id: 'sleep',
    name: 'Sleep',
    icon: 'moon',
    route: '#/dashboard',
    metrics: () => {
      const ctx = context();
      const today = todayKey();
      const score = ctx.scores[today];
      const trend = S.recentScoreTrend(entries(), state.settings, today);
      return [
        { label: 'Score', value: score == null ? '—' : `${score}` },
        {
          label: '14-day avg',
          value: trend.average == null ? '—' : `${Math.round(trend.average)}`,
          trend: trend.direction
            ? {
                direction: trend.direction,
                title: scoreTrendTitle(trend, today),
              }
            : null,
        },
      ];
    },
    summary: {
      subtitle: 'Sleep score – last 12 months',
      legendHtml: SLEEP_HEATMAP_LEGEND,
      render: (container) => renderSleepHeatmap(container),
    },
  },
  {
    id: 'activity',
    name: 'Move',
    icon: 'activity',
    route: '#/move/overview',
    metrics: () => {
      const today = todayKey();
      const obj = Act.activityObjectives(state.settings);
      const todaySteps = Act.daySteps(entries(), today);
      const week = Act.weekSummary(entries(), S.weekStart(today), state.settings, today);
      const paceTrend =
        week.loggedDays > 0
          ? week.weeklyGoalMet || week.paceDelta >= 500
            ? {
                direction: 'up',
                title: week.weeklyGoalMet
                  ? `Weekly goal reached (${Act.formatSteps(week.totalSteps)} steps)`
                  : `${Act.formatSteps(week.paceDelta)} steps ahead of weekly pace`,
              }
            : week.paceDelta > -1500
              ? {
                  direction: 'flat',
                  title: `On pace (${week.activeDays}/${obj.activeDaysPerWeek} active days this week)`,
                }
              : null
          : null;
      return [
        { label: 'Today', value: todaySteps == null ? '—' : Act.formatSteps(todaySteps) },
        {
          label: 'This week',
          value: `${Act.formatCompactSteps(week.totalSteps)} / ${Act.formatCompactSteps(obj.weeklySteps)}`,
          trend: paceTrend,
        },
      ];
    },
    summary: {
      subtitle: 'Daily steps – last 12 months',
      legendHtml: ACTIVITY_HEATMAP_LEGEND,
      render: (container) => renderActivityHeatmap(container),
    },
  },
];

function categoryCard(cat) {
  const metrics = cat.metrics
    ? `<div class="cat-metrics">${cat
        .metrics()
        .map((m) => {
          const meta = m.trend && TREND_META[m.trend.direction];
          const tip = meta ? m.trend.title || meta.label : '';
          const arrow = meta
            ? `<span class="cat-trend cat-trend-${esc(m.trend.direction)}" title="${esc(tip)}" aria-label="${esc(tip)}">${ico(meta.icon)}</span>`
            : '';
          return `<div class="cat-metric"><span>${esc(m.label)}</span><b>${esc(m.value)}${arrow}</b></div>`;
        })
        .join('')}</div>`
    : '';
  return `<a href="${cat.route}" class="cat-card cat-${cat.id}" data-category="${cat.id}">
    <div class="cat-head">
      <span class="cat-icon">${ico(cat.icon)}</span>
      <h3>${esc(cat.name)}</h3>
    </div>
    ${metrics}
  </a>`;
}

function summaryCard(cat) {
  const hasSummary = Boolean(cat.summary?.render);
  return `<article class="card summary-card summary-${cat.id}" data-summary="${cat.id}">
    <a href="${cat.route}" class="summary-head">
      <div class="summary-title">
        <span class="summary-icon">${ico(cat.icon)}</span>
        <div class="summary-title-text">
          <h3>${esc(cat.name)}</h3>
          ${cat.summary?.subtitle ? `<span class="summary-sub">${esc(cat.summary.subtitle)}</span>` : ''}
        </div>
      </div>
      <span class="summary-open"><span>Open</span>${ico('chevronRight')}</span>
    </a>
    ${
      hasSummary
        ? `
    <div class="summary-body">
      ${cat.summary.legendHtml ? `<div class="summary-legend">${cat.summary.legendHtml}</div>` : ''}
      <div id="home-summary-${cat.id}" class="scroll-x"></div>
    </div>`
        : ''
    }
  </article>`;
}

function renderHome() {
  hideTooltip();
  const today = todayKey();
  const name = state.settings.profile.name;
  const hour = new Date().getHours();
  const greet = I.homeGreeting(hour, name);
  const isSummary = state.homeView === 'summary';

  main.innerHTML = `
  ${connectionBannerHtml()}
  <section class="hero home-hero">
    <h1>${esc(greet)}</h1>
    <p class="muted">${longDate(today)}</p>
  </section>

  <section>
    <div class="section-head home-section-head">
      <h2>${isSummary ? 'Summary' : 'Categories'}</h2>
      <div class="seg ranges home-view-toggle" role="tablist" aria-label="Landing page view">
        <button type="button" role="tab" aria-selected="${!isSummary}" class="${!isSummary ? 'active' : ''}" data-home-view="categories">Categories</button>
        <button type="button" role="tab" aria-selected="${isSummary}" class="${isSummary ? 'active' : ''}" data-home-view="summary">Summary</button>
      </div>
    </div>
    ${
      isSummary
        ? `<div class="summary-stack">${CATEGORIES.map(summaryCard).join('')}</div>`
        : `<div class="category-grid">${CATEGORIES.map(categoryCard).join('')}</div>`
    }
  </section>`;

  main.querySelectorAll('[data-home-view]').forEach((btn) => {
    btn.onclick = () => {
      const next = btn.dataset.homeView;
      if (next === state.homeView) return;
      saveHomeView(next);
      renderHome();
    };
  });

  if (isSummary) {
    for (const cat of CATEGORIES) {
      if (cat.summary?.render) {
        cat.summary.render(document.getElementById(`home-summary-${cat.id}`));
      }
    }
  }
}

// ---------------- dashboard ----------------

function renderDashboard(dateKey) {
  const today = todayKey();
  const viewDate = isValidDateKey(dateKey) && dateKey < today ? dateKey : today;
  const isPastDay = viewDate !== today;
  const e = S.entriesUpTo(entries(), viewDate);
  const ctx = I.buildContext(e, state.settings, viewDate);
  const hasDayData = S.hasSleepData(e[viewDate]) || S.hasNightLog(e, viewDate);
  const hasGlanceData = S.hasNightLog(e, viewDate) || Boolean(e[S.addDays(viewDate, -1)]?.screenInBedPending);
  const glanceKey = hasGlanceData ? viewDate : null;
  const dayScoreVal = ctx.scores[viewDate];
  const focus = I.weeklyFocus(e, state.settings, viewDate);
  const ins = I.insights(e, state.settings, viewDate);
  const obj = state.settings.objectives;
  const recent14Keys = S.dateRange(S.addDays(viewDate, -13), viewDate);
  const recent14 = S.periodSummary(e, recent14Keys, state.settings);
  const usualSleep = recent14.sleepHours;
  const usualSleepStatus = S.tierStatus(usualSleep, S.tiers(obj, 'sleepHours'));
  const usualWake = recent14.wake;
  const usualWakeStatus = S.tierStatus(usualWake, S.tiers(obj, 'wake'));
  const wakeGoal = S.tiers(obj, 'wake').goal;
  const recentDebt = S.sleepDebtSeries(
    e,
    S.dateRange(S.addDays(viewDate, -14), S.addDays(viewDate, -1)),
    obj.sleepNeed ?? 7,
  );
  const trackedNights = recentDebt.filter((d) => d.hours != null).length;
  const debt = trackedNights ? recentDebt.at(-1).debt : null;
  const weekStartKey = S.weekStart(viewDate);
  const weekKeys = S.dateRange(weekStartKey, viewDate);
  const week = S.periodSummary(e, weekKeys, state.settings);
  const name = state.settings.profile.name;
  const now = new Date();
  const hour = now.getHours();
  const nowHHMM = `${String(hour).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  const greet = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
  const quickAction = isPastDay ? null : A.quickStampAction(e, { today, hour, time: nowHHMM });
  const quickIcon = quickAction?.mode === 'wake' ? 'sun' : quickAction?.mode === 'outOfBed' ? 'outOfBed' : 'moonStars';

  const yesterday = S.addDays(today, -1);
  const prevDay = S.addDays(viewDate, -1);
  const nextDay = S.addDays(viewDate, 1);
  const pastHeading =
    viewDate === yesterday
      ? 'Yesterday'
      : viewDate === S.addDays(today, -2)
        ? 'Day before yesterday'
        : shortDate(viewDate);
  const pastMessage = hasDayData
    ? 'You are viewing a previously logged day — statistics below are calculated as of this date. You can still edit or use assisted fill to update it.'
    : 'You are viewing a past day (not logged yet) — statistics below are calculated as of this date. You can still edit or use assisted fill to fill it in.';
  const scoreCardTitle = !isPastDay
    ? "Today's sleep score"
    : viewDate === yesterday
      ? "Yesterday's sleep score"
      : `${shortDate(viewDate)} score`;
  const glanceTitle = !isPastDay
    ? 'Today at a glance'
    : viewDate === yesterday
      ? 'Yesterday at a glance'
      : `${shortDate(viewDate)} at a glance`;
  const glanceHeaderLink = `<a href="#/log/${viewDate}" class="small glance-link">${hasGlanceData ? 'Edit log →' : isPastDay ? 'Log day →' : 'Log today →'}</a>`;
  const weekCardTitle = isPastDay ? `Week of ${shortDate(weekStartKey)}` : 'This week';
  const hmEndDate = viewDate >= S.addDays(today, -364) ? today : viewDate;
  const hmTitle =
    hmEndDate === today ? 'Sleep score – last 12 months' : `Sleep score – 12 months to ${shortDate(hmEndDate)}`;

  const heroHtml = isPastDay
    ? `<section class="hero hero-past">
      <div class="hero-main">
        <div class="hero-past-bar">
          <span class="hero-past-badge">${ico('history')} ${hasDayData ? 'Previously logged day' : 'Past day'}</span>
          <div class="hero-day-nav">
            <a class="btn hero-ghost btn-sm" href="${dashboardHash(prevDay)}" title="Previous day" aria-label="Previous day">←</a>
            <input type="date" id="dash-date-pick" class="hero-date-input" value="${viewDate}" max="${today}" aria-label="Choose dashboard date">
            <a class="btn hero-ghost btn-sm" href="${dashboardHash(nextDay)}" title="${nextDay === today ? 'Back to today' : 'Next day'}" aria-label="Next day">→</a>
          </div>
        </div>
        <h1>${esc(pastHeading)}</h1>
        <p class="muted">${longDate(viewDate)}</p>
        <p class="motivation">${pastMessage}</p>
        <div class="hero-actions">
          <a class="btn primary big" href="#/assist/${viewDate}">${ico('sparkles')} Assisted fill</a>
          <a class="btn hero-ghost big" href="#/log/${viewDate}">${hasDayData ? `${ico('edit')} Edit this day` : `${ico('plus')} Full form`}</a>
          <a class="btn hero-ghost big" href="#/dashboard">${ico('arrowLeft')} Back to today</a>
        </div>
      </div>
    </section>`
    : `<section class="hero hero-sleep${quickAction ? ' hero-split' : ''}">
      <div class="hero-main">
        <h1>${greet}${name ? `, ${esc(name)}` : ''}</h1>
        <p class="muted">${longDate(today)}</p>
        <p class="motivation">${I.motivationMessage(ctx)}</p>
        <div class="hero-actions">
          <a class="btn primary big" href="#/assist">${ico('sparkles')} Assisted fill</a>
          <a class="btn hero-ghost big" href="#/log/${today}">${isLogged(today) ? `${ico('edit')} Edit today` : `${ico('plus')} Full form`}</a>
        </div>
      </div>
      ${
        quickAction
          ? `
      <div class="hero-quick">
        <button type="button" id="quick-stamp" class="quick-stamp quick-stamp-${quickAction.mode}">
          <span class="quick-stamp-ico">${ico(quickIcon)}</span>
          <span class="quick-stamp-text">
            <strong>${esc(quickAction.label)}</strong>
            <small>${esc(quickAction.sub)}</small>
          </span>
        </button>
      </div>`
          : ''
      }
    </section>`;

  const metricsSummary =
    [
      dayScoreVal != null ? `Score <b>${dayScoreVal}</b>` : null,
      usualSleep != null ? `Sleep <b>${S.formatHours(usualSleep)}</b>` : null,
      debt != null ? `Debt <b>${debt < 0 ? S.formatHours(debt) : '0h'}</b>` : null,
      usualWake != null ? `Wake <b>${S.formatMinutes(usualWake)}</b>` : null,
    ]
      .filter(Boolean)
      .join(' · ') || 'No recent data';
  const glanceMetrics = glanceKey ? S.dayMetrics(e, glanceKey) : null;
  const glanceSummary = glanceKey
    ? [
        glanceMetrics?.sleepHours != null ? `<b>${S.formatHours(glanceMetrics.sleepHours)}</b>` : null,
        glanceMetrics?.bedtime != null ? `Bed ${S.formatBedtime(glanceMetrics.bedtime)}` : null,
        glanceMetrics?.wake != null ? `Wake ${S.formatMinutes(glanceMetrics.wake)}` : null,
      ]
        .filter(Boolean)
        .join(' · ') || 'Partial log'
    : 'Not logged yet';
  const weekLoggedPill = `<span class="pill week-logged${weekKeys.length && week.logged >= weekKeys.length ? ' is-complete' : ''}">${ico('edit')} ${week.logged}/${weekKeys.length} ${weekKeys.length === 1 ? 'day' : 'days'} logged${weekKeys.length && week.logged >= weekKeys.length ? ` ${ico('check')}` : ''}</span>`;
  const weekSummary = `${week.logged}/${weekKeys.length} ${weekKeys.length === 1 ? 'day' : 'days'} logged${week.score != null ? ` · avg <b>${Math.round(week.score)}</b>` : ''}`;
  const hmSummary = recent14.score != null ? `14-day avg <b>${Math.round(recent14.score)}</b>` : 'Last 12 months';
  const streaksSummary = `Sleep goal: <b>${ctx.streaks.sleep.current}</b> ${ctx.streaks.sleep.current === 1 ? 'night' : 'nights'} · best ${ctx.streaks.sleep.best}`;
  const insightsSummary = [
    focus ? `Focus: ${esc(focus.label)}` : null,
    ins.length ? `${ins.length} ${ins.length === 1 ? 'insight' : 'insights'}` : null,
  ]
    .filter(Boolean)
    .join(' · ');

  main.innerHTML = `
  ${connectionBannerHtml()}
  ${heroHtml}

  ${collapsibleCard({
    id: 'sleep.dash.metrics',
    cardClass: 'kpi-group-card',
    titleHtml: `${ico('dashboard')} Key metrics`,
    label: 'Key metrics',
    summaryHtml: metricsSummary,
    bodyHtml: `
      <div class="grid cards4 kpi-subgrid">
        <div class="kpi-tile">
          <h4>${esc(scoreCardTitle)}</h4>
          ${ring((dayScoreVal ?? 0) / 100, { label: dayScoreVal ?? '—', sub: dayScoreVal == null ? 'not logged' : '/ 100', color: scoreColor(dayScoreVal) })}
        </div>
        <div class="kpi-tile">
          <h4>Usual sleep time</h4>
          <div class="big-number" style="color:${usualSleepStatus ? STATUS_COLOR[usualSleepStatus] : 'var(--muted)'}">${ico('bed')} ${S.formatHours(usualSleep)}</div>
          <p class="small muted">${usualSleep == null ? 'no nights tracked in the last 14 days' : `${STATUS_TEXT[usualSleepStatus]} · 14-day avg · goal ${S.formatHours(obj.sleepHours.goal)}`}</p>
        </div>
        <div class="kpi-tile">
          <h4>Sleep debt</h4>
          <div class="big-number" style="color:${debt == null ? 'var(--muted)' : debt <= -5 ? STATUS_COLOR.critical : debt < 0 ? STATUS_COLOR.warning : STATUS_COLOR.ideal}">${ico('battery')} ${debt == null ? '—' : debt < 0 ? S.formatHours(debt) : '0h'}</div>
          <p class="small muted">${debt == null ? 'no nights tracked in the last 2 weeks' : `last 14 nights · need ${obj.sleepNeed ?? 7}h/night`}</p>
        </div>
        <div class="kpi-tile">
          <h4>Usual wake-up time</h4>
          <div class="big-number" style="color:${usualWakeStatus ? STATUS_COLOR[usualWakeStatus] : 'var(--muted)'}">${ico('sunrise')} ${S.formatMinutes(usualWake)}</div>
          <p class="small muted">${usualWake == null ? 'no wake-ups tracked in the last 14 days' : `${STATUS_TEXT[usualWakeStatus]} · 14-day avg · goal ≤ ${S.formatMinutes(wakeGoal)}`}</p>
        </div>
      </div>`,
  })}

  <section class="grid cards2">
    ${collapsibleCard({
      id: 'sleep.dash.glance',
      tag: 'div',
      cardClass: 'glance-card',
      titleHtml: `${ico('eye')} ${esc(glanceTitle)}`,
      label: glanceTitle,
      summaryHtml: glanceSummary,
      headExtraHtml: glanceHeaderLink,
      bodyHtml: glanceKey
        ? glance(glanceKey, e)
        : `<div class="glance-empty">
            <span class="glance-empty-ico">${ico('moon')}</span>
            <p class="glance-empty-title">No sleep data logged for ${isPastDay ? (viewDate === yesterday ? 'yesterday' : shortDate(viewDate)) : 'today'} yet</p>
            <p class="muted small">${
              isPastDay
                ? `Log that night’s sleep to see its breakdown.${ctx.lastLogged ? ` Latest logged day before this: <a href="${dashboardHash(ctx.lastLogged)}">${shortDate(ctx.lastLogged)}</a>.` : ''}`
                : 'Record last night’s bedtime and this morning’s wake-up to see today’s breakdown.'
            }</p>
            <div class="glance-empty-actions">
              <a class="btn btn-sm primary" href="#/assist${isPastDay ? `/${viewDate}` : ''}">${ico('sparkles')} Assisted fill</a>
              <a class="btn btn-sm" href="#/log/${viewDate}">${ico('plus')} Full form</a>
            </div>
          </div>`,
    })}
    ${collapsibleCard({
      id: 'sleep.dash.week',
      tag: 'div',
      cardClass: 'week-card',
      titleHtml: `${ico('target')} ${esc(weekCardTitle)}`,
      label: weekCardTitle,
      summaryHtml: weekSummary,
      headExtraHtml: weekLoggedPill,
      bodyHtml: weeklyObjectives(week, weekKeys, e),
    })}
  </section>

  ${collapsibleCard({
    id: 'sleep.dash.heatmap',
    titleHtml: `${ico('calendar')} ${esc(hmTitle)}`,
    label: hmTitle,
    summaryHtml: hmSummary,
    headExtraHtml: SLEEP_HEATMAP_LEGEND,
    bodyHtml: '<div id="hm" class="scroll-x"></div>',
  })}

  ${collapsibleCard({
    id: 'sleep.dash.streaks',
    titleHtml: `${ico('flame')} Streaks`,
    label: 'Streaks',
    summaryHtml: streaksSummary,
    bodyHtml: streakList(ctx),
  })}

  ${collapsibleCard({
    id: 'sleep.dash.insights',
    titleHtml: `${ico('bulb')} Insights`,
    label: 'Insights',
    summaryHtml: insightsSummary,
    bodyHtml: `
      ${focus ? `<div class="focus"><b>Focus of the week: ${esc(focus.label)}</b> <span class="muted">(avg ${focus.score}/100)</span><p>${esc(focus.tip)}</p></div>` : ''}
      ${ins.length ? `<ul class="insights">${ins.map((i) => `<li class="${i.good ? 'good' : 'bad'}">${i.good ? '▲' : '▼'} ${esc(i.text)}</li>`).join('')}</ul>` : !focus ? '<p class="muted">Keep logging for a couple of weeks to unlock personalised insights.</p>' : ''}`,
  })}`;

  const dashDatePick = document.getElementById('dash-date-pick');
  if (dashDatePick) {
    dashDatePick.onchange = (ev) => {
      if (ev.target.value) location.hash = dashboardHash(ev.target.value);
    };
  }

  const drawHeatmap = () =>
    renderSleepHeatmap(document.getElementById('hm'), { endDate: hmEndDate, selectedKey: isPastDay ? viewDate : null });
  wireCollapsibles(main, {
    'sleep.dash.heatmap': drawHeatmap,
  });

  const quickBtn = document.getElementById('quick-stamp');
  if (quickBtn && quickAction) {
    const getLiveTime = () => {
      const clickNow = new Date();
      return `${String(clickNow.getHours()).padStart(2, '0')}:${String(clickNow.getMinutes()).padStart(2, '0')}`;
    };

    const commitQuickStamp = async (liveAction, extra = null, { delayMin = 0 } = {}) => {
      const { key: targetKey, entry: updatedEntry } = A.applyQuickStamp(entries(), liveAction, extra);
      await saveEntries({ [targetKey]: updatedEntry });
      closeStampModal({ cancelled: false });
      renderDashboard();
      let detailHtml = '';
      if (liveAction.mode === 'outOfBed') {
        const wakeMin = S.toMinutes(updatedEntry.wake);
        const outMin = S.toMinutes(updatedEntry.outOfBed);
        if (wakeMin != null && outMin != null) {
          const diff = outMin - wakeMin;
          if (diff === 0) detailHtml = `${ico('clock')} Right out of bed`;
          else if (diff > 0 && diff < 360) detailHtml = `${ico('clock')} ${diff} min after wake-up`;
        }
      } else if (liveAction.mode === 'sleep') {
        const parts = [];
        if (delayMin > 0) parts.push(`${ico('clock')} In ${delayMin} min`);
        if (extra?.screenInBedMin === 0) parts.push(`${ico('noScreen')} No screen in bed`);
        else if (extra?.screenInBedMin > 0) parts.push(`${ico('screen')} Screen: ${extra.screenInBedMin} min`);
        else if (extra?.screenInBedPending) parts.push(`${ico('screen')} Screen time: ask tomorrow`);
        detailHtml = parts.join(' · ');
      }
      showStampConfirm({ mode: liveAction.mode, time: liveAction.time, detailHtml });
    };

    const openSleepFlow = ({ startWithDefer = false } = {}) => {
      quickBtn.disabled = true;
      const clickTime = getLiveTime();
      openSleepScreenModal({
        time: clickTime,
        startWithDefer,
        onComplete: async ({ time: chosenTime, delayMin, screenInBedMin, screenInBedPending }) => {
          const liveAction = { ...quickAction, time: chosenTime };
          const extra =
            screenInBedMin != null ? { screenInBedMin } : screenInBedPending ? { screenInBedPending: true } : null;
          await commitQuickStamp(liveAction, extra, { delayMin });
          return true;
        },
        onCancel: () => {
          quickBtn.disabled = false;
        },
      });
    };

    let longPressTriggered = false;
    if (quickAction.mode === 'sleep') {
      const HOLD_MS = 480;
      quickBtn.style.setProperty('--hold-ms', `${HOLD_MS}ms`);
      let holdTimer = null;
      let startX = 0;
      let startY = 0;
      let activePointerId = null;

      const clearHold = () => {
        if (holdTimer) {
          clearTimeout(holdTimer);
          holdTimer = null;
        }
        activePointerId = null;
        quickBtn.classList.remove('is-holding');
      };

      quickBtn.addEventListener('pointerdown', (ev) => {
        if (quickBtn.disabled) return;
        if (ev.pointerType === 'mouse' && ev.button !== 0) return;
        longPressTriggered = false;
        activePointerId = ev.pointerId;
        startX = ev.clientX;
        startY = ev.clientY;
        quickBtn.classList.add('is-holding');
        holdTimer = setTimeout(() => {
          clearHold();
          longPressTriggered = true;
          navigator.vibrate?.(20);
          openSleepFlow({ startWithDefer: true });
        }, HOLD_MS);
      });
      quickBtn.addEventListener('pointermove', (ev) => {
        if (activePointerId !== ev.pointerId || !holdTimer) return;
        if (Math.hypot(ev.clientX - startX, ev.clientY - startY) > 12) clearHold();
      });
      quickBtn.addEventListener('pointerup', clearHold);
      quickBtn.addEventListener('pointercancel', clearHold);
      quickBtn.addEventListener('pointerleave', clearHold);
      quickBtn.addEventListener('contextmenu', (ev) => ev.preventDefault());
    }

    quickBtn.onclick = async () => {
      if (longPressTriggered) {
        longPressTriggered = false;
        return;
      }
      if (quickAction.mode === 'sleep') {
        openSleepFlow({ startWithDefer: false });
        return;
      }
      quickBtn.disabled = true;
      const liveAction = { ...quickAction, time: getLiveTime() };
      try {
        await commitQuickStamp(liveAction);
      } catch (err) {
        quickBtn.disabled = false;
        toast(`Could not save: ${esc(err.message)}`, 'error');
      }
    };
  }

  const weekCard = main.querySelector('.week-card');
  if (weekCard) {
    const openMarker = (el) => {
      const rect = el.getBoundingClientRect();
      showTooltip(
        dayMarkerTooltip(el.dataset.day, el.dataset.metric, e, viewDate),
        rect.left + rect.width / 2,
        rect.top,
        { centered: true, flipBelowY: rect.bottom },
      );
    };
    weekCard.querySelectorAll('.bar-marker[data-day]').forEach((el) => {
      el.addEventListener('mouseenter', () => openMarker(el));
      el.addEventListener('focus', () => openMarker(el));
      el.addEventListener('mouseleave', hideTooltip);
      el.addEventListener('blur', hideTooltip);
      el.addEventListener('click', (ev) => {
        ev.stopPropagation();
        hideTooltip();
        location.hash = dashboardHash(el.dataset.day);
      });
      el.addEventListener('keydown', (ev) => {
        if (ev.key === 'Enter' || ev.key === ' ') {
          ev.preventDefault();
          hideTooltip();
          location.hash = dashboardHash(el.dataset.day);
        }
      });
    });
  }

  if (isCardOpen('sleep.dash.heatmap')) {
    drawHeatmap();
  }
}

function scoreLabel(s, hasData = true) {
  if (s == null) return hasData ? 'Partial log' : 'Not logged yet';
  if (s >= 100) return 'Perfect night';
  if (s >= 85) return 'Ideal sleep';
  if (s >= 70) return 'On goal';
  if (s >= 50) return 'Below goal';
  if (s >= 25) return 'Needs attention';
  return 'Rough night';
}

function glance(key, all = entries()) {
  const prevKey = S.addDays(key, -1);
  const prev = all[prevKey] || {};
  const e = all[key] || {};
  const m = S.nightMetrics(all, key);
  const o = state.settings.objectives;
  const s = S.dayScore(all, key, state.settings);
  const loggedCount = GLANCE_ORDER.filter((k) => m[k] != null).length;
  const isToday = key === todayKey();
  const nightHint = isToday ? 'last night' : 'night before';
  const glanceHints = {
    bedtime: nightHint,
    screenInBed: nightHint,
    sleepHours: isToday ? 'last night' : 'overnight',
  };

  const tags = [];
  if (e.disrupted != null) {
    const lost = e.disrupted && e.disruptedMin > 0 ? ` (−${Math.round(e.disruptedMin)}m)` : '';
    tags.push(
      `<span class="pill ${e.disrupted ? 'pill-off' : 'pill-on'}">${e.disrupted ? `${ico('alert')} Disrupted night${lost}` : `${ico('checkCircle')} Undisturbed night`}</span>`,
    );
  }
  const napMin = S.napMinutes(e);
  if (napMin > 0) {
    tags.push(`<span class="pill">${ico('moon')} Nap ${Math.round(napMin)} min</span>`);
  }

  const rows = GLANCE_ORDER.map((metric) => {
    const def = METRICS[metric];
    const t = S.tiers(o, metric);
    const val = m[metric];
    const st = S.tierStatus(val, t);
    const goalOp = t.lowerIsBetter ? '≤' : '≥';
    const subParts = [];
    if (glanceHints[metric]) subParts.push(glanceHints[metric]);
    subParts.push(`goal ${goalOp} ${def.fmt(t.goal)}`);
    const isPendingScreen = metric === 'screenInBed' && val == null && Boolean(prev.screenInBedPending);
    return `<div class="glance-row ${st ? `st-${st}` : 'st-none'}" title="${esc(objectiveText(metric))}">
      <span class="glance-ico">${def.icon}</span>
      <div class="glance-info">
        <span class="glance-name">${def.label}</span>
        <span class="glance-sub">${subParts.join(' · ')}</span>
      </div>
      <div class="glance-right">
        <b class="glance-val">${val == null ? '—' : def.fmt(val)}</b>
        <span class="glance-badge${isPendingScreen ? ' is-pending' : ''}">${st ? STATUS_TEXT[st] : isPendingScreen ? 'To fill' : 'No data'}</span>
      </div>
    </div>`;
  }).join('');

  const notes = [prev.screenNote, e.sleepNote].filter(Boolean);
  const hasAnyGlanceData = loggedCount > 0 || tags.length > 0 || notes.length > 0 || Boolean(prev.screenInBedPending);

  return `
    <div class="glance-hero">
      <div class="glance-ring">${ring((s?.score ?? 0) / 100, { size: 76, stroke: 7, label: s?.score ?? '—', sub: 'score', color: scoreColor(s?.score) })}</div>
      <div class="glance-summary">
        <div class="glance-headline" style="color:${scoreColor(s?.score)}">${scoreLabel(s?.score, hasAnyGlanceData)}</div>
        <div class="glance-meta muted small">${loggedCount === GLANCE_ORDER.length ? `All ${GLANCE_ORDER.length} metrics logged` : `${loggedCount} of ${GLANCE_ORDER.length} metrics logged`}</div>
        ${tags.length ? `<div class="glance-tags">${tags.join('')}</div>` : ''}
      </div>
    </div>
    <div class="glance-list">${rows}</div>
    ${notes.length ? `<div class="glance-notes">${ico('edit')} <span>${esc(notes.join(' · '))}</span></div>` : ''}`;
}

function weekRow({ icon, label, value, target, progress, color, status, check, title, markers = [] }) {
  return `<div class="week-row ${status ? `st-${status}` : 'st-none'}"${title ? ` title="${esc(title)}"` : ''}>
    <span class="week-ico">${icon}</span>
    <div class="week-body">
      <div class="week-top">
        <span class="week-name">${label}</span>
        <span class="week-val"><b>${value}</b><span class="week-target"> / ${target}</span>${check || ''}</span>
      </div>
      ${progressBar(progress, color, markers)}
    </div>
  </div>`;
}

function metricBarState(val, t) {
  const st = S.tierStatus(val, t);
  const sc = S.tierScore(val, t);
  const progress = sc == null ? 0 : Math.max(0.04, sc / 100);
  const status = sc != null && sc < 25 ? 'severe' : st;
  const color = status ? STATUS_COLOR[status] : 'var(--accent)';
  return { st, sc, progress, status, color };
}

function dayMarkerTooltip(key, activeMetric, all = entries(), viewDate = todayKey()) {
  const e = all[key] || {};
  const m = S.dayMetrics(all, key);
  const o = state.settings.objectives;
  const sc = S.dayScore(all, key, state.settings)?.score ?? null;
  const today = todayKey();
  const rel =
    key === today
      ? ' · Today'
      : key === S.addDays(today, -1)
        ? ' · Yesterday'
        : viewDate !== today && key === viewDate
          ? ' · Selected day'
          : '';

  const metricRows = CHIP_ORDER.map((metric) => {
    const def = METRICS[metric];
    const val = m[metric];
    const dotColor = val == null ? 'rgba(255,255,255,.28)' : metricBarState(val, S.tiers(o, metric)).color;
    const active = metric === activeMetric ? ' is-active' : '';
    return `<div class="tt-row${active}">
      <span class="tt-label"><span class="dot" style="background:${dotColor}"></span>${def.label}</span>
      <b>${val == null ? '—' : def.fmt(val)}</b>
    </div>`;
  }).join('');

  const tags = [];
  if (e.disrupted === true) {
    const lost = e.disruptedMin > 0 ? ` (−${Math.round(e.disruptedMin)}m)` : '';
    tags.push(`<span class="tt-tag tt-tag-bad">Disrupted${lost}</span>`);
  }
  const napMin = S.napMinutes(e);
  if (napMin > 0) tags.push(`<span class="tt-tag">Nap ${Math.round(napMin)}m</span>`);

  const notes = [e.sleepNote, e.screenNote].filter(Boolean);
  const scoreHtml =
    sc == null
      ? '<span class="tt-score tt-muted">No score</span>'
      : `<span class="tt-score${activeMetric === 'score' ? ' is-active' : ''}" style="color:${scoreColor(sc)}">${Math.round(sc)}<small>/100</small></span>`;

  return `<div class="tt-day">
    <div class="tt-head"><span class="tt-date">${shortDate(key)}<span class="tt-rel">${rel}</span></span>${scoreHtml}</div>
    <div class="tt-list">${metricRows}</div>
    ${tags.length ? `<div class="tt-tags">${tags.join('')}</div>` : ''}
    ${notes.length ? `<div class="tt-notes">${esc(notes.join(' · '))}</div>` : ''}
    <div class="tt-hint">${key === viewDate ? 'Currently viewing this day' : 'Click to view day'}</div>
  </div>`;
}

function weeklyObjectives(week, weekKeys, e = entries()) {
  const o = state.settings.objectives;
  const daily = weekKeys.map((k) => ({
    key: k,
    label: shortDate(k),
    metrics: S.dayMetrics(e, k),
    score: S.dayScore(e, k, state.settings)?.score ?? null,
  }));

  const rows = CHIP_ORDER.map((metric) => {
    const def = METRICS[metric];
    const t = S.tiers(o, metric);
    const val = week[metric];
    const { st, progress, status, color } = metricBarState(val, t);
    const met = st === 'ideal' || st === 'goal';
    const goalText = `${t.lowerIsBetter ? '≤ ' : '≥ '}${def.fmt(t.goal)}`;
    const check = met ? ` <span class="t-${st}">${ico('check')}</span>` : '';
    const markers = daily
      .filter((d) => d.metrics[metric] != null)
      .map((d) => {
        const v = d.metrics[metric];
        const m = metricBarState(v, t);
        return { key: d.key, metric, progress: m.progress, color: m.color, title: `${d.label}: ${def.fmt(v)}` };
      });
    return weekRow({
      icon: def.icon,
      label: `Avg ${def.label.toLowerCase()}`,
      value: val == null ? '—' : def.fmt(val),
      target: goalText,
      progress,
      color,
      status,
      check,
      title: objectiveText(metric),
      markers,
    });
  });

  if (week.score != null) {
    const scoreProgress = (s) => Math.max(0.04, Math.min(1, s / 70));
    const scoreP = scoreProgress(week.score);
    const scoreCheckClass = week.score >= 100 ? 't-perfect' : 't-ideal';
    const scoreMarkers = daily
      .filter((d) => d.score != null)
      .map((d) => ({
        key: d.key,
        metric: 'score',
        progress: scoreProgress(d.score),
        color: scoreColor(d.score),
        title: `${d.label}: ${Math.round(d.score)} / 100`,
      }));
    rows.push(
      weekRow({
        icon: ico('star'),
        label: 'Avg sleep score',
        value: String(Math.round(week.score)),
        target: '70',
        progress: scoreP,
        color: scoreColor(week.score),
        status: scoreStatus(week.score),
        check: week.score >= 70 ? ` <span class="${scoreCheckClass}">${ico('check')}</span>` : '',
        markers: scoreMarkers,
      }),
    );
  }

  const disruptedLogged = weekKeys.some((k) => e[k]?.disrupted != null);
  const napMin = weekKeys.reduce((sum, k) => sum + (S.napMinutes(e[k]) || 0), 0);
  const pills = [];
  if (disruptedLogged) {
    pills.push(
      week.disruptedNights
        ? `<span class="pill pill-off">${ico('alert')} ${week.disruptedNights} disrupted ${week.disruptedNights === 1 ? 'night' : 'nights'}</span>`
        : `<span class="pill pill-on">${ico('checkCircle')} No disrupted nights</span>`,
    );
  }
  if (napMin > 0) {
    pills.push(`<span class="pill">${ico('moon')} Naps ${Math.round(napMin)} min</span>`);
  }

  return `<div class="week-list">${rows.join('')}</div>${pills.length ? `<div class="glance-extra">${pills.join('')}</div>` : ''}`;
}

function streakList(ctx) {
  const st = ctx.streaks;
  const rows = [
    [ico('bed'), 'Sleep goal reached', st.sleep],
    [ico('moon'), 'In bed on time', st.bedtime],
    [ico('noScreen'), 'No screens in bed', st.noScreen],
    [ico('edit'), 'Logging', st.logging],
  ];
  const max = Math.max(7, ...rows.map((r) => r[2]?.best || 0));
  return `<div class="streaks">${rows
    .map(
      ([i, l, s]) => `<div class="streak-row"><span>${i} ${esc(l)}</span>
    <span class="streak-val">${s.current ? `${ico('flame')} <b>${s.current}</b>` : '<span class="muted">0</span>'} <span class="muted small">best ${s.best}</span></span>
    ${progressBar(s.current / max, s.current && s.current >= s.best ? STATUS_COLOR.ideal : 'var(--accent)')}</div>`,
    )
    .join('')}</div>`;
}

// ---------------- daily log ----------------

function renderLog(key) {
  if (!key || !/^\d{4}-\d{2}-\d{2}$/.test(key)) key = todayKey();
  const prev = S.addDays(key, -1),
    next = S.addDays(key, 1);
  const prevEntry = entries()[prev] || {};
  const e = entries()[key] || {};
  const vp = (k) => esc(prevEntry[k] ?? '');
  const v = (k) => esc(e[k] ?? '');
  const today = todayKey();
  const isToday = key === today;
  const dayHeading = isToday
    ? 'Today'
    : key === S.addDays(today, -1)
      ? 'Yesterday'
      : key === S.addDays(today, -2)
        ? 'Day before yesterday'
        : shortDate(key);
  const logged = S.hasNightLog(entries(), key) || isLogged(key);

  main.innerHTML = `
  <div class="log-head">
    <a class="btn" href="#/log/${prev}" title="Previous day">←</a>
    <div class="log-title"><h1>${dayHeading}</h1><input type="date" id="pick" value="${key}" max="${today}"></div>
    <a class="btn ${key >= today ? 'disabled' : ''}" href="#/log/${next}" title="Next day">→</a>
  </div>
  <p class="muted center">${longDate(key)} ${logged ? '· <span class="saved-tag">saved</span>' : '· not logged yet'} · <a href="#/assist/${key}" class="assist-inline-link">${ico('sparkles')} Assisted fill</a> · <a href="${dashboardHash(key)}" class="assist-inline-link">View on dashboard</a></p>

  <form id="log" class="log-grid" autocomplete="off">
    <fieldset class="card">
      <legend>${ico('moon')} ${isToday ? 'Yesterday night' : `Night of ${shortDate(prev)}`}</legend>
      <label>Went to sleep at <small class="muted">(${isToday ? 'last night' : shortDate(prev)} – after midnight is fine)</small><input type="time" name="prevBedtime" value="${vp('bedtime')}"></label>
      <label>Screen in bed (minutes)${prevEntry.screenInBedPending && prevEntry.screenInBedMin == null ? `<span class="pill-pending">${ico('clock')} Pending from last night</span>` : ''}<input type="number" min="0" step="5" name="prevScreenInBedMin" value="${vp('screenInBedMin')}"></label>
      <div class="quick" data-target="prevScreenInBedMin">${[0, 15, 30, 60, 90].map((m) => `<button type="button" data-v="${m}">${m ? `${m}m` : 'None'}</button>`).join('')}</div>
      <label>Screen note<input name="prevScreenNote" value="${vp('screenNote')}" placeholder="e.g. tablet, phone"></label>
    </fieldset>

    <fieldset class="card">
      <legend>${ico('sunrise')} ${isToday ? 'This morning' : `Morning of ${shortDate(key)}`}</legend>
      <label>Woke up at<input type="time" name="wake" value="${v('wake')}"></label>
      <label>Got out of bed at<input type="time" name="outOfBed" value="${v('outOfBed')}"></label>
      <div class="field"><span>Was the night disrupted?</span>
        <div class="seg">${radio('disrupted', 'no', 'No', e.disrupted === false)}${radio('disrupted', 'yes', 'Yes', e.disrupted === true)}</div></div>
      <div id="disrupted-min-wrap" ${e.disrupted === true ? '' : 'hidden'}>
        <label>Sleep lost (minutes)<input type="number" min="0" step="5" name="disruptedMin" value="${esc(e.disruptedMin ?? 0)}"></label>
        <div class="quick" data-target="disruptedMin">${[0, 15, 30, 45, 60, 90].map((m) => `<button type="button" data-v="${m}">${m ? `${m}m` : 'None'}</button>`).join('')}</div>
      </div>
      <label>Sleep note<input name="sleepNote" value="${v('sleepNote')}" placeholder="e.g. woken up by noise"></label>
      <label>Nap (minutes)<input type="number" step="5" min="0" name="napMin" value="${esc(S.napMinutes(e) ?? 0)}"></label>
      <div class="quick" data-target="napMin">${[0, 15, 30, 45, 60].map((m) => `<button type="button" data-v="${m}">${m ? `${m}m` : 'None'}</button>`).join('')}</div>
    </fieldset>

    <fieldset class="card log-tonight">
      <legend>${ico('moon')} ${isToday ? 'This night' : `Night of ${shortDate(key)}`}</legend>
      <p class="log-box-note">${isToday ? "Counts toward tomorrow's sleep score (not today's)." : `Counts toward ${shortDate(next)}'s sleep score.`}</p>
      <label>Went to sleep at <small class="muted">(${isToday ? 'tonight' : shortDate(key)} – after midnight is fine)</small><input type="time" name="tonightBedtime" value="${v('bedtime')}"></label>
      <label>Screen in bed (minutes)${e.screenInBedPending && e.screenInBedMin == null ? `<span class="pill-pending">${ico('clock')} Ask tomorrow morning</span>` : ''}<input type="number" min="0" step="5" name="tonightScreenInBedMin" value="${v('screenInBedMin')}"></label>
      <div class="quick" data-target="tonightScreenInBedMin">${[0, 15, 30, 60, 90].map((m) => `<button type="button" data-v="${m}">${m ? `${m}m` : 'None'}</button>`).join('')}</div>
      <label>Screen note<input name="tonightScreenNote" value="${v('screenNote')}" placeholder="e.g. tablet, phone"></label>
    </fieldset>
  </form>

  <div class="card glance-card preview" id="preview"></div>

  <div class="actions sticky">
    ${logged ? '<button class="btn danger" id="del">Delete day</button>' : '<span></span>'}
    <button class="btn primary big" id="save">${ico('save')} Save ${isToday ? 'today' : shortDate(key)}</button>
  </div>`;

  const form = document.getElementById('log');
  document.getElementById('pick').onchange = (ev) => {
    if (ev.target.value) location.hash = `#/log/${ev.target.value}`;
  };
  form.querySelectorAll('.quick').forEach((q) =>
    q.addEventListener('click', (ev) => {
      const b = ev.target.closest('button');
      if (!b) return;
      form.elements[q.dataset.target].value = b.dataset.v;
      updatePreview();
    }),
  );
  // Allow un-selecting a segmented radio by clicking it again.
  form.querySelectorAll('.seg input').forEach((r) => {
    r.addEventListener('mousedown', () => {
      r.dataset.was = r.checked;
    });
    r.addEventListener('click', () => {
      if (r.dataset.was === 'true') {
        r.checked = false;
        updatePreview();
      }
    });
  });

  const disruptedWrap = document.getElementById('disrupted-min-wrap');
  function updatePreview() {
    disruptedWrap.hidden = form.elements.disrupted.value !== 'yes';
    const draft = readForm(form);
    const { prevKey, prevEntry: nextPrev, curEntry: nextCur } = S.mergeNightLog(entries(), key, draft);
    const tmp = { ...entries() };
    if (nextPrev) tmp[prevKey] = nextPrev;
    else delete tmp[prevKey];
    if (nextCur) tmp[key] = nextCur;
    else delete tmp[key];
    document.getElementById('preview').innerHTML = `
      <div class="card-head">
        <h3>Live sleep score preview</h3>
        <span class="small muted">${isToday ? "Yesterday night's bedtime through this morning's wake-up" : "Previous night's bedtime through this morning's wake-up"}</span>
      </div>
      ${glance(key, tmp)}`;
  }
  form.addEventListener('input', updatePreview);
  form.addEventListener('change', updatePreview);
  updatePreview();

  const doSave = async () => {
    const draft = readForm(form);
    if (!Object.keys(draft.night).length && !Object.keys(draft.morning).length && !Object.keys(draft.tonight).length) {
      return toast('Nothing to save yet – fill in at least one field.', 'warn');
    }
    const { prevKey, prevEntry: nextPrev, curEntry: nextCur } = S.mergeNightLog(entries(), key, draft);
    try {
      await saveEntries({ [prevKey]: nextPrev, [key]: nextCur });
    } catch (err) {
      return toast(`Could not save: ${esc(err.message)}`, 'error');
    }
    toast('Saved!');
    renderLog(key);
  };
  document.getElementById('save').onclick = doSave;
  form.addEventListener('submit', (ev) => {
    ev.preventDefault();
    doSave();
  });
  state.onSaveShortcut = doSave;

  const del = document.getElementById('del');
  if (del)
    del.onclick = async () => {
      if (!confirm(`Delete the sleep data shown for ${longDate(key)}?`)) return;
      const {
        prevKey,
        prevEntry: nextPrev,
        curEntry: nextCur,
      } = S.mergeNightLog(entries(), key, { night: {}, morning: {}, tonight: {} });
      try {
        await saveEntries({ [prevKey]: nextPrev, [key]: nextCur });
        toast('Day deleted');
        renderLog(key);
      } catch (err) {
        toast(`Could not delete: ${esc(err.message)}`, 'error');
      }
    };
}

function radio(name, value, label, checked) {
  return `<label class="seg-opt"><input type="radio" name="${esc(name)}" value="${esc(value)}" ${checked ? 'checked' : ''}><span>${label}</span></label>`;
}

function readNightFields(f, prefix) {
  const out = {};
  const bed = (f.get(`${prefix}Bedtime`) || '').trim();
  if (bed) out.bedtime = bed;
  const screenNote = (f.get(`${prefix}ScreenNote`) || '').trim();
  if (screenNote) out.screenNote = screenNote;
  const screenVal = f.get(`${prefix}ScreenInBedMin`);
  if (screenVal != null && screenVal !== '' && !Number.isNaN(Number(screenVal))) {
    out.screenInBedMin = Number(screenVal);
  }
  return out;
}

function readForm(form) {
  const f = new FormData(form);
  const night = readNightFields(f, 'prev');
  const tonight = readNightFields(f, 'tonight');
  const morning = {};
  for (const k of ['wake', 'outOfBed', 'sleepNote']) {
    const val = (f.get(k) || '').trim();
    if (val) morning[k] = val;
  }
  const napVal = f.get('napMin');
  if (napVal != null && napVal !== '' && !Number.isNaN(Number(napVal))) {
    morning.napMin = Number(napVal);
  }
  if (f.get('disrupted')) morning.disrupted = f.get('disrupted') === 'yes';
  if (morning.disrupted === true) {
    const lost = f.get('disruptedMin');
    if (lost != null && lost !== '' && !Number.isNaN(Number(lost)) && Number(lost) >= 0) {
      morning.disruptedMin = Number(lost);
    }
  }
  return { night, morning, tonight };
}

// ---------------- assisted fill ----------------

function formatBlockSummaryRows(part, values) {
  if (part === 'night') {
    return [
      { label: 'Went to sleep', value: values.bedtime ? S.formatBedtime(S.bedtimeMinutes(values.bedtime)) : '—' },
      {
        label: 'Screen in bed',
        value:
          values.screenInBedMin == null
            ? '—'
            : values.screenInBedMin === 0
              ? 'None (0 min)'
              : `${values.screenInBedMin} min`,
      },
      { label: 'Note', value: values.screenNote || '—' },
    ];
  }
  const disruptedVal =
    values.disrupted === true
      ? `Yes${values.disruptedMin > 0 ? ` (−${values.disruptedMin} min)` : ''}`
      : values.disrupted === false
        ? 'No'
        : '—';
  return [
    { label: 'Woke up', value: values.wake || '—' },
    { label: 'Got out of bed', value: values.outOfBed || '—' },
    { label: 'Night disrupted', value: disruptedVal },
    { label: 'Nap', value: values.napMin == null ? '—' : values.napMin === 0 ? 'None' : `${values.napMin} min` },
    { label: 'Note', value: values.sleepNote || '—' },
  ];
}

function renderAssist(targetKey) {
  const today = todayKey();
  const validTarget = targetKey && /^\d{4}-\d{2}-\d{2}$/.test(targetKey) && targetKey <= today ? targetKey : null;
  const effectiveKey = validTarget || today;
  const isPastTarget = Boolean(validTarget && validTarget !== today);
  const hour = new Date().getHours();
  const blocks = A.planBlocks(entries(), { today, hour, targetKey: validTarget });

  const excludeKeys = [effectiveKey];
  if (!isPastTarget && hour < 4) excludeKeys.push(S.addDays(today, -1));
  const incompleteRecent = A.findRecentIncompleteDays(entries(), today, { lookbackDays: 5, excludeKeys });

  const recent14 = S.periodSummary(entries(), S.dateRange(S.addDays(today, -13), today), state.settings);
  const avgBed = recent14.bedtime != null ? S.formatMinutes(recent14.bedtime) : null;
  const avgWake = recent14.wake != null ? S.formatMinutes(recent14.wake) : null;
  const goalBed = state.settings.objectives.bedtime?.goal || null;
  const goalWake = state.settings.objectives.wake?.goal || null;

  const badgeText = isPastTarget
    ? `Catch-up · ${shortDate(effectiveKey)}`
    : hour < 4
      ? 'Late-night check-in'
      : hour < 12
        ? 'Morning check-in'
        : hour < 18
          ? 'Afternoon check-in'
          : hour < 21
            ? 'Evening check-in'
            : 'Bedtime check-in';

  const draft = {};
  const expandedBlocks = new Set();
  let stepIndex = 0;

  const getSteps = () => A.buildSteps(entries(), blocks, { draft, expandedBlocks });
  const getValues = (blockId, key, part) => ({
    ...A.blockStatus(entries(), key, part).values,
    ...(draft[blockId] || {}),
  });
  const setField = (blockId, field, value) => {
    draft[blockId] ||= {};
    draft[blockId][field] = value;
    if (field === 'disrupted' && value === false) delete draft[blockId].disruptedMin;
  };
  const hasDraftChanges = () => Object.values(draft).some((p) => p && Object.keys(p).length > 0);

  const uniqueTimeChips = (items) => {
    const seen = new Set();
    return items.filter((item) => {
      if (!item.value || seen.has(item.value)) return false;
      seen.add(item.value);
      return true;
    });
  };

  function renderStep() {
    const steps = getSteps();
    if (stepIndex >= steps.length) stepIndex = steps.length - 1;
    if (stepIndex < 0) stepIndex = 0;
    const step = steps[stepIndex];
    const pct = steps.length > 1 ? Math.round(((stepIndex + 1) / steps.length) * 100) : 100;

    const recentStrip = incompleteRecent.length
      ? `<div class="assist-recent">
          <span class="small muted">Also incomplete:</span>
          ${incompleteRecent
            .map((d) => {
              const lbl = d.key === S.addDays(today, -1) ? 'Yesterday' : shortDate(d.key);
              return `<a class="pill assist-recent-pill" href="#/assist/${d.key}">${esc(lbl)}</a>`;
            })
            .join('')}
        </div>`
      : '';

    let bodyHtml;

    if (step.type === 'confirm') {
      const label = A.blockLabel(step.key, step.part, today, shortDate);
      const vals = getValues(step.blockId, step.key, step.part);
      const rows = formatBlockSummaryRows(step.part, vals);
      bodyHtml = `
        <div class="assist-section-pill">${step.part === 'night' ? ico('moon') : ico('sunrise')} ${esc(label)} <span class="pill pill-on">${ico('check')} Already filled</span></div>
        <h2 class="assist-q">${esc(label)} is already logged. Still accurate?</h2>
        <div class="assist-summary">
          ${rows.map((r) => `<div class="assist-summary-row"><span class="muted">${esc(r.label)}</span><b>${esc(r.value)}</b></div>`).join('')}
        </div>
        <div class="assist-nav">
          ${stepIndex > 0 ? '<button type="button" class="btn" id="a-back">← Back</button>' : '<span></span>'}
          <div class="row">
            <button type="button" class="btn" id="a-edit-block">${ico('edit')} Edit</button>
            <button type="button" class="btn primary" id="a-next">${ico('check')} Looks good</button>
          </div>
        </div>`;
    } else if (step.type === 'question') {
      const label = A.blockLabel(step.key, step.part, today, shortDate);
      const info = A.blockStatus(entries(), step.key, step.part);
      const vals = getValues(step.blockId, step.key, step.part);
      const partialNote =
        info.status === 'partial' && !expandedBlocks.has(step.blockId)
          ? `<div class="assist-partial-note">
            <span>Already set: ${esc(info.filled.map((f) => `${f === 'bedtime' ? 'Bedtime' : f === 'screenInBedMin' ? 'Screen' : f === 'wake' ? 'Wake' : f === 'outOfBed' ? 'Out of bed' : f === 'disrupted' ? 'Disrupted' : 'Nap'}`).join(', '))}</span>
            <button type="button" class="assist-link-btn" id="a-expand-partial">Edit all</button>
          </div>`
          : '';

      let qTitle = '';
      let qSub = '';
      let inputHtml = '';

      if (step.field === 'bedtime') {
        qTitle =
          step.key === today
            ? 'Tonight, what time are you going to sleep?'
            : `${label}, what time did you go to sleep?`;
        qSub = 'After midnight is fine (e.g. 00:30 or 01:15).';
        const chips = uniqueTimeChips([
          ...(avgBed ? [{ value: avgBed, label: `Avg ${avgBed}` }] : []),
          ...(goalBed ? [{ value: goalBed, label: `Goal ${goalBed}` }] : []),
          ...['22:30', '23:00', '23:30', '00:00', '00:30', '01:00'].map((t) => ({ value: t, label: t })),
        ]);
        inputHtml = `
          <input type="time" class="assist-input assist-time" id="a-input" value="${esc(vals.bedtime)}">
          <div class="assist-chips">${chips.map((c) => `<button type="button" class="assist-chip${vals.bedtime === c.value ? ' active' : ''}" data-val="${c.value}">${esc(c.label)}</button>`).join('')}</div>`;
      } else if (step.field === 'screenInBedMin') {
        const isPendingScreen = Boolean(vals.screenInBedPending && vals.screenInBedMin == null);
        if (isPendingScreen) {
          qTitle = `${label}, how long did you use your phone or screen in bed?`;
          qSub = 'You selected "I don\'t know yet" last night — enter how long you ended up using a screen.';
          inputHtml = `
            <div class="assist-pending-banner">${ico('clock')} Saved to fill in this morning</div>
            <div class="assist-chips">${[15, 30, 45, 60, 90, 120].map((m) => `<button type="button" class="assist-chip${vals.screenInBedMin === m ? ' active' : ''}" data-val="${m}">${m} min</button>`).join('')}</div>
            <label class="assist-custom-label">Or enter minutes<input type="number" min="0" step="1" class="assist-input" id="a-input" value="${vals.screenInBedMin ?? ''}" placeholder="0"></label>
            <div class="assist-choices assist-secondary-choice">
              <button type="button" class="assist-choice${vals.screenInBedMin === 0 ? ' active' : ''}" data-quick-advance="0">${ico('noScreen')} <span>Actually, no screen (0 min)</span></button>
            </div>`;
        } else {
          qTitle = `${label}, did you use a screen in bed?`;
          qSub = 'Phone, tablet, or laptop in bed before sleeping.';
          inputHtml = `
            <div class="assist-choices">
              <button type="button" class="assist-choice${vals.screenInBedMin === 0 ? ' active' : ''}" data-quick-advance="0">${ico('noScreen')} <span>No screen (0 min)</span></button>
            </div>
            <div class="assist-chips">${[15, 30, 45, 60, 90, 120].map((m) => `<button type="button" class="assist-chip${vals.screenInBedMin === m ? ' active' : ''}" data-val="${m}">${m} min</button>`).join('')}</div>
            <label class="assist-custom-label">Or enter minutes<input type="number" min="0" step="5" class="assist-input" id="a-input" value="${vals.screenInBedMin ?? ''}" placeholder="0"></label>`;
        }
      } else if (step.field === 'screenNote') {
        qTitle = 'Do you want to add a note?';
        qSub = `Optional note about ${label.toLowerCase()} (bedtime or screen use).`;
        inputHtml = `<input type="text" class="assist-input" id="a-input" value="${esc(vals.screenNote)}" placeholder="e.g. read tablet, fell asleep quickly">`;
      } else if (step.field === 'wake') {
        qTitle = `${label}, at what time did you wake up?`;
        const chips = uniqueTimeChips([
          ...(avgWake ? [{ value: avgWake, label: `Avg ${avgWake}` }] : []),
          ...(goalWake ? [{ value: goalWake, label: `Goal ${goalWake}` }] : []),
          ...['06:30', '07:00', '07:30', '08:00', '08:30', '09:00'].map((t) => ({ value: t, label: t })),
        ]);
        inputHtml = `
          <input type="time" class="assist-input assist-time" id="a-input" value="${esc(vals.wake)}">
          <div class="assist-chips">${chips.map((c) => `<button type="button" class="assist-chip${vals.wake === c.value ? ' active' : ''}" data-val="${c.value}">${esc(c.label)}</button>`).join('')}</div>`;
      } else if (step.field === 'outOfBed') {
        qTitle = 'At what time did you actually get out of bed?';
        const wakeTime = vals.wake;
        qSub = wakeTime ? `You woke up at ${wakeTime}.` : '';
        const relChips = wakeTime
          ? [0, 5, 10, 15, 30, 45].map((d) => {
              const t = A.addMinutesToTime(wakeTime, d);
              return { value: t, label: d === 0 ? `Right away (${t})` : `+${d}m (${t})` };
            })
          : ['06:45', '07:15', '07:45', '08:15', '08:45'].map((t) => ({ value: t, label: t }));
        inputHtml = `
          <input type="time" class="assist-input assist-time" id="a-input" value="${esc(vals.outOfBed)}">
          <div class="assist-chips">${relChips.map((c) => `<button type="button" class="assist-chip${vals.outOfBed === c.value ? ' active' : ''}" data-val="${c.value}">${esc(c.label)}</button>`).join('')}</div>`;
      } else if (step.field === 'disrupted') {
        qTitle = 'Was your night disrupted?';
        qSub = 'Woken up during the night by noise, light, stress, etc.';
        inputHtml = `
          <div class="assist-choices assist-choices-2">
            <button type="button" class="assist-choice${vals.disrupted === false ? ' active' : ''}" data-bool="false">${ico('checkCircle')} <span>No, slept through</span></button>
            <button type="button" class="assist-choice${vals.disrupted === true ? ' active' : ''}" data-bool="true">${ico('alert')} <span>Yes, disrupted</span></button>
          </div>`;
      } else if (step.field === 'disruptedMin') {
        qTitle = 'About how many minutes of sleep did you lose?';
        qSub = 'Subtracted from your total overnight sleep duration.';
        inputHtml = `
          <div class="assist-chips">${[15, 30, 45, 60, 90, 120].map((m) => `<button type="button" class="assist-chip${vals.disruptedMin === m ? ' active' : ''}" data-val="${m}">${m} min</button>`).join('')}</div>
          <label class="assist-custom-label">Or enter minutes<input type="number" min="0" step="5" class="assist-input" id="a-input" value="${vals.disruptedMin ?? ''}" placeholder="0"></label>`;
      } else if (step.field === 'napMin') {
        qTitle = 'Did you take any nap?';
        inputHtml = `
          <div class="assist-choices">
            <button type="button" class="assist-choice${vals.napMin === 0 ? ' active' : ''}" data-quick-advance="0">${ico('check')} <span>No nap (0 min)</span></button>
          </div>
          <div class="assist-chips">${[15, 20, 30, 45, 60, 90].map((m) => `<button type="button" class="assist-chip${vals.napMin === m ? ' active' : ''}" data-val="${m}">${m} min</button>`).join('')}</div>
          <label class="assist-custom-label">Or enter minutes<input type="number" min="0" step="5" class="assist-input" id="a-input" value="${vals.napMin ?? ''}" placeholder="0"></label>`;
      } else if (step.field === 'sleepNote') {
        qTitle = 'Do you have any notes you want to add?';
        qSub = 'Optional note about your sleep or how you felt this morning.';
        inputHtml = `<input type="text" class="assist-input" id="a-input" value="${esc(vals.sleepNote)}" placeholder="e.g. woke up refreshed, noisy outside">`;
      }

      const nextLabel = step.optional ? ((vals[step.field] || '').trim() ? 'Next →' : 'No note →') : 'Next →';

      bodyHtml = `
        <div class="assist-section-pill">${step.part === 'night' ? ico('moon') : ico('sunrise')} ${esc(label)}</div>
        ${partialNote}
        <h2 class="assist-q">${esc(qTitle)}</h2>
        ${qSub ? `<p class="muted assist-sub">${esc(qSub)}</p>` : ''}
        <form id="a-form" autocomplete="off">
          <div class="assist-field-wrap">${inputHtml}</div>
          <div class="assist-nav">
            ${stepIndex > 0 ? '<button type="button" class="btn" id="a-back">← Back</button>' : '<span></span>'}
            <div class="row">
              ${!step.optional ? '<button type="button" class="btn assist-skip" id="a-skip">Skip</button>' : ''}
              <button type="submit" class="btn primary" id="a-next">${nextLabel}</button>
            </div>
          </div>
        </form>`;
    } else {
      // Review & Save
      const touched = A.mergeAssistedDraft(entries(), draft);
      const previewEntries = { ...entries() };
      for (const [k, v] of Object.entries(touched)) {
        if (v) previewEntries[k] = v;
        else delete previewEntries[k];
      }
      const changed = hasDraftChanges();
      const showPreview = blocks.some((b) => b.key === effectiveKey && b.part === 'morning');

      bodyHtml = `
        <div class="assist-section-pill">${ico('checkCircle')} Review &amp; Save</div>
        <h2 class="assist-q">${changed ? 'Ready to save your check-in' : 'Everything is confirmed'}</h2>
        <div class="assist-review-blocks">
          ${blocks
            .map((b) => {
              const blockId = `${b.key}:${b.part}`;
              const lbl = A.blockLabel(b.key, b.part, today, shortDate);
              const vals = getValues(blockId, b.key, b.part);
              const rows = formatBlockSummaryRows(b.part, vals);
              return `<div class="assist-review-block">
              <div class="assist-review-head">
                <h4>${b.part === 'night' ? ico('moon') : ico('sunrise')} ${esc(lbl)}</h4>
                <button type="button" class="btn btn-sm" data-edit-block="${blockId}">${ico('edit')} Edit</button>
              </div>
              <div class="assist-summary">
                ${rows.map((r) => `<div class="assist-summary-row"><span class="muted">${esc(r.label)}</span><b>${esc(r.value)}</b></div>`).join('')}
              </div>
            </div>`;
            })
            .join('')}
        </div>
        ${showPreview ? `<div class="assist-preview-wrap"><h4>Live sleep score preview</h4>${glance(effectiveKey, previewEntries)}</div>` : ''}
        <div class="assist-nav">
          ${stepIndex > 0 ? '<button type="button" class="btn" id="a-back">← Back</button>' : '<span></span>'}
          <button type="button" class="btn primary big" id="a-save">${changed ? `${ico('save')} Save check-in` : `${ico('check')} Done`}</button>
        </div>`;
    }

    main.innerHTML = `
      <div class="assist-wrap">
        <div class="assist-top">
          <a class="btn btn-sm" href="${dashboardHash(effectiveKey)}">← ${isPastTarget ? shortDate(effectiveKey) : 'Dashboard'}</a>
          <span class="pill">${ico('sparkles')} ${esc(badgeText)}</span>
          <a class="btn btn-sm" href="#/log/${effectiveKey}">Full form</a>
        </div>
        ${recentStrip}
        <div class="card assist-card">
          <div class="assist-progress-head">
            <span class="small muted">Step ${stepIndex + 1} of ${steps.length}</span>
            <span class="small muted">${pct}%</span>
          </div>
          <div class="bar assist-bar"><div style="width:${pct}%;background:var(--accent)"></div></div>
          <div class="assist-body">${bodyHtml}</div>
        </div>
      </div>`;

    // Wire common Back button
    const backBtn = document.getElementById('a-back');
    if (backBtn)
      backBtn.onclick = () => {
        stepIndex--;
        renderStep();
      };

    if (step.type === 'confirm') {
      document.getElementById('a-next').onclick = () => {
        stepIndex++;
        renderStep();
      };
      document.getElementById('a-edit-block').onclick = () => {
        expandedBlocks.add(step.blockId);
        renderStep();
      };
      return;
    }

    if (step.type === 'question') {
      const form = document.getElementById('a-form');
      const input = document.getElementById('a-input');
      const nextBtn = document.getElementById('a-next');

      const expandPartial = document.getElementById('a-expand-partial');
      if (expandPartial) {
        expandPartial.onclick = () => {
          expandedBlocks.add(step.blockId);
          const updated = getSteps();
          const firstIdx = updated.findIndex((s) => s.blockId === step.blockId);
          if (firstIdx >= 0) stepIndex = firstIdx;
          renderStep();
        };
      }

      const commitInputAndAdvance = () => {
        if (input) {
          if (step.field === 'screenInBedMin' || step.field === 'disruptedMin' || step.field === 'napMin') {
            const raw = input.value.trim();
            if (raw !== '' && !Number.isNaN(Number(raw))) setField(step.blockId, step.field, Number(raw));
          } else {
            setField(step.blockId, step.field, input.value.trim());
          }
        }
        stepIndex++;
        renderStep();
      };

      form.onsubmit = (ev) => {
        ev.preventDefault();
        commitInputAndAdvance();
      };

      const skipBtn = document.getElementById('a-skip');
      if (skipBtn)
        skipBtn.onclick = () => {
          stepIndex++;
          renderStep();
        };

      if (input && step.optional) {
        input.addEventListener('input', () => {
          nextBtn.textContent = input.value.trim() ? 'Next →' : 'No note →';
        });
      }

      // Quick chips set value and highlight
      form.querySelectorAll('.assist-chip').forEach((btn) => {
        btn.onclick = () => {
          const v = btn.dataset.val;
          if (input) input.value = v;
          if (step.field === 'screenInBedMin' || step.field === 'disruptedMin' || step.field === 'napMin') {
            setField(step.blockId, step.field, Number(v));
          } else {
            setField(step.blockId, step.field, v);
          }
          form.querySelectorAll('.assist-chip, .assist-choice').forEach((b) => b.classList.remove('active'));
          btn.classList.add('active');
        };
      });

      // 1-tap quick-advance choices (e.g. No screen, No nap)
      form.querySelectorAll('[data-quick-advance]').forEach((btn) => {
        btn.onclick = () => {
          setField(step.blockId, step.field, Number(btn.dataset.quickAdvance));
          stepIndex++;
          renderStep();
        };
      });

      // Boolean choices (Disrupted: No / Yes)
      form.querySelectorAll('[data-bool]').forEach((btn) => {
        btn.onclick = () => {
          setField(step.blockId, step.field, btn.dataset.bool === 'true');
          stepIndex++;
          renderStep();
        };
      });

      if (input && input.type === 'text') input.focus();
      return;
    }

    // Review step handlers
    main.querySelectorAll('[data-edit-block]').forEach((btn) => {
      btn.onclick = () => {
        const blockId = btn.dataset.editBlock;
        expandedBlocks.add(blockId);
        const updated = getSteps();
        const idx = updated.findIndex((s) => s.blockId === blockId);
        if (idx >= 0) stepIndex = idx;
        renderStep();
      };
    });

    document.getElementById('a-save').onclick = async () => {
      if (!hasDraftChanges()) {
        toast('All up to date!');
        location.hash = dashboardHash(effectiveKey);
        return;
      }
      const touched = A.mergeAssistedDraft(entries(), draft);
      try {
        await saveEntries(touched);
      } catch (err) {
        return toast(`Could not save: ${esc(err.message)}`, 'error');
      }
      toast('Saved!');
      location.hash = dashboardHash(effectiveKey);
    };
  }

  renderStep();
}

// ---------------- statistics ----------------

const RANGES = [
  ['7', '7 days'],
  ['30', '30 days'],
  ['90', '90 days'],
  ['182', '6 months'],
  ['365', '1 year'],
  ['all', 'All time'],
  ['logged', 'Logged period'],
];
const WEEKLY_SUMMARY_METRICS = [
  { id: 'score', label: 'Score' },
  { id: 'sleepHours', label: 'Sleep' },
  { id: 'bedtime', label: 'Bedtime' },
  { id: 'wake', label: 'Wake' },
  { id: 'outOfBed', label: 'Out of bed' },
  { id: 'screenNights', label: 'Screen nights' },
  { id: 'disruptedNights', label: 'Disrupted' },
  { id: 'logged', label: 'Logged' },
];

function rangeKeys(range) {
  const today = todayKey();
  const all = loggedKeys();
  if (!all.length) return S.dateRange(S.addDays(today, -29), today);
  if (range === 'all') return S.dateRange(all[0] < today ? all[0] : today, today);
  if (range === 'logged') return S.dateRange(all[0], all.at(-1));
  return S.dateRange(S.addDays(today, -Number(range) + 1), today);
}

function closeChartModal() {
  hideTooltip();
  state.expandedChart = null;
  document.getElementById('chart-modal')?.remove();
  syncModalScrollLock();
}

function openChartModal(
  chart,
  { keys, ranges = RANGES, activeRange = state.statsRange, onRangeSelect, onRangeChange = renderStats },
) {
  hideTooltip();
  let modal = document.getElementById('chart-modal');
  if (!modal) {
    modal = document.createElement('div');
    modal.id = 'chart-modal';
    modal.className = 'chart-modal';
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    document.body.appendChild(modal);
  }
  modal.setAttribute('aria-label', chart.label);
  document.body.classList.add('modal-open');

  const legendHtml =
    chart.legendHtml ||
    (chart.legend
      ? chart.legend
          .map(
            (item) =>
              `<span class="chart-legend-item">${
                item.line
                  ? `<span class="chart-legend-line${item.dashed ? ' is-dashed' : ''}" style="color:${item.color}"></span>`
                  : `<span class="chart-legend-swatch" style="background:${item.color}"></span>`
              }${esc(item.name)}</span>`,
          )
          .join('')
      : '');

  const metricsHtml = chart.metrics?.length
    ? `<div class="seg ranges weekly-metric-pills chart-modal-metrics" role="tablist" aria-label="Weekly metric">${chart.metrics.map((m) => `<button type="button" role="tab" aria-selected="${chart.activeMetric === m.id}" class="${chart.activeMetric === m.id ? 'active' : ''}" data-modal-metric="${m.id}">${esc(m.label)}</button>`).join('')}</div>`
    : '';

  modal.innerHTML = `
    <div class="chart-modal-panel">
      <div class="chart-modal-head">
        <div class="chart-modal-title">
          <h2>${chart.title}</h2>
          <span class="muted small">${shortDate(keys[0])} → ${shortDate(keys.at(-1))}</span>
        </div>
        <button type="button" class="btn btn-sm" id="chart-modal-close" aria-label="Close expanded graph">${ico('x')} <span>Close</span></button>
      </div>
      <div class="chart-modal-bar">
        <div class="seg ranges">${ranges.map(([v, l]) => `<button type="button" class="${activeRange === v ? 'active' : ''}" data-r="${v}">${l}</button>`).join('')}</div>
        ${legendHtml ? `<div class="chart-modal-legend">${legendHtml}</div>` : ''}
      </div>
      ${metricsHtml}
      <div class="chart-modal-body${chart.kind === 'heatmap' ? ' is-heatmap' : ''}">
        <div class="chart-modal-canvas" id="chart-modal-canvas"></div>
      </div>
    </div>`;

  modal.onclick = (ev) => {
    if (ev.target === modal) closeChartModal();
  };
  document.getElementById('chart-modal-close').onclick = closeChartModal;
  modal.querySelectorAll('.ranges button[data-r]').forEach((b) => {
    b.onclick = () => {
      if (onRangeSelect) {
        onRangeSelect(b.dataset.r);
      } else {
        state.statsRange = b.dataset.r;
        onRangeChange();
      }
    };
  });
  if (chart.onMetricSelect) {
    modal.querySelectorAll('[data-modal-metric]').forEach((b) => {
      b.onclick = () => chart.onMetricSelect(b.dataset.modalMetric);
    });
  }

  const body = modal.querySelector('.chart-modal-body');
  const canvas = document.getElementById('chart-modal-canvas');
  const h = Math.max(300, Math.floor(body.clientHeight));
  chart.render(canvas, h, { expanded: true });
}

function renderStats() {
  const keys = rangeKeys(state.statsRange);
  const e = entries();
  const o = state.settings.objectives;
  const sum = S.periodSummary(e, keys, state.settings);
  const metrics = keys.map((k) => S.dayMetrics(e, k));
  const col = (f) => metrics.map((m) => m[f]);

  const tile = (metric, value, extra = '') => {
    const def = METRICS[metric];
    const st = S.tierStatus(value, S.tiers(o, metric));
    return `<div class="tile ${st ? `st-${st}` : 'st-none'}" title="${esc(objectiveText(metric))}"><span>${def.icon} ${def.label}</span><b>${value == null ? '—' : def.fmt(value)}</b><small>${st ? STATUS_TEXT[st] : 'no data'}${extra}</small></div>`;
  };

  const tierRefs = (metric, fmt) => {
    const t = S.tiers(o, metric);
    return [
      { y: t.ideal, label: `ideal ${fmt(t.ideal)}`, color: STATUS_COLOR.ideal },
      { y: t.goal, label: `goal ${fmt(t.goal)}`, color: STATUS_COLOR.goal },
      { y: t.critical, label: `critical ${fmt(t.critical)}`, color: STATUS_COLOR.critical },
    ];
  };
  const tierColor = (metric) => (v) => STATUS_COLOR[S.tierStatus(v, S.tiers(o, metric))] || 'var(--muted)';
  const scores = keys.map((k) => S.dayScore(e, k, state.settings)?.score ?? null);
  const nights = keys.map((k) => S.nightSleepHours(e, k));
  const debtSeries = S.sleepDebtSeries(e, keys, o.sleepNeed ?? 7);

  const charts = {
    score: {
      title: `${ico('star')} Daily sleep score`,
      label: 'Daily sleep score',
      kind: 'time',
      legend: [
        { name: 'Score', color: 'var(--accent)' },
        { name: '7-day avg', color: 'var(--accent)', line: true },
      ],
      render: (el, height) =>
        timeChart(el, {
          height,
          keys,
          yMin: 0,
          yMax: 100,
          series: [
            { name: 'Score', type: 'bar', values: scores, colorAt: scoreColor, color: 'var(--accent)' },
            {
              name: '7-day avg',
              values: movingAverage(scores),
              color: 'var(--accent)',
              dots: false,
              connectGaps: true,
            },
          ],
        }),
    },
    sleep: {
      title: `${ico('bed')} Sleep duration <small class="muted">(night starting that day)</small>`,
      label: 'Sleep duration',
      kind: 'time',
      legend: [
        { name: 'Sleep', color: 'var(--ideal)' },
        { name: '7-day avg', color: 'var(--accent)', line: true },
      ],
      render: (el, height) =>
        timeChart(el, {
          height,
          keys,
          yMin: 0,
          yFormat: (v) => S.formatHours(v),
          refs: tierRefs('sleepHours', S.formatHours),
          series: [
            { name: 'Sleep', type: 'bar', values: nights, colorAt: tierColor('sleepHours'), color: 'var(--accent)' },
            {
              name: '7-day avg',
              values: movingAverage(nights),
              color: 'var(--accent)',
              dots: false,
              connectGaps: true,
            },
          ],
        }),
    },
    debt: {
      title: `${ico('battery')} Sleep debt`,
      label: 'Sleep debt',
      kind: 'time',
      legend: [{ name: 'Sleep debt', color: 'var(--critical)', line: true }],
      render: (el, height) =>
        timeChart(el, {
          height,
          keys,
          yMax: 0,
          yFormat: (v) => S.formatHours(v),
          series: [
            {
              name: 'Sleep debt',
              values: debtSeries.map((d) => (d.hours == null && !isLogged(d.key) ? null : d.debt)),
              color: 'var(--critical)',
              connectGaps: true,
            },
          ],
        }),
    },
    bed: {
      title: `${ico('moon')} Bedtime`,
      label: 'Bedtime',
      kind: 'time',
      legend: [
        { name: 'Bedtime', color: 'var(--accent)', line: true },
        { name: '7-day avg', color: 'var(--accent-muted)', line: true },
      ],
      render: (el, height) =>
        timeChart(el, {
          height,
          keys,
          invert: true,
          yFormat: S.formatBedtime,
          refs: tierRefs('bedtime', S.formatBedtime),
          series: [
            { name: 'Bedtime', values: col('bedtime'), color: 'var(--accent)', colorAt: tierColor('bedtime') },
            {
              name: '7-day avg',
              values: movingAverage(col('bedtime')),
              color: 'var(--accent-muted)',
              dots: false,
              connectGaps: true,
            },
          ],
        }),
    },
    wake: {
      title: `${ico('sunrise')} Wake-up &amp; out of bed`,
      label: 'Wake-up & out of bed',
      kind: 'time',
      legend: [
        { name: 'Woke up', color: 'var(--warning)', line: true },
        { name: 'Out of bed', color: 'var(--muted)', line: true, dashed: true },
      ],
      render: (el, height) =>
        timeChart(el, {
          height,
          keys,
          invert: true,
          yFormat: S.formatMinutes,
          refs: tierRefs('wake', S.formatMinutes),
          series: [
            { name: 'Woke up', values: col('wake'), color: 'var(--warning)', colorAt: tierColor('wake') },
            {
              name: 'Out of bed',
              values: keys.map((k) => S.toMinutes(e[k]?.outOfBed)),
              color: 'var(--muted)',
              dashed: true,
            },
          ],
        }),
    },
    screen: {
      title: `${ico('noScreen')} Screen in bed (min)`,
      label: 'Screen in bed',
      kind: 'time',
      legend: [{ name: 'Screen in bed', color: 'var(--warning)' }],
      render: (el, height) =>
        timeChart(el, {
          height,
          keys,
          yMin: 0,
          yFormat: (v) => `${Math.round(v)}m`,
          series: [
            {
              name: 'Screen in bed',
              type: 'bar',
              values: col('screenInBed'),
              colorAt: tierColor('screenInBed'),
              color: 'var(--warning)',
            },
          ],
        }),
    },
    hm: {
      title: `${ico('calendar')} Calendar`,
      label: 'Calendar',
      kind: 'heatmap',
      legendHtml:
        '<span class="legend"><i class="hm-0"></i>&lt;25 <i class="hm-1"></i>25+ <i class="hm-2"></i>50+ <i class="hm-3"></i>70+ <i class="hm-4"></i>85+ <i class="hm-5"></i>100</span>',
      render: (el, _height, { expanded = false } = {}) =>
        heatmap(el, {
          keys,
          fit: expanded,
          values: Object.fromEntries(keys.map((k, i) => [k, isLogged(k) ? (scores[i] ?? -1) : null])),
          label: (v) => (v === -1 ? 'Logged (no score)' : `Score: <b>${v}</b>`),
          onClick: (k) => {
            closeChartModal();
            location.hash = dashboardHash(k);
          },
        }),
    },
  };

  const allWeeks = S.weeklySummaries(e, state.settings, keys[0], keys.at(-1));
  const weekKeys = allWeeks.map((w) => w.week);
  const weekTooltip = (k, i) => {
    const w = allWeeks[i];
    return w ? `Week of ${shortDate(k)} (${w.logged}/${w.days} logged)` : `Week of ${shortDate(k)}`;
  };
  const buildWeeklyChart = (metricId) => {
    const meta = WEEKLY_SUMMARY_METRICS.find((m) => m.id === metricId) || WEEKLY_SUMMARY_METRICS[0];
    const id = meta.id;
    const base = {
      title: `${ico('calendar')} Weekly summary · ${meta.label}`,
      label: `Weekly ${meta.label}`,
      kind: 'time',
      metrics: WEEKLY_SUMMARY_METRICS,
      activeMetric: id,
      onMetricSelect: (nextId) => {
        if (nextId === state.weeklySummaryMetric) return;
        state.weeklySummaryMetric = nextId;
        renderWeeklyCard();
        if (state.expandedChart === 'weekly') {
          openChartModal(charts.weekly, { keys });
        }
      },
    };
    if (id === 'sleepHours') {
      return {
        ...base,
        legend: [{ name: 'Avg sleep / night', color: 'var(--ideal)' }],
        render: (el, height) =>
          timeChart(el, {
            height,
            keys: weekKeys,
            yMin: 0,
            yFormat: (v) => S.formatHours(v),
            xTooltipFormat: weekTooltip,
            refs: tierRefs('sleepHours', S.formatHours),
            series: [
              {
                name: 'Sleep',
                type: 'bar',
                values: allWeeks.map((w) => w.sleepHours),
                colorAt: tierColor('sleepHours'),
                color: 'var(--ideal)',
              },
            ],
          }),
      };
    }
    if (id === 'bedtime') {
      return {
        ...base,
        legend: [{ name: 'Avg bedtime', color: 'var(--accent)', line: true }],
        render: (el, height) =>
          timeChart(el, {
            height,
            keys: weekKeys,
            invert: true,
            yFormat: S.formatBedtime,
            xTooltipFormat: weekTooltip,
            refs: tierRefs('bedtime', S.formatBedtime),
            series: [
              {
                name: 'Bedtime',
                values: allWeeks.map((w) => w.bedtime),
                color: 'var(--accent)',
                colorAt: tierColor('bedtime'),
              },
            ],
          }),
      };
    }
    if (id === 'wake') {
      return {
        ...base,
        legend: [{ name: 'Avg wake-up', color: 'var(--warning)', line: true }],
        render: (el, height) =>
          timeChart(el, {
            height,
            keys: weekKeys,
            invert: true,
            yFormat: S.formatMinutes,
            xTooltipFormat: weekTooltip,
            refs: tierRefs('wake', S.formatMinutes),
            series: [
              {
                name: 'Wake-up',
                values: allWeeks.map((w) => w.wake),
                color: 'var(--warning)',
                colorAt: tierColor('wake'),
              },
            ],
          }),
      };
    }
    if (id === 'outOfBed') {
      const fmtMin = (v) => `${Math.round(v)}m`;
      return {
        ...base,
        legend: [{ name: 'Avg out of bed', color: 'var(--accent)' }],
        render: (el, height) =>
          timeChart(el, {
            height,
            keys: weekKeys,
            yMin: 0,
            yFormat: fmtMin,
            xTooltipFormat: weekTooltip,
            refs: tierRefs('outOfBed', fmtMin),
            series: [
              {
                name: 'Out of bed',
                type: 'bar',
                values: allWeeks.map((w) => w.outOfBed),
                colorAt: tierColor('outOfBed'),
                color: 'var(--accent)',
              },
            ],
          }),
      };
    }
    if (id === 'screenNights') {
      return {
        ...base,
        legend: [{ name: 'Screen nights / week', color: 'var(--warning)' }],
        render: (el, height) =>
          timeChart(el, {
            height,
            keys: weekKeys,
            yMin: 0,
            yMax: 7,
            yFormat: (v) => `${Math.round(v)}`,
            xTooltipFormat: weekTooltip,
            series: [
              {
                name: 'Screen nights',
                type: 'bar',
                values: allWeeks.map((w) => (w.logged ? w.screenNights : null)),
                color: 'var(--warning)',
                colorAt: (v) => (v === 0 ? 'var(--ideal)' : v <= 2 ? 'var(--warning)' : 'var(--critical)'),
              },
            ],
          }),
      };
    }
    if (id === 'disruptedNights') {
      return {
        ...base,
        legend: [{ name: 'Disrupted nights / week', color: 'var(--critical)' }],
        render: (el, height) =>
          timeChart(el, {
            height,
            keys: weekKeys,
            yMin: 0,
            yMax: 7,
            yFormat: (v) => `${Math.round(v)}`,
            xTooltipFormat: weekTooltip,
            series: [
              {
                name: 'Disrupted nights',
                type: 'bar',
                values: allWeeks.map((w) => (w.logged ? w.disruptedNights : null)),
                color: 'var(--critical)',
                colorAt: (v) => (v === 0 ? 'var(--ideal)' : v <= 1 ? 'var(--warning)' : 'var(--critical)'),
              },
            ],
          }),
      };
    }
    if (id === 'logged') {
      return {
        ...base,
        legend: [{ name: 'Days logged / week', color: 'var(--accent)' }],
        render: (el, height) =>
          timeChart(el, {
            height,
            keys: weekKeys,
            yMin: 0,
            yMax: 7,
            yFormat: (v) => `${Math.round(v)}d`,
            xTooltipFormat: weekTooltip,
            series: [
              {
                name: 'Logged days',
                type: 'bar',
                values: allWeeks.map((w) => (w.logged ? w.logged : null)),
                color: 'var(--accent)',
                colorAt: (v, i) => (allWeeks[i] && v >= allWeeks[i].days ? 'var(--ideal)' : 'var(--accent)'),
              },
            ],
          }),
      };
    }
    return {
      ...base,
      legend: [{ name: 'Avg sleep score', color: 'var(--accent)' }],
      render: (el, height) =>
        timeChart(el, {
          height,
          keys: weekKeys,
          yMin: 0,
          yMax: 100,
          yFormat: (v) => `${Math.round(v)}`,
          xTooltipFormat: weekTooltip,
          series: [
            {
              name: 'Score',
              type: 'bar',
              values: allWeeks.map((w) => w.score),
              colorAt: scoreColor,
              color: 'var(--accent)',
            },
          ],
        }),
    };
  };

  const lastDebt = debtSeries.filter((d) => d.hours != null).at(-1)?.debt ?? null;
  const loggedWeeksCount = allWeeks.filter((w) => w.logged).length;
  const statsSummaryLine =
    [
      sum.score != null ? `Score <b>${Math.round(sum.score)}</b>` : null,
      sum.sleepHours != null ? `Sleep <b>${S.formatHours(sum.sleepHours)}</b>` : null,
      sum.wake != null ? `Wake <b>${S.formatMinutes(sum.wake)}</b>` : null,
    ]
      .filter(Boolean)
      .join(' · ') || 'No data';

  const chartSummaries = {
    score: sum.score != null ? `avg <b>${Math.round(sum.score)}</b> / 100` : 'No data',
    sleep: sum.sleepHours != null ? `avg <b>${S.formatHours(sum.sleepHours)}</b>` : 'No data',
    debt: lastDebt != null ? `current <b>${lastDebt < 0 ? S.formatHours(lastDebt) : '0h'}</b>` : 'No data',
    bed: sum.bedtime != null ? `avg <b>${S.formatBedtime(sum.bedtime)}</b>` : 'No data',
    wake: sum.wake != null ? `avg <b>${S.formatMinutes(sum.wake)}</b>` : 'No data',
    screen: `${sum.screenNights} ${sum.screenNights === 1 ? 'night' : 'nights'}${sum.screenInBed != null ? ` · avg <b>${Math.round(sum.screenInBed)} min</b>` : ''}`,
    hm: `${sum.logged}/${sum.days} days logged`,
  };

  const chartCard = (id, { tag = 'section', bodyClass = '' } = {}) =>
    collapsibleCard({
      id: `sleep.stats.${id}`,
      tag,
      titleHtml: charts[id].title,
      label: charts[id].label,
      summaryHtml: chartSummaries[id] || '',
      headClass: 'chart-card-head',
      headExtraHtml: `<button type="button" class="btn btn-sm chart-expand-btn" data-expand="${id}" title="Expand graph to fill page" aria-label="Expand ${esc(charts[id].label)}">${ico('maximize')} <span>Expand</span></button>`,
      bodyHtml: `<div id="c-${id}"${bodyClass ? ` class="${bodyClass}"` : ''}></div>`,
    });

  main.innerHTML = `
  <div class="page-head"><h1>${ico('chart')} Statistics</h1>
    <div class="seg ranges">${RANGES.map(([v, l]) => `<button class="${state.statsRange === v ? 'active' : ''}" data-r="${v}">${l}</button>`).join('')}</div></div>
  <p class="muted">${shortDate(keys[0])} → ${shortDate(keys.at(-1))} · ${sum.logged} of ${sum.days} days logged (${Math.round((sum.logged / sum.days) * 100)}%)</p>

  ${collapsibleCard({
    id: 'sleep.stats.summary',
    cardClass: 'stats-summary-card',
    titleHtml: `${ico('dashboard')} Period summary`,
    label: 'Period summary',
    summaryHtml: statsSummaryLine,
    bodyHtml: `
      <div class="tiles stats-summary-tiles">
        <div class="tile"><span>${ico('star')} Avg sleep score</span><b style="color:${scoreColor(sum.score)}">${sum.score == null ? '—' : Math.round(sum.score)}</b><small>out of 100</small></div>
        ${tile('sleepHours', sum.sleepHours, ' · avg/night')}
        ${tile('bedtime', sum.bedtime, ' · avg')}
        ${tile('wake', sum.wake, ' · avg')}
        ${tile('outOfBed', sum.outOfBed, ' · avg')}
        <div class="tile"><span>${ico('noScreen')} Screen in bed</span><b>${sum.screenNights}</b><small>nights · avg ${sum.screenInBed == null ? '—' : Math.round(sum.screenInBed)} min</small></div>
        <div class="tile"><span>${ico('alert')} Disrupted nights</span><b>${sum.disruptedNights}</b><small>in this period</small></div>
      </div>`,
  })}

  ${chartCard('score')}
  <section class="grid cards2">
    ${chartCard('sleep', { tag: 'div' })}
    ${chartCard('debt', { tag: 'div' })}
    ${chartCard('bed', { tag: 'div' })}
    ${chartCard('wake', { tag: 'div' })}
  </section>
  ${chartCard('screen')}

  <section class="card collapsible-card" id="weekly-summary-card" data-collapsible="sleep.stats.weekly" data-collapsible-label="Weekly summary"></section>
  ${chartCard('hm', { bodyClass: 'scroll-x' })}`;

  main.querySelectorAll('.ranges button[data-r]').forEach(
    (b) =>
      (b.onclick = () => {
        state.statsRange = b.dataset.r;
        renderStats();
      }),
  );

  const statsExpandHandlers = {};
  for (const [id, chart] of Object.entries(charts)) {
    const cardKey = `sleep.stats.${id}`;
    const draw = () => chart.render(document.getElementById(`c-${id}`), 220, { expanded: false });
    statsExpandHandlers[cardKey] = draw;
    if (isCardOpen(cardKey)) {
      draw();
    }
  }
  wireCollapsibles(main, statsExpandHandlers);

  function renderWeeklyCard() {
    const card = document.getElementById('weekly-summary-card');
    if (!card) return;
    const isGraph = state.weeklySummaryMode === 'graph';
    const open = isCardOpen('sleep.stats.weekly');
    charts.weekly = buildWeeklyChart(state.weeklySummaryMetric);
    card.classList.toggle('is-collapsed', !open);
    card.innerHTML = collapsibleCardInnerHtml({
      id: 'sleep.stats.weekly',
      titleHtml: `${ico('calendar')} Weekly summary`,
      label: 'Weekly summary',
      summaryHtml: `${loggedWeeksCount} ${loggedWeeksCount === 1 ? 'week' : 'weeks'} logged`,
      headClass: 'chart-card-head weekly-card-head',
      headExtraHtml: `
        <div class="weekly-card-controls">
          <div class="seg ranges weekly-mode-toggle" role="tablist" aria-label="Weekly summary view">
            <button type="button" role="tab" aria-selected="${!isGraph}" class="${!isGraph ? 'active' : ''}" data-weekly-mode="table">Table</button>
            <button type="button" role="tab" aria-selected="${isGraph}" class="${isGraph ? 'active' : ''}" data-weekly-mode="graph">Graph</button>
          </div>
          ${isGraph ? `<button type="button" class="btn btn-sm chart-expand-btn" data-expand="weekly" title="Expand graph to fill page" aria-label="Expand ${esc(charts.weekly.label)}">${ico('maximize')} <span>Expand</span></button>` : ''}
        </div>`,
      bodyHtml: isGraph
        ? `<div class="seg ranges weekly-metric-pills" role="tablist" aria-label="Weekly metric">${WEEKLY_SUMMARY_METRICS.map((m) => `<button type="button" role="tab" aria-selected="${state.weeklySummaryMetric === m.id}" class="${state.weeklySummaryMetric === m.id ? 'active' : ''}" data-weekly-metric="${m.id}">${esc(m.label)}</button>`).join('')}</div><div id="c-weekly"></div>`
        : `<div class="scroll-x">${weeklyTable(allWeeks)}</div>`,
    });

    const drawWeekly = () => {
      if (isGraph) {
        charts.weekly.render(document.getElementById('c-weekly'), 220, { expanded: false });
      }
    };
    wireCollapsibles(card, { 'sleep.stats.weekly': drawWeekly });

    card.querySelectorAll('[data-weekly-mode]').forEach((btn) => {
      btn.onclick = () => {
        const next = btn.dataset.weeklyMode;
        if (next === state.weeklySummaryMode) return;
        state.weeklySummaryMode = next;
        renderWeeklyCard();
      };
    });
    if (isGraph) {
      if (open) drawWeekly();
      card.querySelectorAll('[data-weekly-metric]').forEach((btn) => {
        btn.onclick = () => {
          const next = btn.dataset.weeklyMetric;
          if (next === state.weeklySummaryMetric) return;
          state.weeklySummaryMetric = next;
          renderWeeklyCard();
        };
      });
      const expandBtn = card.querySelector('[data-expand="weekly"]');
      if (expandBtn) {
        expandBtn.onclick = () => {
          state.expandedChart = 'weekly';
          openChartModal(charts.weekly, { keys });
        };
      }
    }
  }
  renderWeeklyCard();

  main.querySelectorAll('[data-expand]').forEach((btn) => {
    if (btn.dataset.expand === 'weekly') return;
    btn.onclick = () => {
      const id = btn.dataset.expand;
      if (!charts[id]) return;
      state.expandedChart = id;
      openChartModal(charts[id], { keys });
    };
  });

  if (state.expandedChart && charts[state.expandedChart]) {
    openChartModal(charts[state.expandedChart], { keys });
  }
}

function weeklyTable(allWeeks) {
  const weeks = allWeeks.filter((w) => w.logged).reverse();
  if (!weeks.length) return '<p class="muted">No logged weeks in this period.</p>';
  const o = state.settings.objectives;
  const cell = (metric, v) => {
    const st = S.tierStatus(v, S.tiers(o, metric));
    return `<td class="${st ? `t-${st}` : ''}">${v == null ? '—' : METRICS[metric].fmt(v)}</td>`;
  };
  return `<table class="table"><thead><tr><th>Week of</th><th>Logged</th><th>Score</th><th>Sleep</th><th>Bedtime</th><th>Wake</th><th>Out of bed</th><th>Screen nights</th><th>Disrupted</th></tr></thead><tbody>
  ${weeks
    .map(
      (w) => `<tr><td>${shortDate(w.week)}</td><td>${w.logged}/${w.days}</td>
    <td><b style="color:${scoreColor(w.score)}">${w.score == null ? '—' : Math.round(w.score)}</b></td>
    ${cell('sleepHours', w.sleepHours)}${cell('bedtime', w.bedtime)}${cell('wake', w.wake)}${cell('outOfBed', w.outOfBed)}
    <td>${w.screenNights}</td><td>${w.disruptedNights}</td></tr>`,
    )
    .join('')}
  </tbody></table>`;
}

// ---------------- history ----------------

function renderHistory() {
  const e = entries();
  const o = state.settings.objectives;
  const today = todayKey();
  const keys = S.nightLogKeys(e).reverse();
  const tierClass = (metric, val) => {
    const st = S.tierStatus(val, S.tiers(o, metric));
    return st ? `t-${st}` : '';
  };

  main.innerHTML = `<div class="page-head"><h1>${ico('history')} History</h1><input id="q" type="search" placeholder="Search notes or dates…"></div>
    <p class="muted">${keys.length} logged ${keys.length === 1 ? 'night' : 'nights'} (previous night's bedtime &amp; screen through that morning's wake-up). Click a row to view that day on the dashboard.</p>
    <div class="card scroll-x"><table class="table history" id="hist"></table></div>`;

  const draw = (q = '') => {
    const ql = q.trim().toLowerCase();
    const rows = keys.filter((k) => {
      if (!ql) return true;
      const prev = e[S.addDays(k, -1)] || {};
      const x = e[k] || {};
      return (
        k.includes(ql) ||
        shortDate(k).toLowerCase().includes(ql) ||
        [prev.screenNote, x.sleepNote].join(' ').toLowerCase().includes(ql)
      );
    });
    document.getElementById('hist').innerHTML =
      `<thead><tr><th>Date</th><th>Score</th><th>Bedtime</th><th>Screen</th><th>Sleep</th><th>Wake</th><th>Out of bed</th><th>Disrupted</th><th>Nap</th><th>Notes</th></tr></thead><tbody>
    ${
      rows
        .map((k) => {
          const prevKey = S.addDays(k, -1);
          const prev = e[prevKey] || {};
          const x = e[k] || {};
          const m = S.nightMetrics(e, k);
          const s = S.dayScore(e, k, state.settings)?.score;
          const napMin = S.napMinutes(x);
          const note = [prev.screenNote, x.sleepNote].filter(Boolean).join(' · ');
          const isTonight = k > today;
          const editKey = isTonight ? today : k;
          const oobCls = tierClass('outOfBed', m.outOfBed);
          const oobCell = x.outOfBed
            ? `${esc(x.outOfBed)}${m.outOfBed != null ? ` <small class="${oobCls || 'muted'}">(${Math.round(m.outOfBed)}m)</small>` : ''}`
            : '—';
          const screenCell =
            m.screenInBed === 0
              ? '<span title="0 min">✓</span>'
              : m.screenInBed != null
                ? `${Math.round(m.screenInBed)}m`
                : '—';
          const disruptedCell =
            x.disrupted === true
              ? `<span class="t-critical">Yes${x.disruptedMin > 0 ? ` (−${Math.round(x.disruptedMin)}m)` : ''}</span>`
              : x.disrupted === false
                ? '<span class="t-ideal">No</span>'
                : '—';
          const napCell =
            napMin == null ? '—' : napMin === 0 ? '<span class="muted">0m</span>' : `${Math.round(napMin)}m`;
          return `<tr data-k="${editKey}"><td>${shortDate(k)} <small class="muted">${k.slice(0, 4)}</small>${isTonight ? ' <span class="pill">Tonight</span>' : ''}</td><td><b style="color:${scoreColor(s)}">${s ?? '—'}</b></td>
        <td class="${tierClass('bedtime', m.bedtime)}">${S.formatBedtime(m.bedtime)}</td>
        <td class="${tierClass('screenInBed', m.screenInBed)}">${screenCell}</td>
        <td class="${tierClass('sleepHours', m.sleepHours)}">${S.formatHours(m.sleepHours)}</td>
        <td class="${tierClass('wake', m.wake)}">${esc(x.wake || '—')}</td>
        <td>${oobCell}</td>
        <td>${disruptedCell}</td>
        <td>${napCell}</td>
        <td class="note">${esc(note)}</td></tr>`;
        })
        .join('') || '<tr><td colspan="10" class="muted">Nothing found.</td></tr>'
    }</tbody>`;
  };
  draw();
  document.getElementById('q').oninput = (ev) => draw(ev.target.value);
  document.getElementById('hist').onclick = (ev) => {
    const tr = ev.target.closest('tr[data-k]');
    if (tr) location.hash = dashboardHash(tr.dataset.k);
  };
}

// ---------------- objectives / settings ----------------

const TIERED = [
  ['sleepHours', 'Sleep per night (hours)', 'number', 0.25],
  ['bedtime', 'Bedtime', 'time'],
  ['wake', 'Wake-up time', 'time'],
  ['outOfBed', 'Time to get out of bed (min)', 'number', 1],
  ['screenInBed', 'Screen in bed (min)', 'number', 5],
];

function renderGoals() {
  const { objectives: o } = state.settings;
  main.innerHTML = `
  <div class="settings-nav-top">
    <a class="btn btn-sm" href="#/settings/sleep">${ico('arrowLeft')} Sleep settings</a>
  </div>
  <div class="page-head"><h1>${ico('target')} Objectives</h1></div>
  <form id="goals">
    <section class="card">
      <h3>Nightly objectives</h3>
      <p class="muted small">Each day is scored from these thresholds: reaching <b class="t-ideal">ideal</b> = 100 pts, <b class="t-goal">goal</b> = 75 pts, <b class="t-critical">critical</b> or worse = 0 pts.</p>
      <div class="scroll-x"><table class="table goals-table"><thead><tr><th>Objective</th><th class="t-ideal">Ideal</th><th class="t-goal">Goal</th><th class="t-critical">Critical</th><th>Weight in score</th></tr></thead><tbody>
      ${TIERED.map(
        ([k, label, type, step]) => `<tr><td>${METRICS[k].icon} ${label}</td>
        ${['ideal', 'goal', 'critical'].map((t) => `<td><input type="${type}" ${step ? `step="${step}"` : ''} name="${k}.${t}" value="${esc(o[k]?.[t] ?? '')}" required></td>`).join('')}
        <td class="muted">${S.SCORE_WEIGHTS[k]}%</td></tr>`,
      ).join('')}
      </tbody></table></div>
    </section>

    <section class="card">
      <h3>Sleep debt</h3>
      <label>Sleep needed per night (hours)<input type="number" step="0.25" min="0" name="sleepNeed" value="${esc(o.sleepNeed ?? 7)}"></label>
    </section>

    <div class="actions sticky"><button type="button" class="btn" id="reset">Reset objectives to defaults</button><button class="btn primary big">${ico('save')} Save objectives</button></div>
  </form>`;

  const form = document.getElementById('goals');
  document.getElementById('reset').onclick = async () => {
    if (!confirm('Reset all sleep objectives to their default values?')) return;
    // Only drop the sleep objectives; Activity and archived settings are preserved.
    const resetPatch = Object.fromEntries(Object.keys(S.DEFAULT_SLEEP_OBJECTIVES).map((k) => [k, null]));
    await saveSettings({ objectives: resetPatch });
    toast('Objectives reset');
    renderGoals();
  };
  form.onsubmit = async (ev) => {
    ev.preventDefault();
    const f = new FormData(form);
    const num = (k) => (f.get(k) === '' || f.get(k) == null ? null : Number(f.get(k)));
    // Only patch sleep objectives so settings of removed features are preserved.
    const objectivesPatch = {};
    for (const [k, , type] of TIERED) {
      objectivesPatch[k] = Object.fromEntries(
        ['ideal', 'goal', 'critical'].map((t) => [t, type === 'time' ? f.get(`${k}.${t}`) : num(`${k}.${t}`)]),
      );
    }
    objectivesPatch.sleepNeed = num('sleepNeed');
    try {
      await saveSettings({ objectives: objectivesPatch });
      toast('Objectives saved');
    } catch (err) {
      toast(`Could not save: ${esc(err.message)}`, 'error');
    }
  };
}

// ---------------- profile ----------------

function renderProfile() {
  const { profile } = state.settings;
  main.innerHTML = `
  <div class="settings-hub">
    <div class="page-head"><h1>${ico('user')} Profile</h1></div>
    <p class="muted">Personal information used across Lifestyle Assistant.</p>

    <form id="profile-form" class="card" autocomplete="off">
      <h3>Personal info</h3>
      <label>Your name
        <input name="name" value="${esc(profile.name)}" placeholder="e.g. Alex" autocomplete="name">
      </label>
      <p class="muted small">Used in greetings on your home screen and category dashboards, and synced across your devices.</p>
      <div class="row" style="margin-top:14px">
        <button type="submit" class="btn primary">${ico('save')} Save profile</button>
      </div>
    </form>
  </div>`;

  const form = document.getElementById('profile-form');
  const doSave = async () => {
    const f = new FormData(form);
    try {
      await saveSettings({ profile: { name: String(f.get('name') || '').trim() } });
      toast('Profile saved');
    } catch (err) {
      toast(`Could not save: ${esc(err.message)}`, 'error');
    }
  };
  form.onsubmit = (ev) => {
    ev.preventDefault();
    doSave();
  };
  state.onSaveShortcut = doSave;
}

// ---------------- settings ----------------

function backendStatusBadge(info = store.getStatus()) {
  if (info.status === 'synced')
    return { cls: 'rem-badge-ok', label: info.pendingCount ? `Pending (${info.pendingCount})` : 'Synced' };
  if (info.status === 'syncing') return { cls: 'rem-badge-muted', label: 'Syncing…' };
  if (info.status === 'offline')
    return { cls: 'rem-badge-warn', label: info.pendingCount ? `Offline (${info.pendingCount})` : 'Offline' };
  if (info.status === 'auth-required') return { cls: 'rem-badge-warn', label: 'Token needed' };
  if (info.status === 'unconfigured') return { cls: 'rem-badge-warn', label: 'Not connected' };
  if (info.status === 'error') return { cls: 'rem-badge-err', label: 'Sync error' };
  return { cls: 'rem-badge-muted', label: 'Ready' };
}

function sleepRemindersStatusBadge() {
  if (!Reminders.isAndroidRemindersSupported()) {
    return '<span class="rem-badge rem-badge-muted">Android app</span>';
  }
  const prefs = Reminders.getReminderPrefs();
  const enabledCount = [prefs.windDownEnabled, prefs.bedtimeAlertEnabled, prefs.sleepGuardEnabled].filter(
    Boolean,
  ).length;
  return enabledCount > 0
    ? `<span class="rem-badge rem-badge-ok">${enabledCount} active</span>`
    : '<span class="rem-badge rem-badge-muted">All off</span>';
}

function androidPermissionsSummaryBadge(status = AndroidPermissions.getCachedPermissionsStatus()) {
  if (!AndroidPermissions.isAndroidPermissionsSupported()) {
    return '<span class="rem-badge rem-badge-muted">Android app</span>';
  }
  if (!status) {
    return '<span class="rem-badge rem-badge-muted">Checking…</span>';
  }
  const summary = P.summarizeAndroidPermissions(status);
  if (summary.allGranted) {
    return `<span class="rem-badge rem-badge-ok">${summary.grantedCount}/${summary.totalCount} allowed</span>`;
  }
  return `<span class="rem-badge rem-badge-warn">${summary.missingCount} needed</span>`;
}

function androidPermissionGroupBadge(evaluatedGroup, interactive) {
  if (!interactive) {
    const label = evaluatedGroup.totalCount === 1 ? '1 permission' : `${evaluatedGroup.totalCount} permissions`;
    return `<span class="rem-badge rem-badge-muted">${label}</span>`;
  }
  if (evaluatedGroup.allGranted) {
    return `<span class="rem-badge rem-badge-ok">${evaluatedGroup.grantedCount}/${evaluatedGroup.totalCount} allowed</span>`;
  }
  return `<span class="rem-badge rem-badge-warn">${evaluatedGroup.missingCount} needed</span>`;
}

function renderAndroidPermissionRowsHtml(evaluatedGroup, { interactive = true } = {}) {
  const permBadge = (ok) =>
    ok
      ? '<span class="rem-badge rem-badge-ok">Allowed</span>'
      : '<span class="rem-badge rem-badge-warn">Needs permission</span>';

  return evaluatedGroup.items
    .map((item) => {
      const badgeHtml = interactive
        ? permBadge(item.granted)
        : '<span class="rem-badge rem-badge-muted">Android app</span>';
      const actionLabel = interactive
        ? item.granted
          ? item.actionLabelWhenGranted
          : item.actionLabelWhenDenied
        : null;
      const btnCls = item.granted ? 'btn small' : 'btn small primary';
      const actionHtml = actionLabel
        ? `<button type="button" class="${btnCls}" data-perm-action="${esc(item.action)}">${esc(actionLabel)}</button>`
        : '';

      return `
      <div class="rem-perm-row">
        <div>
          <strong>${esc(item.label)}</strong> ${badgeHtml}
          <div class="small muted">${esc(item.description)}</div>
        </div>
        ${actionHtml}
      </div>`;
    })
    .join('');
}

function bindAndroidPermissionActions(container, onAfterAction) {
  if (!container) return;
  container.querySelectorAll('[data-perm-action]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const action = btn.dataset.permAction;
      if (!action) return;
      await AndroidPermissions.triggerAndroidPermissionAction(action);
      if (onAfterAction) await onAfterAction();
    });
  });
}

function refreshAndroidBadgeSlot(slotId) {
  if (!AndroidPermissions.isAndroidPermissionsSupported()) return;
  AndroidPermissions.getAndroidPermissionsStatus()
    .then((status) => {
      const slot = document.getElementById(slotId);
      if (slot) slot.innerHTML = androidPermissionsSummaryBadge(status);
    })
    .catch(() => {});
}

function renderSettings(section, sub) {
  if (section === 'sleep') {
    if (sub === 'objectives') {
      renderGoals();
      return;
    }
    if (sub === 'reminders') {
      renderSleepReminders();
      return;
    }
    renderSleepSettingsHub();
    return;
  }
  if (section === 'move' || section === 'activity') {
    renderActivityGoals();
    return;
  }
  if (section === 'android') {
    if (sub === 'permissions') {
      renderAndroidPermissions();
      return;
    }
    renderAndroidSettingsHub();
    return;
  }
  if (section === 'backend') {
    renderBackendSettings();
    return;
  }
  renderSettingsHub();
}

function renderSettingsHub() {
  const sleepBadge = sleepRemindersStatusBadge();
  const actObj = Act.activityObjectives(state.settings);
  const activityBadge = `<span class="rem-badge rem-badge-muted">${Act.formatCompactSteps(actObj.dailyGoal)}/day · ${Act.formatCompactSteps(actObj.weeklySteps)}/wk</span>`;
  const androidBadge = androidPermissionsSummaryBadge();
  const cfg = store.getConnectionConfig();
  const syncInfo = store.getStatus();
  const bBadge = backendStatusBadge(syncInfo);
  let serverLabel = cfg.isNative ? 'No server configured' : 'Same-origin server';
  if (cfg.serverUrl) {
    try {
      serverLabel = new URL(cfg.serverUrl).host || cfg.serverUrl;
    } catch {
      serverLabel = cfg.serverUrl;
    }
  }

  main.innerHTML = `
  <div class="settings-hub">
    <div class="page-head"><h1>${ico('settings')} Settings</h1></div>
    <p class="muted">Choose a settings category to configure this device.</p>

    <div class="settings-list">
      <a href="#/settings/sleep" class="settings-card">
        <span class="settings-card-ico is-sleep">${ico('moon')}</span>
        <div class="settings-card-body">
          <div class="settings-card-head">
            <h3>Sleep settings</h3>
            ${sleepBadge}
          </div>
          <p class="muted small">Sleep objectives, Android wind-down &amp; bedtime reminders, overnight sleep guard, and permissions.</p>
        </div>
        <span class="settings-card-arrow" aria-hidden="true">${ico('chevronRight')}</span>
      </a>

      <a href="#/settings/move" class="settings-card">
        <span class="settings-card-ico is-activity">${ico('activity')}</span>
        <div class="settings-card-body">
          <div class="settings-card-head">
            <h3>Move goals</h3>
            ${activityBadge}
          </div>
          <p class="muted small">Daily &amp; peak step goals, weekly volume and active-days rhythm, and distance estimates.</p>
        </div>
        <span class="settings-card-arrow" aria-hidden="true">${ico('chevronRight')}</span>
      </a>

      <a href="#/settings/android" class="settings-card">
        <span class="settings-card-ico is-android">${ico('smartphone')}</span>
        <div class="settings-card-body">
          <div class="settings-card-head">
            <h3>Android settings</h3>
            <span id="settings-android-badge">${androidBadge}</span>
          </div>
          <p class="muted small">Device-specific Android settings and centralized app permissions.</p>
        </div>
        <span class="settings-card-arrow" aria-hidden="true">${ico('chevronRight')}</span>
      </a>

      <a href="#/settings/backend" class="settings-card">
        <span class="settings-card-ico is-backend">${ico('server')}</span>
        <div class="settings-card-body">
          <div class="settings-card-head">
            <h3>Backend connection</h3>
            <span class="rem-badge ${bBadge.cls}">${esc(bBadge.label)}</span>
          </div>
          <p class="muted small">Server URL, API Bearer token, and multi-device synchronization · <span>${esc(serverLabel)}</span></p>
        </div>
        <span class="settings-card-arrow" aria-hidden="true">${ico('chevronRight')}</span>
      </a>
    </div>
  </div>`;

  refreshAndroidBadgeSlot('settings-android-badge');
}

function renderAndroidSettingsHub() {
  const androidBadge = androidPermissionsSummaryBadge();
  const groupTitles = P.listPermissionGroups().map((g) => g.title);
  const groupSummary = groupTitles.length ? `Currently used by: ${groupTitles.join(', ')}.` : '';

  main.innerHTML = `
  <div class="settings-hub">
    <div class="settings-nav-top">
      <a class="btn btn-sm" href="#/settings">${ico('arrowLeft')} Settings</a>
    </div>
    <div class="page-head">
      <h1>${ico('smartphone')} Android settings</h1>
    </div>
    <p class="muted">Settings specific to the Lifestyle Assistant Android app on this device.</p>

    <div class="settings-list">
      <a href="#/settings/android/permissions" class="settings-card">
        <span class="settings-card-ico is-permissions">${ico('shieldCheck')}</span>
        <div class="settings-card-body">
          <div class="settings-card-head">
            <h3>Permissions</h3>
            <span id="android-perms-hub-badge">${androidBadge}</span>
          </div>
          <p class="muted small">Centralized Android permissions requested across all features of the app. ${esc(groupSummary)}</p>
        </div>
        <span class="settings-card-arrow" aria-hidden="true">${ico('chevronRight')}</span>
      </a>
    </div>
  </div>`;

  refreshAndroidBadgeSlot('android-perms-hub-badge');
}

function renderAndroidPermissions() {
  const isAndroid = AndroidPermissions.isAndroidPermissionsSupported();
  const initialBadge = isAndroid
    ? androidPermissionsSummaryBadge()
    : '<span class="rem-badge rem-badge-muted">Android app only</span>';

  main.innerHTML = `
  <div class="settings-nav-top">
    <a class="btn btn-sm" href="#/settings/android">${ico('arrowLeft')} Android settings</a>
  </div>
  <div class="page-head">
    <h1>${ico('shieldCheck')} Permissions</h1>
    <span id="android-perms-page-badge">${initialBadge}</span>
  </div>
  <p class="muted">${
    isAndroid
      ? 'Manage all Android permissions requested by Lifestyle Assistant in one place. Status stays synchronized with each feature’s settings.'
      : 'Android permissions are managed directly inside the Lifestyle Assistant Android app on your phone or tablet. Below are all permissions requested across the app.'
  }</p>
  <div id="android-perms-content"></div>`;

  renderAndroidPermissionsContent();
}

async function renderAndroidPermissionsContent() {
  const host = document.getElementById('android-perms-content');
  if (!host) return;

  const isAndroid = AndroidPermissions.isAndroidPermissionsSupported();
  const status = isAndroid ? (await AndroidPermissions.getAndroidPermissionsStatus()) || {} : {};

  // Guard against route change while awaiting native status
  const currentHost = document.getElementById('android-perms-content');
  if (!currentHost || currentHost !== host) return;

  const summary = P.summarizeAndroidPermissions(status);
  const pageBadge = document.getElementById('android-perms-page-badge');
  if (pageBadge) {
    pageBadge.innerHTML = isAndroid
      ? androidPermissionsSummaryBadge(status)
      : '<span class="rem-badge rem-badge-muted">Android app only</span>';
  }

  currentHost.innerHTML = `
    ${summary.groups
      .map(
        (group) => `
      <section class="card perm-group-card">
        <div class="card-head">
          <div class="card-head-title">
            <h3>${ico(group.icon)} ${esc(group.title)}</h3>
            ${androidPermissionGroupBadge(group, isAndroid)}
          </div>
          ${
            group.settingsHref
              ? `<a class="btn btn-sm" href="${esc(group.settingsHref)}">${esc(group.settingsLabel || 'Open settings')} ${ico('chevronRight')}</a>`
              : ''
          }
        </div>
        <p class="muted small">${esc(group.description)}</p>
        <div class="rem-perms perm-group-list">
          ${renderAndroidPermissionRowsHtml(group, { interactive: isAndroid })}
        </div>
      </section>`,
      )
      .join('')}
    <p class="muted small perm-footnote">Permissions required by future app features will also appear here automatically.</p>`;

  if (isAndroid) {
    bindAndroidPermissionActions(currentHost, () => renderAndroidPermissionsContent());
  }
}

function renderSleepSettingsHub() {
  const o = state.settings.objectives;
  const objSummary = `${S.formatHours(o.sleepHours?.goal)} · Bed ${o.bedtime?.goal || '—'} · Wake ${o.wake?.goal || '—'}`;
  const remBadge = sleepRemindersStatusBadge();

  main.innerHTML = `
  <div class="page-head">
    <h1>${ico('settings')} Sleep settings</h1>
    <a class="btn btn-sm" href="#/settings">All settings ${ico('chevronRight')}</a>
  </div>
  <p class="muted">Choose what you want to configure for Sleep.</p>

  <div class="settings-choice-grid">
    <a href="#/settings/sleep/objectives" class="settings-choice-card">
      <div class="settings-choice-top">
        <span class="settings-choice-ico is-objectives">${ico('target')}</span>
        <span class="rem-badge rem-badge-muted">${esc(objSummary)}</span>
      </div>
      <div class="settings-choice-body">
        <h2>Objectives</h2>
        <p class="muted">Set your ideal, goal, and critical thresholds for sleep duration, bedtime, wake-up, out of bed, screen time, and sleep debt.</p>
      </div>
      <span class="settings-choice-foot">Edit objectives ${ico('chevronRight')}</span>
    </a>

    <a href="#/settings/sleep/reminders" class="settings-choice-card">
      <div class="settings-choice-top">
        <span class="settings-choice-ico is-sleep">${ico('bell')}</span>
        ${remBadge}
      </div>
      <div class="settings-choice-body">
        <h2>Sleep reminders</h2>
        <p class="muted">Configure the Android screen wind-down notification, full-screen bedtime alert, overnight sleep guard, and device permissions.</p>
      </div>
      <span class="settings-choice-foot">Manage reminders ${ico('chevronRight')}</span>
    </a>
  </div>`;
}

function renderSleepReminders() {
  const isAndroid = Reminders.isAndroidRemindersSupported();
  if (isAndroid) {
    main.innerHTML = `
    <div class="settings-nav-top">
      <a class="btn btn-sm" href="#/settings/sleep">${ico('arrowLeft')} Sleep settings</a>
    </div>
    <div class="page-head">
      <h1>${ico('bell')} Sleep reminders</h1>
    </div>
    <section class="card reminders-card" id="android-reminders-card"></section>`;
    renderAndroidRemindersCard();
    return;
  }

  const sched = R.computeReminderSchedule(state.settings.objectives, Reminders.getReminderPrefs());
  main.innerHTML = `
  <div class="settings-nav-top">
    <a class="btn btn-sm" href="#/settings/sleep">${ico('arrowLeft')} Sleep settings</a>
  </div>
  <div class="page-head">
    <h1>${ico('bell')} Sleep reminders</h1>
  </div>
  <section class="card">
    <div class="card-head">
      <h3>${ico('bell')} Android sleep reminders</h3>
      <span class="rem-badge rem-badge-muted">Android app only</span>
    </div>
    <p class="muted">Screen wind-down notifications, full-screen bedtime alerts, overnight Sleep Guard, and Android permissions are configured directly inside the Lifestyle Assistant Android app on your tablet or phone.</p>
    <div class="rem-list">
      <div class="rem-row">
        <div class="rem-info">
          <strong>Screen wind-down notification</strong>
          <p class="small muted">Default schedule from your sleep objectives: <b>${esc(sched.windDownTime || '—')}</b> (${sched.windDownLeadMin} min before Ideal bedtime ${esc(sched.idealBedtime)}).</p>
        </div>
      </div>
      <div class="rem-row">
        <div class="rem-info">
          <strong>Full-screen bedtime alert</strong>
          <p class="small muted">Default schedule from your sleep objectives: <b>${esc(sched.bedtimeAlertTime || '—')}</b> (${sched.bedtimeAlertLeadMin} min before Goal bedtime ${esc(sched.goalBedtime)}).</p>
        </div>
      </div>
      <div class="rem-row">
        <div class="rem-info">
          <strong>Overnight sleep guard</strong>
          <p class="small muted">Default window from your sleep objectives: <b>${esc(sched.sleepGuardStartTime || '—')}</b> to <b>${esc(sched.sleepGuardEndTime || '—')}</b>.</p>
        </div>
      </div>
    </div>
    <div class="row" style="margin-top:16px">
      <a class="btn" href="#/settings/sleep/objectives">${ico('target')} Edit sleep objectives</a>
      <a class="btn" href="#/settings/android/permissions">${ico('shieldCheck')} Android permissions</a>
    </div>
  </section>`;
}

function renderBackendSettings() {
  const cfg = store.getConnectionConfig();
  const syncInfo = store.getStatus();
  const lastSyncLabel = syncInfo.lastSyncedAt ? new Date(syncInfo.lastSyncedAt).toLocaleString() : 'Never';
  const badge = backendStatusBadge(syncInfo);

  main.innerHTML = `
  <div class="settings-nav-top">
    <a class="btn btn-sm" href="#/settings">${ico('arrowLeft')} Settings</a>
  </div>
  <div class="page-head">
    <h1>${ico('server')} Backend connection</h1>
    <span class="rem-badge ${badge.cls}">${esc(badge.label)}</span>
  </div>
  <section class="card">
    <div class="card-head">
      <h3>Server connection &amp; multi-device sync</h3>
      <span class="small muted">Rev ${syncInfo.lastSyncedRev} · Pending: ${syncInfo.pendingCount} · Last synced: ${esc(lastSyncLabel)}</span>
    </div>
    <p class="muted small">${
      cfg.isNative
        ? 'Enter your private Tailscale server URL (e.g. <code>https://lifestyle-assistant.&lt;tailnet&gt;.ts.net</code>) to synchronize this tablet with your server.'
        : 'Leave Server URL blank when opening this app directly from your server. On a tablet app, enter your Tailscale HTTPS URL.'
    }</p>
    <form id="conn-form" class="conn-form">
      <div class="grid cards2">
        <label>Server URL
          <input type="url" name="serverUrl" value="${esc(cfg.serverUrl)}" placeholder="${cfg.isNative ? 'https://lifestyle-assistant.tailnet.ts.net' : 'Same origin (blank)'}">
        </label>
        <label>API Bearer Token <span class="muted small">(optional)</span>
          <input type="password" name="apiToken" value="${esc(cfg.apiToken)}" placeholder="Leave blank if API_TOKEN is not set" autocomplete="off">
        </label>
      </div>
      <div class="row">
        <button type="submit" class="btn primary">${ico('save')} Save &amp; sync</button>
        <button type="button" class="btn" id="conn-test">Test connection</button>
        <button type="button" class="btn" id="conn-sync">Sync now</button>
      </div>
      <p class="muted small" id="conn-msg">Device ID: <code>${esc(cfg.clientId)}</code>${syncInfo.lastError ? ` · Last issue: ${esc(syncInfo.lastError)}` : ''}</p>
    </form>
  </section>`;

  const connForm = document.getElementById('conn-form');
  const connMsg = document.getElementById('conn-msg');
  connForm.onsubmit = async (ev) => {
    ev.preventDefault();
    const f = new FormData(connForm);
    const serverUrl = normalizeServerUrl(f.get('serverUrl'));
    const apiToken = String(f.get('apiToken') || '').trim();
    const res = await store.updateConnection({ serverUrl, apiToken });
    refreshStateFromStore();
    if (res.ok) {
      toast('Connected & synced!');
      renderBackendSettings();
    } else {
      const msg = res.status?.lastError || 'Could not sync with server';
      toast(esc(msg), 'warn');
      renderBackendSettings();
    }
  };
  document.getElementById('conn-test').onclick = async () => {
    const f = new FormData(connForm);
    const serverUrl = normalizeServerUrl(f.get('serverUrl'));
    const apiToken = String(f.get('apiToken') || '').trim();
    connMsg.textContent = 'Testing connection…';
    try {
      const h = await store.testConnection({ serverUrl, apiToken });
      if (h.authRequired && !h.authenticated) {
        connMsg.textContent = `Server v${h.version} reachable, but a valid API Bearer token is required.`;
        toast('Server reachable — valid API token required', 'warn');
      } else {
        connMsg.textContent = `Connected to server v${h.version} (rev ${h.serverRev ?? 0}${h.authRequired ? ', token verified' : ''}).`;
        toast('Connection successful!');
      }
    } catch (err) {
      connMsg.textContent = `Connection failed: ${err.message}`;
      toast(`Connection failed: ${esc(err.message)}`, 'error');
    }
  };
  document.getElementById('conn-sync').onclick = async () => {
    const ok = await store.syncNow();
    refreshStateFromStore();
    toast(ok ? 'Synced!' : store.getStatus().lastError || 'Offline — will sync when connected', ok ? 'ok' : 'warn');
    renderBackendSettings();
  };
}

async function renderAndroidRemindersCard() {
  const host = document.getElementById('android-reminders-card');
  if (!host || !Reminders.isAndroidRemindersSupported()) return;

  const prefs = Reminders.getReminderPrefs();
  const sched = R.computeReminderSchedule(state.settings.objectives, prefs);
  const status = (await AndroidPermissions.getAndroidPermissionsStatus()) || {};
  if (document.getElementById('android-reminders-card') !== host) return;
  const sleepPerms = P.evaluatePermissionGroup(P.getPermissionGroup('sleep'), status);

  const fmtNext = (ms) => {
    if (!ms) return 'Not scheduled';
    const d = new Date(ms);
    const today = S.toKey(new Date());
    const dayKey = S.toKey(d);
    const timeStr = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    if (dayKey === today) return `Tonight at ${timeStr}`;
    if (dayKey === S.addDays(today, 1)) return `Tomorrow at ${timeStr}`;
    return `${shortDate(dayKey)} at ${timeStr}`;
  };

  const timingSummary = (mode, leadMin, anchorTime, anchorLabel, triggerTime) => {
    if (mode === 'custom') return `Custom time: <b>${esc(triggerTime || '—')}</b>`;
    if (leadMin === 0) return `At <b>${esc(triggerTime || '—')}</b> (at ${anchorLabel} bedtime ${esc(anchorTime)})`;
    return `At <b>${esc(triggerTime || '—')}</b> (${leadMin} min before ${anchorLabel} bedtime ${esc(anchorTime)})`;
  };

  const windAnchorLabel = prefs.windDownMode === 'goal' ? 'Goal' : 'Ideal';
  const windAnchorTime = prefs.windDownMode === 'goal' ? sched.goalBedtime : sched.idealBedtime;
  const bedAnchorLabel = prefs.bedtimeAlertMode === 'ideal' ? 'Ideal' : 'Goal';
  const bedAnchorTime = prefs.bedtimeAlertMode === 'ideal' ? sched.idealBedtime : sched.goalBedtime;
  const guardStartLabel = prefs.sleepGuardStartMode === 'ideal' ? 'Ideal' : 'Goal';
  const guardStartAnchor = prefs.sleepGuardStartMode === 'ideal' ? sched.idealBedtime : sched.goalBedtime;
  const guardEndLabel = prefs.sleepGuardEndMode === 'goalWake' ? 'Goal wake-up' : 'Ideal wake-up';
  const guardEndAnchor = prefs.sleepGuardEndMode === 'goalWake' ? sched.goalWake : sched.idealWake;

  host.innerHTML = `
    <div class="card-head">
      <h3>${ico('bell')} Android sleep reminders</h3>
      <span class="small muted">This device only</span>
    </div>
    <p class="muted small">Wind-down and bedtime alerts automatically skip nights where you have already logged your bedtime.</p>

    <div class="rem-list">
      <div class="rem-row">
        <div class="rem-info">
          <label class="rem-toggle">
            <input type="checkbox" role="switch" class="rem-switch-input" id="rem-winddown-toggle" ${prefs.windDownEnabled ? 'checked' : ''}>
            <span class="rem-switch" aria-hidden="true"></span>
            <strong>Screen wind-down notification</strong>
          </label>
          <p class="small muted">${timingSummary(prefs.windDownMode, prefs.windDownLeadMin, windAnchorTime, windAnchorLabel, sched.windDownTime)}. ${prefs.windDownEnabled ? `Next: ${esc(fmtNext(status.nextWindDownAt))}.` : 'Off.'}</p>
          <div class="rem-timing-controls">
            <select id="rem-winddown-mode" aria-label="Wind-down reminder schedule">
              <option value="ideal" ${prefs.windDownMode === 'ideal' ? 'selected' : ''}>Before Ideal bedtime</option>
              <option value="goal" ${prefs.windDownMode === 'goal' ? 'selected' : ''}>Before Goal bedtime</option>
              <option value="custom" ${prefs.windDownMode === 'custom' ? 'selected' : ''}>Custom time</option>
            </select>
            ${
              prefs.windDownMode === 'custom'
                ? `<input type="time" id="rem-winddown-time" value="${esc(prefs.windDownCustomTime)}" aria-label="Custom wind-down notification time">`
                : `<label class="rem-min-field"><input type="number" id="rem-winddown-lead" min="0" max="240" step="5" value="${esc(prefs.windDownLeadMin)}"><span>min before</span></label>`
            }
          </div>
        </div>
        <div class="rem-actions">
          <button type="button" class="btn small" id="rem-test-winddown">Test</button>
        </div>
      </div>

      <div class="rem-row">
        <div class="rem-info">
          <label class="rem-toggle">
            <input type="checkbox" role="switch" class="rem-switch-input" id="rem-bedtime-toggle" ${prefs.bedtimeAlertEnabled ? 'checked' : ''}>
            <span class="rem-switch" aria-hidden="true"></span>
            <strong>Full-screen bedtime alert</strong>
          </label>
          <p class="small muted">${timingSummary(prefs.bedtimeAlertMode, prefs.bedtimeAlertLeadMin, bedAnchorTime, bedAnchorLabel, sched.bedtimeAlertTime)}. Silent with gentle vibration; only shown if your screen is on. ${prefs.bedtimeAlertEnabled ? `Next: ${esc(fmtNext(status.nextBedtimeAlertAt))}.` : 'Off.'}</p>
          <div class="rem-timing-controls">
            <select id="rem-bedtime-mode" aria-label="Bedtime alert schedule">
              <option value="goal" ${prefs.bedtimeAlertMode === 'goal' ? 'selected' : ''}>Before Goal bedtime</option>
              <option value="ideal" ${prefs.bedtimeAlertMode === 'ideal' ? 'selected' : ''}>Before Ideal bedtime</option>
              <option value="custom" ${prefs.bedtimeAlertMode === 'custom' ? 'selected' : ''}>Custom time</option>
            </select>
            ${
              prefs.bedtimeAlertMode === 'custom'
                ? `<input type="time" id="rem-bedtime-time" value="${esc(prefs.bedtimeAlertCustomTime)}" aria-label="Custom bedtime alert time">`
                : `<label class="rem-min-field"><input type="number" id="rem-bedtime-lead" min="0" max="120" step="1" value="${esc(prefs.bedtimeAlertLeadMin)}"><span>min before</span></label>`
            }
          </div>
        </div>
        <div class="rem-actions">
          <button type="button" class="btn small" id="rem-test-bedtime-now">Preview</button>
          <button type="button" class="btn small" id="rem-test-bedtime-5s" title="Triggers in 5 seconds so you can switch to another app or turn off the screen">Test in 5s</button>
        </div>
      </div>

      <div class="rem-row">
        <div class="rem-info">
          <label class="rem-toggle">
            <input type="checkbox" role="switch" class="rem-switch-input" id="rem-guard-toggle" ${prefs.sleepGuardEnabled ? 'checked' : ''}>
            <span class="rem-switch" aria-hidden="true"></span>
            <strong>Overnight sleep guard</strong>
            ${status.sleepGuardActive ? '<span class="rem-badge rem-badge-ok">Active now</span>' : ''}
          </label>
          <p class="small muted">Active from <b>${esc(sched.sleepGuardStartTime || '—')}</b> to <b>${esc(sched.sleepGuardEndTime || '—')}</b>. Shows <em>"You should be sleeping. You've told yourself you would."</em> on every screen wake &amp; unlock, updates bedtime if unlocked within 1h of bedtime, or logs night interruptions (including peeks) after 1h.</p>
          <div class="rem-guard-grid">
            <div class="rem-timing-controls">
              <span class="rem-timing-label">Start:</span>
              <select id="rem-guard-start-mode" aria-label="Sleep guard start schedule">
                <option value="goal" ${prefs.sleepGuardStartMode === 'goal' ? 'selected' : ''}>At/before Goal bedtime (${esc(sched.goalBedtime)})</option>
                <option value="ideal" ${prefs.sleepGuardStartMode === 'ideal' ? 'selected' : ''}>At/before Ideal bedtime (${esc(sched.idealBedtime)})</option>
                <option value="custom" ${prefs.sleepGuardStartMode === 'custom' ? 'selected' : ''}>Custom time</option>
              </select>
              ${
                prefs.sleepGuardStartMode === 'custom'
                  ? `<input type="time" id="rem-guard-start-time" value="${esc(prefs.sleepGuardStartCustomTime)}" aria-label="Custom sleep guard start time">`
                  : `<label class="rem-min-field"><input type="number" id="rem-guard-start-lead" min="0" max="120" step="5" value="${esc(prefs.sleepGuardStartLeadMin)}"><span>min before ${esc(guardStartLabel)} (${esc(guardStartAnchor)})</span></label>`
              }
            </div>
            <div class="rem-timing-controls">
              <span class="rem-timing-label">End:</span>
              <select id="rem-guard-end-mode" aria-label="Sleep guard end schedule">
                <option value="idealWake" ${prefs.sleepGuardEndMode === 'idealWake' ? 'selected' : ''}>Before Ideal wake-up (${esc(sched.idealWake)})</option>
                <option value="goalWake" ${prefs.sleepGuardEndMode === 'goalWake' ? 'selected' : ''}>Before Goal wake-up (${esc(sched.goalWake)})</option>
                <option value="custom" ${prefs.sleepGuardEndMode === 'custom' ? 'selected' : ''}>Custom time</option>
              </select>
              ${
                prefs.sleepGuardEndMode === 'custom'
                  ? `<input type="time" id="rem-guard-end-time" value="${esc(prefs.sleepGuardEndCustomTime)}" aria-label="Custom sleep guard end time">`
                  : `<label class="rem-min-field"><input type="number" id="rem-guard-end-lead" min="0" max="240" step="5" value="${esc(prefs.sleepGuardEndLeadMin)}"><span>min before ${esc(guardEndLabel)} (${esc(guardEndAnchor)})</span></label>`
              }
            </div>
          </div>
        </div>
        <div class="rem-actions">
          <button type="button" class="btn small" id="rem-test-guard">Preview</button>
        </div>
      </div>
    </div>

    <div class="rem-perms" id="sleep-rem-perms">
      <div class="rem-perms-head">
        <h4>Android permissions</h4>
        <a class="perm-central-link small" href="#/settings/android/permissions">All Android permissions ${ico('chevronRight')}</a>
      </div>
      ${renderAndroidPermissionRowsHtml(sleepPerms, { interactive: true })}
    </div>`;

  const saveAndRefresh = async (patch) => {
    Reminders.saveReminderPrefs(patch);
    const syncedStatus = await Reminders.syncAndroidReminders({ settings: state.settings, entries: entries() });
    if (syncedStatus) AndroidPermissions.setCachedPermissionsStatus(syncedStatus);
    renderAndroidRemindersCard();
  };

  document.getElementById('rem-winddown-toggle').onchange = (ev) =>
    saveAndRefresh({ windDownEnabled: ev.target.checked });
  document.getElementById('rem-bedtime-toggle').onchange = (ev) =>
    saveAndRefresh({ bedtimeAlertEnabled: ev.target.checked });
  document.getElementById('rem-guard-toggle').onchange = (ev) =>
    saveAndRefresh({ sleepGuardEnabled: ev.target.checked });

  document.getElementById('rem-winddown-mode').onchange = (ev) => {
    const mode = ev.target.value;
    const patch = { windDownMode: mode };
    if (mode === 'custom' && sched.windDownTime) patch.windDownCustomTime = sched.windDownTime;
    saveAndRefresh(patch);
  };
  document.getElementById('rem-bedtime-mode').onchange = (ev) => {
    const mode = ev.target.value;
    const patch = { bedtimeAlertMode: mode };
    if (mode === 'custom' && sched.bedtimeAlertTime) patch.bedtimeAlertCustomTime = sched.bedtimeAlertTime;
    saveAndRefresh(patch);
  };
  document.getElementById('rem-guard-start-mode').onchange = (ev) => {
    const mode = ev.target.value;
    const patch = { sleepGuardStartMode: mode };
    if (mode === 'custom' && sched.sleepGuardStartTime) patch.sleepGuardStartCustomTime = sched.sleepGuardStartTime;
    saveAndRefresh(patch);
  };
  document.getElementById('rem-guard-end-mode').onchange = (ev) => {
    const mode = ev.target.value;
    const patch = { sleepGuardEndMode: mode };
    if (mode === 'custom' && sched.sleepGuardEndTime) patch.sleepGuardEndCustomTime = sched.sleepGuardEndTime;
    saveAndRefresh(patch);
  };

  document.getElementById('rem-winddown-lead')?.addEventListener('change', (ev) => {
    saveAndRefresh({ windDownLeadMin: Number(ev.target.value) });
  });
  document.getElementById('rem-winddown-time')?.addEventListener('change', (ev) => {
    if (ev.target.value) saveAndRefresh({ windDownCustomTime: ev.target.value });
  });
  document.getElementById('rem-bedtime-lead')?.addEventListener('change', (ev) => {
    saveAndRefresh({ bedtimeAlertLeadMin: Number(ev.target.value) });
  });
  document.getElementById('rem-bedtime-time')?.addEventListener('change', (ev) => {
    if (ev.target.value) saveAndRefresh({ bedtimeAlertCustomTime: ev.target.value });
  });
  document.getElementById('rem-guard-start-lead')?.addEventListener('change', (ev) => {
    saveAndRefresh({ sleepGuardStartLeadMin: Number(ev.target.value) });
  });
  document.getElementById('rem-guard-start-time')?.addEventListener('change', (ev) => {
    if (ev.target.value) saveAndRefresh({ sleepGuardStartCustomTime: ev.target.value });
  });
  document.getElementById('rem-guard-end-lead')?.addEventListener('change', (ev) => {
    saveAndRefresh({ sleepGuardEndLeadMin: Number(ev.target.value) });
  });
  document.getElementById('rem-guard-end-time')?.addEventListener('change', (ev) => {
    if (ev.target.value) saveAndRefresh({ sleepGuardEndCustomTime: ev.target.value });
  });

  document.getElementById('rem-test-winddown').onclick = async () => {
    const res = await Reminders.testWindDownReminder();
    if (res?.sent) toast('Wind-down notification sent');
    else toast('Enable Notifications permission first', 'warn');
  };
  document.getElementById('rem-test-bedtime-now').onclick = async () => {
    await Reminders.testBedtimeAlertReminder(0);
  };
  document.getElementById('rem-test-bedtime-5s').onclick = async () => {
    await Reminders.testBedtimeAlertReminder(5);
    toast('Bedtime alert scheduled in 5s — switch apps or turn off screen to test');
  };
  document.getElementById('rem-test-guard').onclick = async () => {
    await Reminders.testSleepGuardScreen();
  };

  bindAndroidPermissionActions(document.getElementById('sleep-rem-perms'), () => renderAndroidRemindersCard());
}

// ---------------- data ----------------

function download(name, content, type) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([content], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

function renderData() {
  const keys = [...new Set([...loggedKeys(), ...activityLoggedKeys()])].sort();
  const syncInfo = store.getStatus();
  const lastSyncLabel = syncInfo.lastSyncedAt ? new Date(syncInfo.lastSyncedAt).toLocaleString() : 'Never';
  const badge = backendStatusBadge(syncInfo);
  main.innerHTML = `
  <div class="page-head"><h1>${ico('database')} Your data</h1></div>

  <section class="grid cards2">
    <div class="card">
      <h3>Export</h3>
      <p class="muted">${keys.length} days logged${keys.length ? ` (${shortDate(keys[0])} → ${shortDate(keys.at(-1))})` : ''}. Server data is stored in SQLite (<code>data/lifestyle.db</code>) with daily JSON backups in <code>data/backups/</code>, and cached locally on this device for offline use.</p>
      <div class="row"><button class="btn primary" id="exp-json">${ico('download')} Download JSON backup</button><button class="btn" id="exp-csv">${ico('download')} Export CSV (Excel)</button></div>
    </div>
    <div class="card">
      <h3>Import</h3>
      <p class="muted">Restore a JSON backup exported from this app. Matching dates are merged cleanly and synced across all devices.</p>
      <input type="file" id="imp" accept=".json,application/json">
      <p class="muted small">To import an Excel workbook in the original template format, run:<br><code>python tools/import_excel.py "path\\to\\Habits Template.xlsx"</code></p>
    </div>
  </section>

  <section class="card data-sync-strip">
    <div>
      <div class="data-sync-title">
        <strong>${ico('server')} Backend connection</strong>
        <span class="rem-badge ${badge.cls}">${esc(badge.label)}</span>
      </div>
      <p class="muted small">Rev ${syncInfo.lastSyncedRev} · Pending: ${syncInfo.pendingCount} · Last synced: ${esc(lastSyncLabel)}</p>
    </div>
    <div class="row">
      <button type="button" class="btn" id="data-sync-now">Sync now</button>
      <a class="btn primary" href="#/settings/backend">${ico('settings')} Backend settings</a>
    </div>
  </section>`;

  document.getElementById('data-sync-now').onclick = async () => {
    const ok = await store.syncNow();
    refreshStateFromStore();
    toast(ok ? 'Synced!' : store.getStatus().lastError || 'Offline — will sync when connected', ok ? 'ok' : 'warn');
    renderData();
  };

  document.getElementById('exp-json').onclick = () =>
    download(`lifestyle-backup-${todayKey()}.json`, JSON.stringify(state.doc, null, 2), 'application/json');
  document.getElementById('exp-csv').onclick = () => {
    const q = (v) => (v == null ? '' : /[",\n;]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
    const header = ['date', 'score', 'sleepHours', ...S.SLEEP_FIELDS, ...Act.ACTIVITY_FIELDS];
    const lines = keys.map((k) => {
      const x = entries()[k] || {};
      const sl = S.nightSleepHours(entries(), k);
      return [
        k,
        S.dayScore(entries(), k, state.settings)?.score,
        sl == null ? null : sl.toFixed(2),
        ...S.SLEEP_FIELDS.map((f) => (f === 'napMin' ? S.napMinutes(x) : x[f])),
        ...Act.ACTIVITY_FIELDS.map((f) => x[f]),
      ]
        .map(q)
        .join(',');
    });
    download(`lifestyle-${todayKey()}.csv`, `\ufeff${[header.map(q).join(','), ...lines].join('\n')}`, 'text/csv');
  };
  document.getElementById('imp').onchange = async (ev) => {
    const file = ev.target.files[0];
    if (!file) return;
    try {
      const doc = JSON.parse(await file.text());
      if (!doc.entries || typeof doc.entries !== 'object') throw new Error('No "entries" found in file');
      const n = Object.keys(doc.entries).length;
      if (!confirm(`Import ${n} days from ${file.name}? Matching dates will be updated.`)) return;
      const importSettings = Boolean(doc.settings && confirm('Also import objectives and profile from this file?'));
      const res = await store.importBackup(doc, { importSettings });
      refreshStateFromStore();
      const msg = res.mode === 'offline-queued' ? `Imported ${n} days offline (queued to sync)` : `Imported ${n} days`;
      toast(res.backup ? `${msg}. Previous data saved as ${esc(res.backup)}` : msg);
      renderData();
    } catch (err) {
      toast(`Import failed: ${esc(err.message)}`, 'error');
    }
  };
}

// ---------------- activity category ----------------

const DOW_SHORT = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const ACTIVITY_TREND_RANGES = [
  ['1w', '1 week'],
  ['4w', '4 weeks'],
  ['12w', '12 weeks'],
  ['26w', '6 months'],
  ['52w', '1 year'],
  ['logged', 'Logged period'],
  ['all', 'All time'],
];

function activityLevelColor(level) {
  if (level == null) return 'var(--border)';
  return ACTIVITY_LEVEL_COLORS[Math.max(0, Math.min(4, level))] || 'var(--act-0)';
}

function miniStepRing(progress, level, dayNum) {
  const size = 34;
  const stroke = 3.2;
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const p = Math.max(0, Math.min(1, progress || 0));
  const color = level == null ? 'transparent' : activityLevelColor(level);
  return `<span class="act-cal-ring-wrap">
    <svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" aria-hidden="true">
      <circle cx="${size / 2}" cy="${size / 2}" r="${r}" stroke-width="${stroke}" class="ring-bg" fill="none"/>
      ${level != null ? `<circle cx="${size / 2}" cy="${size / 2}" r="${r}" stroke-width="${stroke}" fill="none" stroke="${color}" stroke-linecap="round" stroke-dasharray="${c}" stroke-dashoffset="${c * (1 - Math.max(0.05, p))}" transform="rotate(-90 ${size / 2} ${size / 2})"/>` : ''}
    </svg>
    <span class="act-cal-day-num">${dayNum}</span>
  </span>`;
}

/**
 * Lightweight inline Steps Editor Modal used from Today's Progress, the Mon–Sun week strip,
 * and the Monthly Calendar — eliminates the need for a separate Log page.
 */
function openStepsModal({ key, onSaved }) {
  closeStampModal({ cancelled: false });
  const modal = document.createElement('div');
  modal.id = 'stamp-modal';
  modal.className = 'stamp-modal';
  modal.setAttribute('role', 'dialog');
  modal.setAttribute('aria-modal', 'true');
  modal.setAttribute('aria-labelledby', 'stamp-modal-title');
  document.body.appendChild(modal);

  const today = todayKey();
  let activeKey = isValidDateKey(key) && key <= today ? key : today;
  let busy = false;
  activeStampModal = { el: modal, onCancel: null };
  syncModalScrollLock();

  const renderModal = () => {
    const obj = Act.activityObjectives(state.settings);
    const currentSteps = Act.daySteps(entries(), activeKey);
    const isToday = activeKey === today;
    const isYesterday = activeKey === S.addDays(today, -1);
    const dateLabel = isToday ? 'Today' : isYesterday ? 'Yesterday' : shortDate(activeKey);
    const prevKey = S.addDays(activeKey, -1);
    const nextKey = S.addDays(activeKey, 1);

    const presets = [
      ...new Set([3000, 5000, obj.dailyGoal, ...(obj.stretchGoal ? [obj.stretchGoal] : []), 12000, 15000]),
    ]
      .filter((n) => n > 0)
      .sort((a, b) => a - b);

    modal.innerHTML = `
      <div class="stamp-modal-panel">
        <div class="stamp-modal-top">
          <div class="steps-modal-date-nav">
            <button type="button" class="btn btn-sm" id="steps-modal-prev" title="Previous day" aria-label="Previous day">←</button>
            <span class="stamp-time-pill">${ico('footprints')} ${esc(dateLabel)}</span>
            <button type="button" class="btn btn-sm" id="steps-modal-next" title="Next day" aria-label="Next day" ${nextKey > today ? 'disabled' : ''}>→</button>
          </div>
          <button type="button" class="stamp-modal-close" id="stamp-modal-close" aria-label="Close">${ico('x')}</button>
        </div>
        <div class="stamp-modal-head">
          <h2 id="stamp-modal-title">${currentSteps != null ? `Steps for ${esc(dateLabel)}` : `Log steps for ${esc(dateLabel)}`}</h2>
          <p>${esc(longDate(activeKey))}</p>
        </div>
        <form id="steps-quick-form" class="stamp-custom-form" autocomplete="off">
          <div class="stamp-custom-row">
            <input type="number" id="steps-quick-input" min="0" step="1" inputmode="numeric" value="${currentSteps != null ? esc(Math.round(currentSteps)) : ''}" placeholder="e.g. ${obj.dailyGoal}" required>
            <button type="submit" class="btn primary">${ico('check')} Save</button>
          </div>
        </form>
        <div id="steps-modal-preview" class="steps-modal-preview"></div>
        <div class="steps-modal-group">
          <span class="small muted">Quick add</span>
          <div class="stamp-duration-grid steps-add-grid">
            ${[500, 1000, 2500, 5000].map((d) => `<button type="button" class="stamp-dur-btn" data-add="${d}">+${d.toLocaleString()}</button>`).join('')}
          </div>
        </div>
        <div class="steps-modal-group">
          <span class="small muted">Quick set</span>
          <div class="stamp-duration-grid">
            ${presets.map((p) => `<button type="button" class="stamp-dur-btn" data-set="${p}">${p.toLocaleString()}</button>`).join('')}
          </div>
        </div>
        <div class="steps-modal-foot">
          ${currentSteps != null ? '<button type="button" class="btn danger btn-sm" id="steps-modal-clear">Clear day</button>' : '<span class="small muted">Rest days stay quiet — never marked as failures.</span>'}
          <button type="button" class="btn btn-sm" id="steps-modal-cancel">Close</button>
        </div>
      </div>`;

    const input = document.getElementById('steps-quick-input');
    const previewEl = document.getElementById('steps-modal-preview');

    const updateLivePreview = () => {
      const raw = input.value.trim();
      const val = raw === '' ? null : Number(raw);
      const valid = val != null && Number.isFinite(val) && val >= 0;
      const lvl = valid ? Act.stepIntensityLevel(val, obj) : null;
      const status = valid ? Act.stepStatus(val, obj) : null;
      const pct = valid ? Math.round((val / Math.max(1, obj.dailyGoal)) * 100) : 0;
      const dist = valid && obj.showDistance ? ` · ~${Act.formatDistance(val, obj)}` : '';
      const barMax = obj.stretchGoal && valid && val > obj.dailyGoal ? obj.stretchGoal : obj.dailyGoal;
      const barPct = valid ? Math.min(1, val / Math.max(1, barMax)) : 0;
      previewEl.innerHTML = `
        <div class="steps-modal-preview-top">
          <span>${valid ? `<b>${pct}%</b> of ${Act.formatSteps(obj.dailyGoal)} goal${dist}` : `Daily goal: <b>${Act.formatSteps(obj.dailyGoal)}</b>${obj.stretchGoal ? ` · Peak: ${Act.formatSteps(obj.stretchGoal)}` : ''}`}</span>
          <span class="small muted">${status ? Act.STEP_STATUS_LABELS[status] : 'Not logged'}</span>
        </div>
        ${progressBar(barPct, activityLevelColor(lvl))}`;
    };

    const commitSteps = async (valOrNull) => {
      if (busy) return;
      busy = true;
      modal.querySelectorAll('button, input').forEach((n) => {
        n.disabled = true;
      });
      try {
        const nextEntry = Act.mergeActivityLog(entries(), activeKey, { steps: valOrNull });
        await saveEntries({ [activeKey]: nextEntry });
        toast(valOrNull == null ? `Cleared steps for ${dateLabel}` : `Saved ${Act.formatSteps(valOrNull)} steps`);
        closeStampModal({ cancelled: false });
        if (onSaved) onSaved(activeKey);
      } catch (err) {
        busy = false;
        modal.querySelectorAll('button, input').forEach((n) => {
          n.disabled = false;
        });
        toast(`Could not save: ${esc(err.message)}`, 'error');
      }
    };

    document.getElementById('stamp-modal-close').onclick = () => closeStampModal({ cancelled: true });
    document.getElementById('steps-modal-cancel').onclick = () => closeStampModal({ cancelled: true });
    document.getElementById('steps-modal-prev').onclick = () => {
      activeKey = prevKey;
      renderModal();
    };
    document.getElementById('steps-modal-next').onclick = () => {
      if (nextKey <= today) {
        activeKey = nextKey;
        renderModal();
      }
    };
    const clearBtn = document.getElementById('steps-modal-clear');
    if (clearBtn) clearBtn.onclick = () => commitSteps(null);

    document.getElementById('steps-quick-form').onsubmit = (ev) => {
      ev.preventDefault();
      const raw = input.value.trim();
      const val = Number(raw);
      if (raw === '' || !Number.isFinite(val) || val < 0) {
        input.focus();
        return;
      }
      commitSteps(Math.round(val));
    };
    modal.querySelectorAll('[data-add]').forEach((btn) => {
      btn.onclick = () => {
        const cur = Number(input.value) || 0;
        input.value = String(Math.max(0, Math.round(cur + Number(btn.dataset.add))));
        updateLivePreview();
        input.focus();
      };
    });
    modal.querySelectorAll('[data-set]').forEach((btn) => {
      btn.onclick = () => commitSteps(Number(btn.dataset.set));
    });
    input.addEventListener('input', updateLivePreview);
    updateLivePreview();
    requestAnimationFrame(() => {
      input.focus();
      input.select();
    });
  };

  modal.onclick = (ev) => {
    if (ev.target === modal && !busy) closeStampModal({ cancelled: true });
  };
  renderModal();
}

function renderActivity(sub = 'overview', arg) {
  if (sub === 'trends' || sub === 'stats' || sub === 'history') {
    renderActivityTrends();
    return;
  }
  if (sub === 'log') {
    const key = isValidDateKey(arg) && arg <= todayKey() ? arg : todayKey();
    renderActivityOverview(key, { openEditorFor: key });
    return;
  }
  renderActivityOverview(arg);
}

function renderActivityOverview(focusKey, { openEditorFor = null, preserveWeek = false } = {}) {
  const today = todayKey();
  const viewDate = isValidDateKey(focusKey) && focusKey < today ? focusKey : today;
  const isPastDay = viewDate !== today;
  const obj = Act.activityObjectives(state.settings);
  const e = entries();
  const currentMonday = S.weekStart(today);

  if (!preserveWeek && isValidDateKey(focusKey) && focusKey <= today) {
    state.activityWeekStart = S.weekStart(focusKey);
  } else if (!preserveWeek || !state.activityWeekStart || state.activityWeekStart > currentMonday) {
    state.activityWeekStart = currentMonday;
  }

  const viewedMonday = state.activityWeekStart;
  const selectedDay = viewDate;
  const daySteps = Act.daySteps(e, viewDate);
  const dayStatus = Act.stepStatus(daySteps, obj);
  const thisWeek = Act.weekSummary(e, currentMonday, state.settings, today);
  const viewedWeek =
    viewedMonday === currentMonday ? thisWeek : Act.weekSummary(e, viewedMonday, state.settings, today);
  const wStreak = Act.weeklyStreak(e, state.settings, viewDate);
  const records = Act.activityRecords(e, state.settings, viewDate);
  const ins = Act.activityInsights(e, state.settings, viewDate);

  const name = state.settings.profile.name;
  const hour = new Date().getHours();
  const greet = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
  const yesterday = S.addDays(today, -1);
  const prevDay = S.addDays(viewDate, -1);
  const nextDay = S.addDays(viewDate, 1);
  const pastHeading =
    viewDate === yesterday
      ? 'Yesterday'
      : viewDate === S.addDays(today, -2)
        ? 'Day before yesterday'
        : shortDate(viewDate);
  const pastMessage =
    daySteps != null
      ? 'You are viewing a previously logged day — you can still update its steps or navigate to another date.'
      : 'You are viewing a past day (not logged yet) — tap below to log steps for this date.';

  // Selected day's progress bar & ring math
  const dayGoalPct = daySteps != null ? Math.round((daySteps / Math.max(1, obj.dailyGoal)) * 100) : 0;
  const barScale =
    obj.stretchGoal && daySteps != null && daySteps > obj.dailyGoal
      ? Math.max(obj.stretchGoal, daySteps)
      : obj.stretchGoal || obj.dailyGoal;
  const dayBarPct = daySteps != null ? Math.min(100, (daySteps / Math.max(1, barScale)) * 100) : 0;
  const goalMarkerPct = obj.stretchGoal ? Math.min(98, (obj.dailyGoal / Math.max(1, barScale)) * 100) : null;
  const ringProgress = daySteps != null ? Math.min(1, daySteps / Math.max(1, obj.dailyGoal)) : 0;
  const ringColor = dayStatus === 'stretch' ? '#93c5fd' : dayStatus === 'goal' ? '#6ee7b7' : '#ffffff';

  // Mon–Sun bar chart scale
  const maxWeekVal = Math.max(
    obj.stretchGoal ? obj.stretchGoal * 1.1 : obj.dailyGoal * 1.15,
    obj.dailyGoal * 1.15,
    ...viewedWeek.days.map((d) => d.steps || 0),
  );
  const goalLineBottomPct = Math.max(4, Math.min(96, (obj.dailyGoal / maxWeekVal) * 100));
  const peakLineBottomPct = obj.stretchGoal ? Math.max(4, Math.min(96, (obj.stretchGoal / maxWeekVal) * 100)) : null;
  const goalLabelBelow = peakLineBottomPct != null && peakLineBottomPct - goalLineBottomPct < 20;

  // Weekly pace label & semantic bar color (Red → Amber → Green → Blue)
  const weeklyStretchTarget = obj.stretchGoal ? obj.stretchGoal * 7 : null;
  const weeklyStretchMet = weeklyStretchTarget != null && viewedWeek.totalSteps >= weeklyStretchTarget;
  const paceRatio = viewedWeek.expectedToDate > 0 ? viewedWeek.totalSteps / viewedWeek.expectedToDate : 0;
  let paceBadgeHtml;
  let weeklyBarColor = 'var(--act-3)';
  if (weeklyStretchMet) {
    paceBadgeHtml = `<span class="pill pill-act-stretch">${ico('trophy')} Peak week reached!</span>`;
    weeklyBarColor = 'var(--act-stretch)';
  } else if (viewedWeek.weeklyGoalMet) {
    paceBadgeHtml = `<span class="pill pill-act-ok">${ico('trophy')} Weekly goal reached!</span>`;
    weeklyBarColor = 'var(--act-3)';
  } else if (viewedWeek.loggedDays === 0) {
    paceBadgeHtml = '<span class="pill pill-act-calm">No steps logged yet</span>';
  } else if (viewedWeek.isCurrentWeek) {
    if (viewedWeek.paceDelta >= 500) {
      paceBadgeHtml = `<span class="pill pill-act-ok">+${Act.formatSteps(viewedWeek.paceDelta)} ahead of pace</span>`;
      weeklyBarColor = 'var(--act-3)';
    } else if (viewedWeek.paceDelta <= -500) {
      const isCritical = paceRatio < 0.6;
      paceBadgeHtml = `<span class="pill ${isCritical ? 'pill-act-low' : 'pill-act-warn'}">${Act.formatSteps(Math.abs(viewedWeek.paceDelta))} behind pace</span>`;
      weeklyBarColor = isCritical ? 'var(--act-1)' : 'var(--act-2)';
    } else {
      paceBadgeHtml = '<span class="pill pill-act-ok">Right on pace</span>';
      weeklyBarColor = 'var(--act-3)';
    }
  } else {
    const pastCls = viewedWeek.progress >= 0.6 ? 'pill-act-warn' : 'pill-act-low';
    paceBadgeHtml = `<span class="pill ${pastCls}">${Math.round(viewedWeek.progress * 100)}% of weekly goal</span>`;
    weeklyBarColor =
      viewedWeek.progress >= 0.6 ? 'var(--act-2)' : viewedWeek.progress >= 0.25 ? 'var(--act-1)' : 'var(--act-0)';
  }

  const prevMonday = S.addDays(viewedMonday, -7);
  const nextMonday = S.addDays(viewedMonday, 7);
  const weekRangeLabel = `${shortDate(viewedWeek.weekStart)} – ${shortDate(viewedWeek.weekEnd)}`;

  const actWeekTitleText = viewedWeek.isCurrentWeek ? 'This week' : `Week of ${shortDate(viewedWeek.weekStart)}`;
  const actWeekSummary = `<b>${Act.formatSteps(viewedWeek.totalSteps)}</b> / ${Act.formatSteps(obj.weeklySteps)} steps · ${viewedWeek.activeDays}/${obj.activeDaysPerWeek} active`;
  const actStreakSummary = `<b>${wStreak.current}</b> ${wStreak.current === 1 ? 'week' : 'weeks'} · best ${wStreak.best}`;

  main.innerHTML = `
  ${connectionBannerHtml()}

  <section class="hero ${isPastDay ? 'hero-past' : 'hero-activity'} act-hero">
    ${
      isPastDay
        ? `
    <div class="hero-past-bar">
      <span class="hero-past-badge">${ico('history')} ${daySteps != null ? 'Previously logged day' : 'Past day'}</span>
      <div class="hero-day-nav">
        <a class="btn hero-ghost btn-sm" href="${activityOverviewHash(prevDay)}" title="Previous day" aria-label="Previous day">←</a>
        <input type="date" id="act-date-pick" class="hero-date-input" value="${viewDate}" max="${today}" aria-label="Choose overview date">
        <a class="btn hero-ghost btn-sm" href="${activityOverviewHash(nextDay)}" title="${nextDay === today ? 'Back to today' : 'Next day'}" aria-label="Next day">→</a>
      </div>
    </div>`
        : ''
    }
    <div class="act-hero-body">
      <div class="act-hero-left">
        <div class="act-hero-head">
          <h1>${isPastDay ? esc(pastHeading) : `${greet}${name ? `, ${esc(name)}` : ''}`}</h1>
          <p class="muted act-hero-date">${longDate(viewDate)}</p>
        </div>
        <button type="button" id="act-today-edit" class="act-hero-count-btn" title="${isPastDay ? 'Tap to log or update steps for this day' : "Tap to log or update today's steps"}">
          <span class="act-hero-count">${daySteps == null ? '—' : Act.formatSteps(daySteps)}</span>
          <span class="act-hero-target">/ ${Act.formatSteps(obj.dailyGoal)} steps</span>
        </button>
        <div class="act-hero-pills">
          ${dayStatus ? `<span class="act-hero-pill ${dayStatus === 'stretch' ? 'is-stretch' : dayStatus === 'goal' ? 'is-goal' : ''}">${dayStatus === 'stretch' ? ico('trophy') : dayStatus === 'goal' ? ico('checkCircle') : ico('footprints')} ${Act.STEP_STATUS_LABELS[dayStatus]}</span>` : ''}
          ${obj.showDistance && daySteps != null ? `<span class="act-hero-pill">~${Act.formatDistance(daySteps, obj)}</span>` : ''}
          ${obj.stretchGoal ? `<span class="act-hero-pill">Peak ${Act.formatSteps(obj.stretchGoal)}</span>` : ''}
        </div>
        <div class="act-hero-progress" aria-hidden="true">
          <div class="act-hero-progress-fill${dayStatus === 'stretch' ? ' is-stretch' : ''}" style="width:${dayBarPct.toFixed(1)}%"></div>
          ${goalMarkerPct != null ? `<span class="act-hero-progress-marker" style="left:${goalMarkerPct.toFixed(1)}%" title="Daily goal: ${Act.formatSteps(obj.dailyGoal)}"></span>` : ''}
        </div>
        <p class="act-hero-msg">${esc(isPastDay ? pastMessage : Act.activityOverviewMessage(daySteps, thisWeek, obj, records.totalLoggedDays > 0))}</p>
        ${
          isPastDay
            ? `
        <div class="hero-actions act-hero-actions">
          <a class="btn hero-ghost" href="#/move/overview">${ico('arrowLeft')} Back to today</a>
        </div>`
            : ''
        }
      </div>
      <div class="act-hero-right">
        <button type="button" id="act-today-ring" class="act-hero-ring-btn" title="${isPastDay ? 'Log or edit steps for this day' : "Log or edit today's steps"}" aria-label="${isPastDay ? 'Log or edit steps for this day' : "Log or edit today's steps"}">
          ${ring(ringProgress, { size: 112, stroke: 9, color: ringColor, label: daySteps == null ? 'Log' : `${dayGoalPct}%`, sub: daySteps == null ? (isPastDay ? 'day' : 'today') : 'of goal' })}
        </button>
        <button type="button" id="act-today-btn" class="btn primary">${ico('footprints')} ${daySteps != null ? (isPastDay ? 'Edit this day' : 'Update steps') : isPastDay ? 'Log this day' : 'Log steps'}</button>
      </div>
    </div>
  </section>

  ${collapsibleCard({
    id: 'move.overview.week',
    cardClass: 'act-week-card',
    titleHtml: `${ico('activity')} ${esc(actWeekTitleText)} <small class="muted collapsible-title-sub">${weekRangeLabel}</small>`,
    label: actWeekTitleText,
    summaryHtml: actWeekSummary,
    headExtraHtml: `
      <div class="act-week-nav">
        <button type="button" class="btn btn-sm" id="act-week-prev" title="Previous week" aria-label="Previous week">←</button>
        ${!viewedWeek.isCurrentWeek ? '<button type="button" class="btn btn-sm" id="act-week-now">This week</button>' : ''}
        <button type="button" class="btn btn-sm" id="act-week-next" title="Next week" aria-label="Next week" ${nextMonday > currentMonday ? 'disabled' : ''}>→</button>
      </div>`,
    bodyHtml: `
      <div class="act-pace-box">
        <div class="act-pace-top">
          <div class="act-pace-total" data-testid="move-week-total">
            <strong>${Act.formatSteps(viewedWeek.totalSteps)}</strong>
            <span class="muted">/ ${Act.formatSteps(obj.weeklySteps)} steps</span>
            ${obj.showDistance && viewedWeek.totalSteps > 0 ? `<span class="small muted">· ~${Act.formatDistance(viewedWeek.totalSteps, obj)}</span>` : ''}
          </div>
          <div class="act-pace-pills">
            ${paceBadgeHtml}
            <span class="pill ${viewedWeek.activeDaysGoalMet ? 'pill-act-ok' : 'pill-act-calm'}">${ico('checkCircle')} ${viewedWeek.activeDays}/${obj.activeDaysPerWeek} active ${obj.activeDaysPerWeek === 1 ? 'day' : 'days'}</span>
          </div>
        </div>
        ${progressBar(viewedWeek.progress, weeklyBarColor)}
      </div>

      <div class="act-week-strip">
        ${
          peakLineBottomPct != null
            ? `
        <div class="act-week-goal-line act-week-peak-line" style="bottom:calc(49px + (var(--track-h, 118px) - 4px) * ${(peakLineBottomPct / 100).toFixed(4)})">
          <span>Peak ${Act.formatCompactSteps(obj.stretchGoal)}</span>
        </div>`
            : ''
        }
        <div class="act-week-goal-line${goalLabelBelow ? ' is-below' : ''}" style="bottom:calc(49px + (var(--track-h, 118px) - 4px) * ${(goalLineBottomPct / 100).toFixed(4)})">
          <span>Goal ${Act.formatCompactSteps(obj.dailyGoal)}</span>
        </div>
        ${viewedWeek.days
          .map((d) => {
            const hPct = d.logged ? Math.max(6, Math.min(100, (d.steps / maxWeekVal) * 100)) : 0;
            const barCls = d.level != null ? `act-level-${d.level}` : '';
            const colCls = [
              'act-day-col',
              d.logged ? 'has-data' : '',
              d.isToday ? 'is-today' : '',
              selectedDay === d.key ? 'is-selected' : '',
            ]
              .filter(Boolean)
              .join(' ');
            const tip = d.isFuture
              ? `${shortDate(d.key)} (upcoming)`
              : d.key === viewDate
                ? `${shortDate(d.key)}: ${d.logged ? `${Act.formatSteps(d.steps)} steps` : 'not logged'} (selected)`
                : d.logged
                  ? `${shortDate(d.key)}: ${Act.formatSteps(d.steps)} steps — view day`
                  : `${shortDate(d.key)}: not logged — view day`;
            return `<button type="button" class="${colCls}" data-view-day="${d.key}" title="${esc(tip)}" ${d.isFuture ? 'disabled' : ''}>
            <span class="act-day-val">${d.logged ? Act.formatCompactSteps(d.steps) : '—'}</span>
            <span class="act-day-track">
              <span class="act-day-bar ${barCls}" style="height:${hPct.toFixed(1)}%"></span>
            </span>
            <span class="act-day-lbl">
              <strong>${DOW_SHORT[d.dowIndex]}</strong>
              <small>${S.fromKey(d.key).getDate()}</small>
            </span>
          </button>`;
          })
          .join('')}
      </div>

      <div class="act-week-foot">
        <span class="small muted">Tap any day bar to view that day on Overview.</span>
        ${ACTIVITY_HEATMAP_LEGEND}
      </div>`,
  })}

  ${collapsibleCard({
    id: 'move.overview.streak',
    cardClass: 'act-streak-card',
    titleHtml: `${ico('flame')} Weekly consistency`,
    label: 'Weekly consistency',
    summaryHtml: actStreakSummary,
    bodyHtml: `
      <div class="act-streak-row">
        <div class="act-streak-hero">
          <span class="act-streak-badge">${ico('flame')}</span>
          <div>
            <div class="act-streak-num">${wStreak.current} ${wStreak.current === 1 ? 'week' : 'weeks'}</div>
            <div class="small muted">Best: <b>${wStreak.best}</b> ${wStreak.best === 1 ? 'week' : 'weeks'} · ${wStreak.totalGoalWeeks} goal ${wStreak.totalGoalWeeks === 1 ? 'week' : 'weeks'} total</div>
          </div>
        </div>
        <p class="small muted act-streak-note">Hit either your <b>${Act.formatSteps(obj.weeklySteps)}</b> weekly steps target or <b>${obj.activeDaysPerWeek}</b> active days/week — planned rest days never break your streak.</p>
      </div>`,
  })}

  ${
    ins.length
      ? collapsibleCard({
          id: 'move.overview.insights',
          titleHtml: `${ico('bulb')} Move insights`,
          label: 'Move insights',
          summaryHtml: `${ins.length} ${ins.length === 1 ? 'insight' : 'insights'}`,
          bodyHtml: `<ul class="insights">${ins.map((i) => `<li class="${i.good ? 'good' : 'bad'}">${i.good ? '▲' : '▼'} ${esc(i.text)}</li>`).join('')}</ul>`,
        })
      : ''
  }`;

  wireCollapsibles(main);

  const actDatePick = document.getElementById('act-date-pick');
  if (actDatePick) {
    actDatePick.onchange = (ev) => {
      if (ev.target.value) location.hash = activityOverviewHash(ev.target.value);
    };
  }

  const openEditor = (k) =>
    openStepsModal({
      key: k,
      onSaved: () => renderActivityOverview(isPastDay ? viewDate : null, { preserveWeek: true }),
    });

  document.getElementById('act-today-edit').onclick = () => openEditor(viewDate);
  document.getElementById('act-today-ring').onclick = () => openEditor(viewDate);
  document.getElementById('act-today-btn').onclick = () => openEditor(viewDate);

  document.getElementById('act-week-prev').onclick = () => {
    state.activityWeekStart = prevMonday;
    renderActivityOverview(isPastDay ? viewDate : null, { preserveWeek: true });
  };
  document.getElementById('act-week-next').onclick = () => {
    if (nextMonday <= currentMonday) {
      state.activityWeekStart = nextMonday;
      renderActivityOverview(isPastDay ? viewDate : null, { preserveWeek: true });
    }
  };
  const nowWeekBtn = document.getElementById('act-week-now');
  if (nowWeekBtn) {
    nowWeekBtn.onclick = () => {
      state.activityWeekStart = currentMonday;
      renderActivityOverview(isPastDay ? viewDate : null, { preserveWeek: true });
    };
  }

  main.querySelectorAll('[data-view-day]').forEach((btn) => {
    btn.onclick = () => {
      location.hash = activityOverviewHash(btn.dataset.viewDay);
    };
  });

  if (openEditorFor) {
    openEditor(openEditorFor);
  }
}

function activityTrendDateBounds(range) {
  const today = todayKey();
  const all = activityLoggedKeys();
  if (range === 'logged' && all.length) {
    return { start: all[0], end: all.at(-1) };
  }
  if (range === 'all' && all.length) {
    return { start: all[0] < today ? all[0] : today, end: today };
  }
  const weeks = range === '52w' ? 52 : range === '26w' ? 26 : range === '4w' ? 4 : range === '1w' ? 1 : 12;
  const start = S.addDays(S.weekStart(today), -(weeks - 1) * 7);
  return { start, end: today };
}

function renderActivityTrends() {
  const today = todayKey();
  const todayDate = S.fromKey(today);
  const e = entries();
  const obj = Act.activityObjectives(state.settings);
  const allKeys = activityLoggedKeys();

  if (state.activityCalYear == null || state.activityCalMonth == null) {
    const curMonthPrefix = today.slice(0, 7);
    const hasCurrentMonth = allKeys.some((k) => k.startsWith(curMonthPrefix));
    const anchor = hasCurrentMonth || !allKeys.length ? todayDate : S.fromKey(allKeys.at(-1));
    state.activityCalYear = anchor.getFullYear();
    state.activityCalMonth = anchor.getMonth();
  }

  const cal = Act.monthCalendarData(e, state.activityCalYear, state.activityCalMonth, state.settings, today);
  const monthName = new Date(cal.year, cal.month, 1).toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
  const isCurrentMonth = cal.year === todayDate.getFullYear() && cal.month === todayDate.getMonth();

  const bounds = activityTrendDateBounds(state.activityTrendsRange);
  const dailyKeys = S.dateRange(bounds.start, bounds.end);
  const weeklySeries = Act.activityWeeklySeries(e, state.settings, bounds.start, bounds.end, today);
  const weekKeys = weeklySeries.map((w) => w.weekStart);
  const weekTotals = weeklySeries.map((w) => (w.loggedDays > 0 ? w.totalSteps : null));
  const dailySteps = dailyKeys.map((k) => Act.daySteps(e, k));
  const rangeLabel = ACTIVITY_TREND_RANGES.find(([v]) => v === state.activityTrendsRange)?.[1] || 'Selected period';
  const isAllTimeRange = state.activityTrendsRange === 'all';
  const records = Act.activityRecords(e, state.settings, today, bounds);
  const wStreak = Act.weeklyStreak(e, state.settings, today, bounds);
  const periodAvg = records.totalLoggedDays > 0 ? Math.round(records.totalSteps / records.totalLoggedDays) : null;

  const charts = {
    weekly: {
      title: `${ico('activity')} Weekly volume`,
      label: 'Weekly volume',
      kind: 'time',
      legend: [
        ...(obj.stretchGoal ? [{ name: 'Peak week', color: 'var(--act-stretch)' }] : []),
        { name: 'Weekly goal met', color: 'var(--act-3)' },
        { name: 'Active days met', color: 'var(--act-4)' },
        { name: 'Moderate', color: 'var(--act-2)' },
        { name: 'Light / sedentary', color: 'var(--act-1)' },
      ],
      render: (el, height) =>
        timeChart(el, {
          height,
          keys: weekKeys,
          yMin: 0,
          yFormat: (v) => Act.formatCompactSteps(v),
          xTooltipFormat: (k) => `Week of ${shortDate(k)}`,
          refs: [
            ...(obj.stretchGoal
              ? [
                  {
                    y: obj.stretchGoal * 7,
                    label: `peak ${Act.formatCompactSteps(obj.stretchGoal * 7)}`,
                    color: 'var(--act-stretch)',
                  },
                ]
              : []),
            {
              y: obj.weeklySteps,
              label: `weekly goal ${Act.formatCompactSteps(obj.weeklySteps)}`,
              color: 'var(--act-3)',
            },
          ],
          series: [
            {
              name: 'Weekly steps',
              type: 'bar',
              values: weekTotals,
              color: 'var(--act-3)',
              colorAt: (_v, i) => {
                const w = weeklySeries[i];
                if (!w) return 'var(--act-1)';
                if (obj.stretchGoal && w.totalSteps >= obj.stretchGoal * 7) return 'var(--act-stretch)';
                if (w.weeklyGoalMet) return 'var(--act-3)';
                if (w.activeDaysGoalMet) return 'var(--act-4)';
                if (w.progress >= 0.6) return 'var(--act-2)';
                return w.progress >= 0.25 ? 'var(--act-1)' : 'var(--act-0)';
              },
            },
          ],
        }),
    },
    daily: {
      title: `${ico('footprints')} Daily steps`,
      label: 'Daily steps',
      kind: 'time',
      legend: [
        { name: 'Steps', color: 'var(--act-3)' },
        { name: '7-day avg', color: 'var(--accent)', line: true },
      ],
      render: (el, height) =>
        timeChart(el, {
          height,
          keys: dailyKeys,
          yMin: 0,
          yFormat: (v) => Act.formatSteps(v),
          refs: [
            ...(obj.stretchGoal
              ? [
                  {
                    y: obj.stretchGoal,
                    label: `peak ${Act.formatCompactSteps(obj.stretchGoal)}`,
                    color: 'var(--act-stretch)',
                  },
                ]
              : []),
            { y: obj.dailyGoal, label: `goal ${Act.formatCompactSteps(obj.dailyGoal)}`, color: 'var(--act-3)' },
          ],
          series: [
            {
              name: 'Steps',
              type: 'bar',
              values: dailySteps,
              color: 'var(--act-3)',
              colorAt: (v) => activityLevelColor(Act.stepIntensityLevel(v, obj)),
            },
            {
              name: '7-day avg',
              values: movingAverage(dailySteps),
              color: 'var(--accent)',
              dots: false,
              connectGaps: true,
            },
          ],
        }),
    },
  };

  const loggedTrendWeeks = weeklySeries.filter((w) => w.loggedDays > 0).length;
  const calSummary = cal.loggedDays
    ? `<b>${Act.formatSteps(cal.totalSteps)}</b> steps · ${cal.activeDays} active ${cal.activeDays === 1 ? 'day' : 'days'}`
    : 'No logs yet';
  const recordsSummary =
    [
      records.bestDay ? `Best day <b>${Act.formatSteps(records.bestDay.steps)}</b>` : null,
      records.totalSteps ? `Total <b>${Act.formatCompactSteps(records.totalSteps)}</b>` : null,
    ]
      .filter(Boolean)
      .join(' · ') || esc(rangeLabel);
  const trendChartSummaries = {
    weekly: `${loggedTrendWeeks} active ${loggedTrendWeeks === 1 ? 'week' : 'weeks'}`,
    daily: periodAvg != null ? `avg <b>${Act.formatSteps(periodAvg)}</b>/day` : 'No data',
  };

  const chartCard = (id) =>
    collapsibleCard({
      id: `move.trends.${id}`,
      titleHtml: charts[id].title,
      label: charts[id].label,
      summaryHtml: trendChartSummaries[id] || '',
      headClass: 'chart-card-head',
      headExtraHtml: `<button type="button" class="btn btn-sm chart-expand-btn" data-expand="${id}" title="Expand graph to fill page" aria-label="Expand ${esc(charts[id].label)}">${ico('maximize')} <span>Expand</span></button>`,
      bodyHtml: `<div id="c-act-${id}"></div>`,
    });

  main.innerHTML = `
  <div class="page-head">
    <h1>${ico('calendar')} Calendar &amp; Trends</h1>
  </div>

  ${collapsibleCard({
    id: 'move.trends.calendar',
    cardClass: 'act-cal-card',
    titleHtml: `${ico('calendar')} ${esc(monthName)}`,
    label: monthName,
    summaryHtml: calSummary,
    headExtraHtml: `
      <div class="act-week-nav">
        <button type="button" class="btn btn-sm" id="act-cal-prev" title="Previous month" aria-label="Previous month">←</button>
        ${!isCurrentMonth ? '<button type="button" class="btn btn-sm" id="act-cal-today">This month</button>' : ''}
        <button type="button" class="btn btn-sm" id="act-cal-next" title="Next month" aria-label="Next month" ${isCurrentMonth ? 'disabled' : ''}>→</button>
      </div>`,
    bodyHtml: `
      <div class="act-cal-summary">
        <div class="act-cal-stat">
          <span>Month total</span>
          <b>${cal.loggedDays ? Act.formatSteps(cal.totalSteps) : '—'}</b>
          <small>${obj.showDistance && cal.totalSteps > 0 ? `~${Act.formatDistance(cal.totalSteps, obj)}` : `${cal.loggedDays} ${cal.loggedDays === 1 ? 'day' : 'days'} logged`}</small>
        </div>
        <div class="act-cal-stat">
          <span>Active days</span>
          <b style="color:var(--act-3)">${cal.activeDays}</b>
          <small>≥ ${Act.formatSteps(obj.dailyGoal)} steps</small>
        </div>
        <div class="act-cal-stat">
          <span>Daily average</span>
          <b>${cal.avgSteps != null ? Act.formatSteps(cal.avgSteps) : '—'}</b>
          <small>${cal.stretchDays > 0 ? `${cal.stretchDays} peak ${cal.stretchDays === 1 ? 'day' : 'days'}` : 'logged days'}</small>
        </div>
        <div class="act-cal-stat">
          <span>Best day</span>
          <b>${cal.bestDay ? Act.formatSteps(cal.bestDay.steps) : '—'}</b>
          <small>${cal.bestDay ? shortDate(cal.bestDay.key) : 'no logs yet'}</small>
        </div>
      </div>

      <div class="act-cal-dow">${DOW_SHORT.map((d) => `<span>${d}</span>`).join('')}</div>
      <div class="act-cal-grid">
        ${cal.cells
          .map((c) => {
            if (c.blank) return '<div class="act-cal-cell is-blank" aria-hidden="true"></div>';
            const cls = ['act-cal-cell', c.logged ? 'has-data' : '', c.isToday ? 'is-today' : '']
              .filter(Boolean)
              .join(' ');
            const tip = c.isFuture
              ? `${shortDate(c.key)} (upcoming)`
              : c.logged
                ? `${shortDate(c.key)}: ${Act.formatSteps(c.steps)} steps — view day`
                : `${shortDate(c.key)}: not logged — view day`;
            return `<button type="button" class="${cls}" data-cal-day="${c.key}" title="${esc(tip)}" ${c.isFuture ? 'disabled' : ''}>
            ${miniStepRing(c.goalProgress, c.level, c.day)}
            <span class="act-cal-steps">${c.logged ? Act.formatCompactSteps(c.steps) : '—'}</span>
          </button>`;
          })
          .join('')}
      </div>

      <div class="act-cal-foot">
        <span class="small muted">Tap any day to view it on Overview.</span>
        ${ACTIVITY_HEATMAP_LEGEND}
      </div>`,
  })}

  <div class="page-head" style="margin-top:20px">
    <h2>${ico('chart')} Volume &amp; trends</h2>
    <div class="seg ranges">${ACTIVITY_TREND_RANGES.map(([v, l]) => `<button type="button" class="${state.activityTrendsRange === v ? 'active' : ''}" data-r="${v}">${l}</button>`).join('')}</div>
  </div>
  <p class="muted small">${shortDate(bounds.start)} → ${shortDate(bounds.end)} · ${loggedTrendWeeks} active ${loggedTrendWeeks === 1 ? 'week' : 'weeks'}</p>

  ${chartCard('weekly')}
  ${chartCard('daily')}

  ${collapsibleCard({
    id: 'move.trends.records',
    cardClass: 'act-records-card',
    titleHtml: `${ico('trophy')} Milestones &amp; records`,
    label: 'Milestones & records',
    summaryHtml: recordsSummary,
    headExtraHtml: `<span class="small muted">${esc(rangeLabel)}</span>`,
    bodyHtml: `
      <div class="act-records-list">
        ${records.bestDay ? `<a href="${activityOverviewHash(records.bestDay.key)}" class="act-record-row" title="View ${shortDate(records.bestDay.key)}">` : '<div class="act-record-row">'}
          <span class="act-record-left">
            <span class="act-record-ico">${ico('trophy')}</span>
            <span><strong>Best day</strong><br><small class="muted">${records.bestDay ? shortDate(records.bestDay.key) : 'No logs in period'}</small></span>
          </span>
          <span class="act-record-right">
            <b>${records.bestDay ? Act.formatSteps(records.bestDay.steps) : '—'}</b>
            ${obj.showDistance && records.bestDay ? `<small class="muted">~${Act.formatDistance(records.bestDay.steps, obj)}</small>` : ''}
          </span>
        ${records.bestDay ? '</a>' : '</div>'}

        ${records.bestWeek ? `<a href="${activityOverviewHash(records.bestWeek.weekStart)}" class="act-record-row" title="View week of ${shortDate(records.bestWeek.weekStart)}">` : '<div class="act-record-row">'}
          <span class="act-record-left">
            <span class="act-record-ico">${ico('activity')}</span>
            <span><strong>Best week</strong><br><small class="muted">${records.bestWeek ? `Week of ${shortDate(records.bestWeek.weekStart)}` : 'No logs in period'}</small></span>
          </span>
          <span class="act-record-right">
            <b>${records.bestWeek ? Act.formatSteps(records.bestWeek.totalSteps) : '—'}</b>
            ${records.bestWeek ? `<small class="muted">${records.bestWeek.activeDays} active ${records.bestWeek.activeDays === 1 ? 'day' : 'days'}</small>` : ''}
          </span>
        ${records.bestWeek ? '</a>' : '</div>'}

        <div class="act-record-row">
          <span class="act-record-left">
            <span class="act-record-ico">${ico('flame')}</span>
            <span><strong>Best streak</strong><br><small class="muted">${wStreak.totalGoalWeeks} goal ${wStreak.totalGoalWeeks === 1 ? 'week' : 'weeks'}</small></span>
          </span>
          <span class="act-record-right">
            <b>${wStreak.best} ${wStreak.best === 1 ? 'wk' : 'wks'}</b>
            <small class="muted">${bounds.end >= today ? `${wStreak.current} current` : 'in period'}</small>
          </span>
        </div>

        <div class="act-record-row">
          <span class="act-record-left">
            <span class="act-record-ico">${ico('footprints')}</span>
            <span><strong>${isAllTimeRange ? 'All-time steps' : 'Total steps'}</strong><br><small class="muted">${records.totalLoggedDays} ${records.totalLoggedDays === 1 ? 'day' : 'days'} logged</small></span>
          </span>
          <span class="act-record-right">
            <b>${Act.formatCompactSteps(records.totalSteps)}</b>
            <small class="muted">${Act.formatSteps(records.totalSteps)}</small>
          </span>
        </div>

        <div class="act-record-row">
          <span class="act-record-left">
            <span class="act-record-ico">${ico('checkCircle')}</span>
            <span><strong>Active days</strong><br><small class="muted">≥ ${Act.formatSteps(obj.dailyGoal)} steps</small></span>
          </span>
          <span class="act-record-right">
            <b${records.totalActiveDays > 0 ? ' style="color:var(--act-3)"' : ''}>${records.totalActiveDays}</b>
            <small class="muted">${records.totalLoggedDays ? `${Math.round((records.totalActiveDays / records.totalLoggedDays) * 100)}% of logged` : 'no logs in period'}</small>
          </span>
        </div>

        ${
          obj.showDistance
            ? `
        <div class="act-record-row">
          <span class="act-record-left">
            <span class="act-record-ico">${ico('activity')}</span>
            <span><strong>Est. distance</strong><br><small class="muted">${isAllTimeRange ? 'all-time walked' : 'walked in period'}</small></span>
          </span>
          <span class="act-record-right">
            <b>${records.totalSteps ? Act.formatDistance(records.totalSteps, obj) : '—'}</b>
            ${periodAvg != null ? `<small class="muted">~${Act.formatSteps(periodAvg)}/day</small>` : ''}
          </span>
        </div>`
            : `
        <div class="act-record-row">
          <span class="act-record-left">
            <span class="act-record-ico">${ico('chart')}</span>
            <span><strong>Daily average</strong><br><small class="muted">${isAllTimeRange ? 'all logged days' : 'logged days in period'}</small></span>
          </span>
          <span class="act-record-right">
            <b>${periodAvg != null ? Act.formatSteps(periodAvg) : '—'}</b>
            <small class="muted">steps / day</small>
          </span>
        </div>`
        }
      </div>`,
  })}`;

  const trendsExpandHandlers = {};
  for (const [id, chart] of Object.entries(charts)) {
    const cardKey = `move.trends.${id}`;
    const draw = () => chart.render(document.getElementById(`c-act-${id}`), 220, { expanded: false });
    trendsExpandHandlers[cardKey] = draw;
    if (isCardOpen(cardKey)) {
      draw();
    }
  }
  wireCollapsibles(main, trendsExpandHandlers);

  document.getElementById('act-cal-prev').onclick = () => {
    const prev = new Date(cal.year, cal.month - 1, 1);
    state.activityCalYear = prev.getFullYear();
    state.activityCalMonth = prev.getMonth();
    renderActivityTrends();
  };
  document.getElementById('act-cal-next').onclick = () => {
    if (isCurrentMonth) return;
    const next = new Date(cal.year, cal.month + 1, 1);
    state.activityCalYear = next.getFullYear();
    state.activityCalMonth = next.getMonth();
    renderActivityTrends();
  };
  const calTodayBtn = document.getElementById('act-cal-today');
  if (calTodayBtn) {
    calTodayBtn.onclick = () => {
      state.activityCalYear = todayDate.getFullYear();
      state.activityCalMonth = todayDate.getMonth();
      renderActivityTrends();
    };
  }

  main.querySelectorAll('[data-cal-day]').forEach((btn) => {
    btn.onclick = () => {
      location.hash = activityOverviewHash(btn.dataset.calDay);
    };
  });

  main.querySelectorAll('.ranges button').forEach((b) => {
    b.onclick = () => {
      state.activityTrendsRange = b.dataset.r;
      renderActivityTrends();
    };
  });

  const expandModalOpts = {
    keys: dailyKeys,
    ranges: ACTIVITY_TREND_RANGES,
    activeRange: state.activityTrendsRange,
    onRangeSelect: (r) => {
      state.activityTrendsRange = r;
      renderActivityTrends();
    },
  };

  main.querySelectorAll('[data-expand]').forEach((btn) => {
    btn.onclick = () => {
      const id = btn.dataset.expand;
      if (!charts[id]) return;
      state.expandedChart = id;
      openChartModal(charts[id], expandModalOpts);
    };
  });

  if (state.expandedChart && charts[state.expandedChart]) {
    openChartModal(charts[state.expandedChart], expandModalOpts);
  }
}

function renderActivityGoals() {
  const obj = Act.activityObjectives(state.settings);
  main.innerHTML = `
  <div class="page-head">
    <h1>${ico('target')} Move goals</h1>
    <a class="btn btn-sm" href="#/settings">All settings ${ico('chevronRight')}</a>
  </div>
  <p class="muted">Set positive daily and weekly movement targets — rest days are part of a healthy rhythm, never penalized.</p>

  <form id="act-goals" autocomplete="off">
    <section class="card">
      <h3>${ico('footprints')} Daily movement</h3>
      <div class="act-goals-grid">
        <label>Daily step goal
          <input type="number" name="dailyGoal" min="500" step="500" value="${esc(obj.dailyGoal)}" required>
          <small class="muted">Your everyday baseline for an active day.</small>
        </label>
        <label>Peak step goal <span class="muted small">(optional)</span>
          <input type="number" name="stretchGoal" min="0" step="500" value="${obj.stretchGoal ? esc(obj.stretchGoal) : ''}" placeholder="Leave blank to turn off">
          <small class="muted">Celebrated with a peak badge when exceeded.</small>
        </label>
      </div>
    </section>

    <section class="card">
      <h3>${ico('activity')} Weekly rhythm</h3>
      <div class="act-goals-grid">
        <div>
          <label>Weekly step goal
            <input type="number" name="weeklySteps" id="act-weekly-steps" min="1000" step="1000" value="${esc(obj.weeklySteps)}" required>
          </label>
          <div class="act-inline-hint">
            <small class="muted">Lets you balance busy days and rest days.</small>
            <button type="button" class="btn btn-sm" id="act-sync-7x">Set to 7 × daily</button>
          </div>
        </div>
        <div class="field">
          <span>Active days per week</span>
          <div class="seg act-days-picker">
            ${[1, 2, 3, 4, 5, 6, 7].map((n) => radio('activeDaysPerWeek', String(n), String(n), obj.activeDaysPerWeek === n)).join('')}
          </div>
          <small class="muted">Hitting either your weekly total or this many active days keeps your weekly streak alive.</small>
        </div>
      </div>
    </section>

    <section class="card">
      <h3>${ico('settings')} Distance estimate</h3>
      <label class="rem-toggle" style="margin-bottom:14px">
        <input type="checkbox" role="switch" class="rem-switch-input" name="showDistance" id="act-show-dist" ${obj.showDistance ? 'checked' : ''}>
        <span class="rem-switch" aria-hidden="true"></span>
        <strong>Show approximate walking distance</strong>
      </label>
      <div id="act-dist-options" class="act-goals-grid" ${obj.showDistance ? '' : 'hidden'}>
        <label>Unit
          <select name="distanceUnit">
            <option value="km" ${obj.distanceUnit === 'km' ? 'selected' : ''}>Kilometers (km)</option>
            <option value="mi" ${obj.distanceUnit === 'mi' ? 'selected' : ''}>Miles (mi)</option>
          </select>
        </label>
        <label>Average stride length (cm)
          <input type="number" name="strideCm" min="30" max="150" step="1" value="${esc(obj.strideCm)}">
          <small class="muted">Typical adult stride is ~72–78 cm.</small>
        </label>
      </div>
    </section>

    <section class="card act-roadmap-card">
      <h3>${ico('sparkles')} Built to grow with Move</h3>
      <p class="small muted" style="margin:0">Future additions planned for this category:</p>
      <ul class="act-roadmap-list">
        <li><b>Workouts &amp; active sessions:</b> quick "+ Log workout" flow and weekly workout targets alongside steps.</li>
        <li><b>Android Health Connect sync:</b> automatic daily step import managed via <a href="#/settings/android/permissions">Android permissions</a>.</li>
      </ul>
    </section>

    <div class="actions sticky">
      <button type="button" class="btn" id="reset">Reset to defaults</button>
      <button type="submit" class="btn primary big">${ico('save')} Save goals</button>
    </div>
  </form>`;

  const form = document.getElementById('act-goals');
  const distToggle = document.getElementById('act-show-dist');
  const distOptions = document.getElementById('act-dist-options');
  distToggle.onchange = () => {
    distOptions.hidden = !distToggle.checked;
  };

  document.getElementById('act-sync-7x').onclick = () => {
    const daily = Number(form.elements.dailyGoal.value) || 7000;
    document.getElementById('act-weekly-steps').value = String(Math.round(daily * 7));
  };

  document.getElementById('reset').onclick = async () => {
    if (!confirm('Reset Move goals to their default values?')) return;
    const resetPatch = Object.fromEntries(Object.keys(S.DEFAULT_ACTIVITY_OBJECTIVES).map((k) => [k, null]));
    await saveSettings({ objectives: resetPatch });
    toast('Move goals reset');
    renderActivityGoals();
  };

  const doSave = async () => {
    const f = new FormData(form);
    const dailyGoal = Math.max(500, Math.round(Number(f.get('dailyGoal')) || 7000));
    const rawStretch = String(f.get('stretchGoal') || '').trim();
    const parsedStretch = rawStretch === '' ? 0 : Math.round(Number(rawStretch) || 0);
    const stretchVal = parsedStretch > dailyGoal ? parsedStretch : 0;
    const weeklySteps = Math.max(1000, Math.round(Number(f.get('weeklySteps')) || dailyGoal * 7));
    const activeDaysPerWeek = Math.max(1, Math.min(7, Math.round(Number(f.get('activeDaysPerWeek')) || 5)));
    const showDistance = distToggle.checked;
    const distanceUnit = f.get('distanceUnit') === 'mi' ? 'mi' : 'km';
    const strideCm = Math.max(30, Math.min(150, Math.round(Number(f.get('strideCm')) || 76)));

    try {
      await saveSettings({
        objectives: {
          steps: {
            goal: dailyGoal,
            ideal: stretchVal,
            weeklySteps,
            activeDaysPerWeek,
            showDistance,
            distanceUnit,
            strideCm,
          },
        },
      });
      toast('Move goals saved');
      renderActivityGoals();
    } catch (err) {
      toast(`Could not save: ${esc(err.message)}`, 'error');
    }
  };
  form.onsubmit = (ev) => {
    ev.preventDefault();
    doSave();
  };
  state.onSaveShortcut = doSave;
}

// ---------------- router ----------------

const CATEGORY_NAV_TABS = {
  sleep: [
    { view: 'dashboard', href: '#/dashboard', icon: 'dashboard', label: 'Dashboard' },
    { view: 'stats', href: '#/stats', icon: 'chart', label: 'Statistics' },
    { view: 'history', href: '#/history', icon: 'history', label: 'History' },
    { view: 'log', href: '#/log', icon: 'edit', label: 'Log' },
    { view: 'settings', href: '#/settings/sleep', icon: 'settings', label: 'Settings' },
  ],
  activity: [
    { view: 'overview', href: '#/move/overview', icon: 'dashboard', label: 'Overview' },
    { view: 'trends', href: '#/move/trends', icon: 'calendar', label: 'Calendar & Trends' },
    { view: 'settings', href: '#/settings/move', icon: 'target', label: 'Goals' },
  ],
};

let renderedNavCategory = null;
function syncCategoryNav(category, activeView) {
  const nav = document.getElementById('cat-nav');
  if (!nav) return;
  if (renderedNavCategory !== category) {
    const tabs = CATEGORY_NAV_TABS[category] || CATEGORY_NAV_TABS.sleep;
    nav.innerHTML = tabs
      .map((t) => `<a href="${t.href}" data-view="${t.view}">${ico(t.icon)} <span>${t.label}</span></a>`)
      .join('');
    renderedNavCategory = category;
  }
  nav.querySelectorAll('a').forEach((a) => a.classList.toggle('active', a.dataset.view === activeView));
}

const ROUTES = {
  home: renderHome,
  dashboard: renderDashboard,
  log: renderLog,
  assist: renderAssist,
  stats: renderStats,
  history: renderHistory,
  goals: renderGoals,
  move: renderActivity,
  activity: renderActivity,
  profile: renderProfile,
  data: renderData,
  settings: renderSettings,
};

function currentRoute() {
  const [, name = 'home', arg, sub] = location.hash.split('/');
  return { view: ROUTES[name] ? name : 'home', arg, sub };
}

const CATEGORY_THEME_COLORS = {
  light: { default: '#6d4c91', sleep: '#27569b', move: '#bf1f2f' },
  dark: { default: '#322146', sleep: '#13284a', move: '#63131b' },
};

function syncThemeColorMeta() {
  const meta = document.querySelector('meta[name="theme-color"]');
  if (!meta) return;
  const mode = document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
  const cat = document.documentElement.dataset.category || 'default';
  meta.setAttribute('content', CATEGORY_THEME_COLORS[mode][cat] || CATEGORY_THEME_COLORS[mode].default);
}

function applyCategoryTheme(category) {
  if (category) {
    document.documentElement.dataset.category = category;
  } else {
    delete document.documentElement.dataset.category;
  }
  syncThemeColorMeta();
}

function route() {
  closeSidebar();
  closeChartModal();
  closeStampModal({ cancelled: false });
  closeStampConfirm();
  const { view, arg, sub } = currentRoute();
  const isHome = view === 'home';
  const isProfile = view === 'profile';
  const isData = view === 'data';
  const isSleepSettings = view === 'settings' && arg === 'sleep';
  const isActivitySettings = view === 'settings' && (arg === 'move' || arg === 'activity');
  const isActivity = view === 'move' || view === 'activity' || isActivitySettings;
  const isGlobalSettings = view === 'settings' && !isSleepSettings && !isActivitySettings;
  const showCatNav = !isHome && !isProfile && !isData && !isGlobalSettings;
  const activeCategory = isActivity ? 'activity' : 'sleep';
  applyCategoryTheme(showCatNav ? (isActivity ? 'move' : 'sleep') : null);

  document.querySelector('.topbar')?.classList.toggle('is-home', !showCatNav);
  const nav = document.getElementById('cat-nav');
  const navActiveView = isActivity
    ? isActivitySettings
      ? 'settings'
      : ['trends', 'stats', 'history'].includes(arg)
        ? 'trends'
        : 'overview'
    : view === 'assist'
      ? 'log'
      : view === 'goals'
        ? 'settings'
        : view;
  if (nav) {
    nav.hidden = !showCatNav;
    if (showCatNav) syncCategoryNav(activeCategory, navActiveView);
  }
  const crumb = document.getElementById('cat-crumb');
  if (crumb) {
    crumb.hidden = isHome;
    if (isProfile) {
      crumb.innerHTML = `<span class="crumb-sep">/</span> ${ico('user')} <span>Profile</span>`;
    } else if (isData) {
      crumb.innerHTML = `<span class="crumb-sep">/</span> ${ico('database')} <span>Data</span>`;
    } else if (isGlobalSettings) {
      crumb.innerHTML = `<span class="crumb-sep">/</span> ${ico('settings')} <span>Settings</span>`;
    } else if (isActivity) {
      crumb.innerHTML = `<span class="crumb-sep">/</span> ${ico('activity')} <span>Move</span>`;
    } else if (!isHome) {
      crumb.innerHTML = `<span class="crumb-sep">/</span> ${ico('moon')} <span>Sleep</span>`;
    }
  }
  document.title = isHome
    ? 'Lifestyle Assistant'
    : isProfile
      ? 'Profile · Lifestyle Assistant'
      : isData
        ? 'Data · Lifestyle Assistant'
        : isGlobalSettings
          ? arg === 'backend'
            ? 'Backend connection · Lifestyle Assistant'
            : arg === 'android'
              ? sub === 'permissions'
                ? 'Permissions · Android settings · Lifestyle Assistant'
                : 'Android settings · Lifestyle Assistant'
              : 'Settings · Lifestyle Assistant'
          : isSleepSettings
            ? sub === 'objectives'
              ? 'Objectives · Sleep settings · Lifestyle Assistant'
              : sub === 'reminders'
                ? 'Sleep reminders · Sleep settings · Lifestyle Assistant'
                : 'Sleep settings · Lifestyle Assistant'
            : isActivitySettings
              ? 'Goals · Move · Lifestyle Assistant'
              : view === 'move' || view === 'activity'
                ? ['trends', 'stats', 'history'].includes(arg)
                  ? 'Calendar & Trends · Move · Lifestyle Assistant'
                  : (!arg || arg === 'overview') && isValidDateKey(sub) && sub < todayKey()
                    ? `${shortDate(sub)} · Move · Lifestyle Assistant`
                    : 'Move · Lifestyle Assistant'
                : view === 'goals'
                  ? 'Objectives · Sleep settings · Lifestyle Assistant'
                  : view === 'dashboard' && isValidDateKey(arg) && arg < todayKey()
                    ? `${shortDate(arg)} · Sleep · Lifestyle Assistant`
                    : 'Sleep · Lifestyle Assistant';
  updateSidebarActive(view);
  state.onSaveShortcut = null;
  ROUTES[view](arg, sub);
  window.scrollTo(0, 0);
}

window.addEventListener('hashchange', route);
window.addEventListener('keydown', (ev) => {
  if (ev.key === 'Escape') {
    if (sidebarOpen) {
      ev.preventDefault();
      closeSidebar();
      return;
    }
    if (activeStampModal) {
      ev.preventDefault();
      closeStampModal({ cancelled: true });
      return;
    }
    if (activeStampConfirm) {
      ev.preventDefault();
      closeStampConfirm();
      return;
    }
    if (state.expandedChart) {
      ev.preventDefault();
      closeChartModal();
      return;
    }
  }
  if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 's' && state.onSaveShortcut) {
    ev.preventDefault();
    state.onSaveShortcut();
  }
});
let resizeTimer;
window.addEventListener('resize', () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => {
    const { view, arg, sub } = currentRoute();
    const isActivityTrends = (view === 'move' || view === 'activity') && ['trends', 'stats', 'history'].includes(arg);
    if (
      view === 'stats' ||
      view === 'dashboard' ||
      isActivityTrends ||
      (view === 'home' && state.homeView === 'summary')
    ) {
      const y = window.scrollY;
      ROUTES[view](arg, sub);
      window.scrollTo(0, y);
    }
  }, 250);
});

document.getElementById('theme').onclick = () => {
  const dark = document.documentElement.dataset.theme !== 'dark';
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  localStorage.setItem('theme', dark ? 'dark' : 'light');
  syncThemeColorMeta();
};

document.getElementById('sync-pill')?.addEventListener('click', async () => {
  const info = store.getStatus();
  if (info.status === 'unconfigured' || info.status === 'auth-required') {
    location.hash = '#/settings/backend';
    return;
  }
  const ok = await store.syncNow();
  refreshStateFromStore();
  if (ok) toast('Synced!');
  else if (store.getStatus().status === 'offline') toast('Offline — changes stay queued locally', 'warn');
});

store.onStatus((info) => {
  updateSyncPill(info);
  if (!state.doc) return;
  const cur = currentRoute();
  if (cur.view === 'settings' && !cur.arg) {
    renderSettingsHub();
  }
});

const READ_ONLY_VIEWS = new Set(['home', 'dashboard', 'stats', 'history', 'data']);
store.onRemoteChange(() => {
  refreshStateFromStore();
  const { view, arg, sub } = currentRoute();
  const isReadOnlyActivity = (view === 'move' || view === 'activity') && !activeStampModal;
  const isReadOnlySettings =
    view === 'settings' &&
    arg !== 'backend' &&
    arg !== 'activity' &&
    arg !== 'move' &&
    !(arg === 'sleep' && sub === 'objectives');
  if (READ_ONLY_VIEWS.has(view) || isReadOnlyActivity || isReadOnlySettings) {
    const y = window.scrollY;
    if (isReadOnlyActivity && (!arg || arg === 'overview')) {
      const activeFocus = isValidDateKey(sub) ? sub : null;
      renderActivityOverview(activeFocus, { preserveWeek: true });
    } else {
      ROUTES[view](arg, sub);
    }
    window.scrollTo(0, y);
  } else {
    toast('Updated from another device');
  }
});

function handleNativeSleepAction(action) {
  if (action !== 'log_sleep') return;
  if (currentRoute().view !== 'dashboard' || currentRoute().arg) {
    location.hash = '#/dashboard';
  }
  const now = new Date();
  const nightKey = R.currentNightKey(now);
  const clickTime = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  openSleepScreenModal({
    time: clickTime,
    startWithDefer: false,
    onComplete: async ({ time: chosenTime, delayMin, screenInBedMin, screenInBedPending }) => {
      const extra =
        screenInBedMin != null ? { screenInBedMin } : screenInBedPending ? { screenInBedPending: true } : null;
      const { key: targetKey, entry: updatedEntry } = A.applyQuickStamp(
        entries(),
        { mode: 'sleep', key: nightKey, field: 'bedtime', time: chosenTime },
        extra,
      );
      await saveEntries({ [targetKey]: updatedEntry });
      closeStampModal({ cancelled: false });
      if (currentRoute().view === 'dashboard') renderDashboard(currentRoute().arg);
      const parts = [];
      if (delayMin > 0) parts.push(`${ico('clock')} In ${delayMin} min`);
      if (extra?.screenInBedMin === 0) parts.push(`${ico('noScreen')} No screen in bed`);
      else if (extra?.screenInBedMin > 0) parts.push(`${ico('screen')} Screen: ${extra.screenInBedMin} min`);
      else if (extra?.screenInBedPending) parts.push(`${ico('screen')} Screen time: ask tomorrow`);
      showStampConfirm({ mode: 'sleep', time: chosenTime, detailHtml: parts.join(' · ') });
      return true;
    },
    onCancel: () => {},
  });
}

async function drainPendingSleepGuardEvents() {
  if (!Reminders.isAndroidRemindersSupported()) return;
  const events = await Reminders.consumePendingSleepEvents();
  if (!events.length) return;

  let needsServerPull = false;
  const workingEntries = { ...entries() };
  const localUpdates = {};
  const summaries = [];

  for (const ev of events) {
    if (ev.pushedToServer) {
      needsServerPull = true;
      continue;
    }
    const res = R.applySleepGuardEvent(workingEntries, ev);
    if (!res) continue;
    for (const [k, updated] of Object.entries(res.updatedEntries)) {
      workingEntries[k] = updated;
      localUpdates[k] = updated;
    }
    if (res.summary) summaries.push(res.summary);
  }

  if (Object.keys(localUpdates).length) {
    await saveEntries(localUpdates);
    const { view, arg } = currentRoute();
    if (READ_ONLY_VIEWS.has(view)) ROUTES[view](arg);
    toast(summaries.length === 1 ? summaries[0] : `Applied ${summaries.length} overnight sleep updates`);
  }

  if (needsServerPull) {
    const ok = await store.syncNow();
    if (ok) {
      refreshStateFromStore();
      const { view, arg } = currentRoute();
      if (READ_ONLY_VIEWS.has(view)) ROUTES[view](arg);
    }
  }
}

async function checkPendingNativeAction() {
  await drainPendingSleepGuardEvents();
  const action = await Reminders.consumePendingSleepAction();
  if (action) handleNativeSleepAction(action);
}

// Capacitor native Android integration (safe no-op in regular browsers)
function setupCapacitorLifecycle() {
  const capApp = window.Capacitor?.Plugins?.App;
  if (!capApp) return;
  capApp.addListener('appStateChange', ({ isActive }) => {
    if (isActive) {
      store.syncNow();
      syncAndroidRemindersSoon();
      checkPendingNativeAction();
      const cur = currentRoute();
      if (cur.view === 'settings' && cur.arg === 'sleep' && cur.sub === 'reminders') {
        renderAndroidRemindersCard();
      } else if (cur.view === 'settings' && cur.arg === 'sleep' && !cur.sub) {
        renderSleepSettingsHub();
      } else if (cur.view === 'settings' && cur.arg === 'android' && cur.sub === 'permissions') {
        renderAndroidPermissionsContent();
      } else if (cur.view === 'settings' && cur.arg === 'android' && !cur.sub) {
        refreshAndroidBadgeSlot('android-perms-hub-badge');
      } else if (cur.view === 'settings' && !cur.arg) {
        refreshAndroidBadgeSlot('settings-android-badge');
      }
    }
  });
  Reminders.onAndroidSleepAction((action) => {
    // Consume persisted copy too so it isn't processed twice on resume.
    Reminders.consumePendingSleepAction().catch(() => {});
    handleNativeSleepAction(action);
  });
  capApp.addListener('backButton', ({ canGoBack }) => {
    if (sidebarOpen) {
      closeSidebar();
      return;
    }
    if (activeStampModal) {
      closeStampModal({ cancelled: true });
      return;
    }
    if (activeStampConfirm) {
      closeStampConfirm();
      return;
    }
    if (state.expandedChart) {
      closeChartModal();
      return;
    }
    const { view } = currentRoute();
    if (view !== 'home') {
      if (canGoBack) history.back();
      else location.hash = '#/home';
    } else {
      capApp.exitApp();
    }
  });
}

// Register PWA Service Worker when running in browser (skip inside Capacitor native WebView)
function registerServiceWorker() {
  if (window.Capacitor?.isNativePlatform?.()) return;
  if (
    'serviceWorker' in navigator &&
    (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')
  ) {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }
}

load()
  .then(() => {
    setupSidebar();
    updateSyncPill();
    setupCapacitorLifecycle();
    registerServiceWorker();
    route();
    checkPendingNativeAction();
  })
  .catch((err) => {
    main.innerHTML = `<div class="card"><h2>${ico('alert')} Could not initialize local store</h2><p>${esc(err.message)}</p></div>`;
  });
