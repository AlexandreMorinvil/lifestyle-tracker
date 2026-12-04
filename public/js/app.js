import * as S from './stats.js';
import * as M from './motivation.js';
import { timeChart, heatmap, ring, movingAverage } from './charts.js';

const state = { doc: null, settings: null, statsRange: null };
const main = document.getElementById('view');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const todayKey = () => S.toKey(new Date());
const longDate = (k) => S.fromKey(k).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
const shortDate = (k) => S.fromKey(k).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });

const METRICS = {
  sleepHours: { label: 'Sleep', icon: '😴', fmt: S.formatHours, hint: 'last night' },
  bedtime: { label: 'Bedtime', icon: '🌙', fmt: S.formatMinutes },
  wake: { label: 'Wake-up', icon: '🌅', fmt: S.formatMinutes },
  outOfBed: { label: 'Out of bed', icon: '🛏️', fmt: (v) => `${Math.round(v)} min` },
  screenInBed: { label: 'Screen in bed', icon: '📵', fmt: (v) => `${Math.round(v)} min` },
  phone: { label: 'Phone time', icon: '📱', fmt: (v) => S.formatHours(v / 60) },
  steps: { label: 'Steps', icon: '🚶', fmt: (v) => Math.round(v).toLocaleString() },
  deepWork: { label: 'Deep work', icon: '🧠', fmt: S.formatHours },
};
const STATUS_TEXT = { ideal: 'Ideal', goal: 'On goal', warning: 'Below goal', critical: 'Critical' };
const STATUS_COLOR = { ideal: '#22c55e', goal: '#14b8a6', warning: '#f59e0b', critical: '#ef4444' };

// ---------------- data ----------------

async function load() {
  const r = await fetch('/api/data');
  if (!r.ok) throw new Error(`Server returned ${r.status}`);
  state.doc = await r.json();
  state.doc.entries ||= {};
  state.doc.settings ||= {};
  state.settings = S.mergeSettings(state.doc.settings);
}

async function persist() {
  const r = await fetch('/api/data', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(state.doc) });
  if (!r.ok) {
    const e = await r.json().catch(() => ({}));
    throw new Error(e.error || r.statusText);
  }
  state.settings = S.mergeSettings(state.doc.settings);
}

const entries = () => state.doc.entries;
const context = () => M.buildContext(entries(), state.settings, todayKey());

// ---------------- ui helpers ----------------

function toast(msg, kind = 'ok') {
  const t = document.createElement('div');
  t.className = `toast toast-${kind}`;
  t.innerHTML = msg;
  document.getElementById('toasts').appendChild(t);
  setTimeout(() => t.classList.add('show'), 10);
  setTimeout(() => { t.classList.remove('show'); setTimeout(() => t.remove(), 300); }, 3500);
}

function confetti() {
  const canvas = document.createElement('canvas');
  canvas.className = 'confetti';
  canvas.width = innerWidth;
  canvas.height = innerHeight;
  document.body.appendChild(canvas);
  const ctx = canvas.getContext('2d');
  const colors = ['#6366f1', '#22c55e', '#f59e0b', '#ec4899', '#14b8a6', '#eab308'];
  const parts = Array.from({ length: 160 }, () => ({
    x: innerWidth / 2 + (Math.random() - 0.5) * 200, y: innerHeight / 3,
    vx: (Math.random() - 0.5) * 14, vy: Math.random() * -14 - 4, r: Math.random() * 6 + 3,
    c: colors[Math.floor(Math.random() * colors.length)], a: Math.random() * Math.PI,
  }));
  const start = performance.now();
  (function frame(t) {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    for (const p of parts) {
      p.vy += 0.35; p.x += p.vx; p.y += p.vy; p.a += 0.1;
      ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.a);
      ctx.fillStyle = p.c; ctx.fillRect(-p.r / 2, -p.r / 2, p.r, p.r * 0.6); ctx.restore();
    }
    if (t - start < 2600) requestAnimationFrame(frame);
    else canvas.remove();
  })(start);
}

function celebrate(title, body) {
  confetti();
  const m = document.createElement('div');
  m.className = 'modal-backdrop';
  m.innerHTML = `<div class="modal celebrate"><h2>${title}</h2><div>${body}</div><button class="btn primary">Awesome!</button></div>`;
  m.querySelector('button').onclick = () => m.remove();
  m.onclick = (e) => { if (e.target === m) m.remove(); };
  document.body.appendChild(m);
}

function statusChip(metric, value) {
  const t = S.tiers(state.settings.objectives, metric);
  const st = S.tierStatus(value, t);
  const def = METRICS[metric];
  return `<div class="chip ${st ? `st-${st}` : 'st-none'}" title="${esc(objectiveText(metric))}">
    <span class="chip-icon">${def.icon}</span>
    <span class="chip-main"><span class="chip-label">${def.label}${def.hint ? ` <small>(${def.hint})</small>` : ''}</span>
    <b>${value == null ? '—' : def.fmt(value)}</b></span>
    <span class="chip-status">${st ? STATUS_TEXT[st] : 'No data'}</span></div>`;
}

function objectiveText(metric) {
  const t = S.tiers(state.settings.objectives, metric);
  if (!t) return '';
  const f = METRICS[metric]?.fmt || String;
  const op = t.lowerIsBetter ? '≤' : '≥';
  return `Ideal ${op} ${f(t.ideal)} · Goal ${op} ${f(t.goal)} · Critical ${f(t.critical)}`;
}

function scoreColor(s) {
  if (s == null) return 'var(--muted)';
  if (s >= 85) return STATUS_COLOR.ideal;
  if (s >= 70) return STATUS_COLOR.goal;
  if (s >= 50) return STATUS_COLOR.warning;
  return STATUS_COLOR.critical;
}

function progressBar(p, color = 'var(--accent)') {
  return `<div class="bar"><div style="width:${Math.round(Math.max(0, Math.min(1, p)) * 100)}%;background:${color}"></div></div>`;
}

// ---------------- dashboard ----------------

function renderDashboard() {
  const ctx = context();
  const today = todayKey();
  const e = entries();
  const lastKey = Object.keys(e).sort().at(-1);
  const glanceKey = e[today] ? today : lastKey;
  const todayScore = ctx.scores[today];
  const [quote, author] = M.quoteOfTheDay(today);
  const focus = M.weeklyFocus(e, state.settings, today);
  const ins = M.insights(e, state.settings, today);
  const ach = M.evaluateAchievements(ctx);
  const obj = state.settings.objectives;
  const unlocked = ach.filter((a) => a.unlocked);
  const next = ach.filter((a) => !a.unlocked).sort((a, b) => b.progress - a.progress).slice(0, 3);
  const recentDebt = S.sleepDebtSeries(e, S.dateRange(S.addDays(today, -14), S.addDays(today, -1)), obj.sleepNeed ?? 7);
  const trackedNights = recentDebt.filter((d) => d.hours != null).length;
  const debt = trackedNights ? recentDebt.at(-1).debt : null;
  const weekKeys = S.dateRange(S.weekStart(today), today);
  const week = S.periodSummary(e, weekKeys, state.settings);
  const name = state.settings.profile.name;
  const hour = new Date().getHours();
  const greet = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';

  main.innerHTML = `
  <section class="hero">
    <div>
      <h1>${greet}${name ? `, ${esc(name)}` : ''} 👋</h1>
      <p class="muted">${longDate(today)}</p>
      <p class="motivation">${M.motivationMessage(ctx)}</p>
      <a class="btn primary big" href="#/log/${today}">${e[today] ? '✏️ Edit today' : '➕ Log today'}</a>
    </div>
    <blockquote class="quote">“${esc(quote)}”<cite>— ${esc(author)}</cite></blockquote>
  </section>

  <section class="grid cards4">
    <div class="card center">
      <h3>Today's score</h3>
      ${ring((todayScore ?? 0) / 100, { label: todayScore ?? '—', sub: todayScore == null ? 'not logged' : '/ 100', color: scoreColor(todayScore) })}
    </div>
    <div class="card center">
      <h3>Level ${ctx.level.level}</h3>
      ${ring(ctx.level.progress, { label: `Lv ${ctx.level.level}`, sub: S.levelTitle(ctx.level.level), color: '#8b5cf6' })}
      <p class="small muted">${ctx.level.into} / ${ctx.level.needed} XP to next level</p>
    </div>
    <div class="card center">
      <h3>Logging streak</h3>
      <div class="big-number">🔥 ${ctx.streaks.logging.current}</div>
      <p class="small muted">days · best ${ctx.streaks.logging.best}</p>
    </div>
    <div class="card center">
      <h3>Sleep debt</h3>
      <div class="big-number" style="color:${debt == null ? 'var(--muted)' : debt <= -5 ? STATUS_COLOR.critical : debt < 0 ? STATUS_COLOR.warning : STATUS_COLOR.ideal}">🔋 ${debt == null ? '—' : debt < 0 ? S.formatHours(debt) : '0h'}</div>
      <p class="small muted">${debt == null ? 'no nights tracked in the last 2 weeks' : `last 14 nights · need ${obj.sleepNeed ?? 7}h/night`}</p>
    </div>
  </section>

  <section class="grid cards2">
    <div class="card">
      <div class="card-head"><h3>${glanceKey === today ? 'Today at a glance' : 'Latest logged day'}</h3>
      ${glanceKey ? `<a href="#/log/${glanceKey}" class="small">${shortDate(glanceKey)} →</a>` : ''}</div>
      ${glanceKey ? glance(glanceKey) : '<p class="muted">No data yet.</p>'}
    </div>
    <div class="card">
      <h3>🎯 This week's objectives</h3>
      ${weeklyObjectives(week, weekKeys)}
      ${focus ? `<div class="focus"><b>Focus of the week: ${esc(focus.label)}</b> <span class="muted">(avg ${focus.score}/100)</span><p>${esc(focus.tip)}</p></div>` : ''}
    </div>
  </section>

  <section class="grid cards2">
    <div class="card">
      <h3>🔥 Streaks</h3>
      ${streakList(ctx)}
    </div>
    <div class="card">
      <h3>💡 Insights</h3>
      ${ins.length ? `<ul class="insights">${ins.map((i) => `<li class="${i.good ? 'good' : 'bad'}">${i.good ? '▲' : '▼'} ${esc(i.text)}</li>`).join('')}</ul>` : '<p class="muted">Keep logging for a couple of weeks to unlock personalised insights.</p>'}
      ${bodyCard()}
    </div>
  </section>

  <section class="card">
    <div class="card-head"><h3>🏅 Achievements <span class="muted small">${unlocked.length}/${ach.length}</span></h3><a class="small" href="#/goals">Objectives →</a></div>
    <div class="badges">${unlocked.map((a) => `<div class="badge" title="${esc(a.desc)}"><span>${a.icon}</span>${esc(a.name)}</div>`).join('') || '<p class="muted">No badges yet – your first one is one log away!</p>'}</div>
    ${next.length ? `<h4>Next up</h4><div class="next-badges">${next.map((a) => `<div class="next-badge"><span class="nb-icon">${a.icon}</span><div><b>${esc(a.name)}</b> <span class="muted small">${esc(a.desc)}</span>${progressBar(a.progress)}<span class="small muted">${Math.min(a.current, a.target).toLocaleString()} / ${a.target.toLocaleString()}</span></div></div>`).join('')}</div>` : ''}
  </section>

  <section class="card">
    <div class="card-head"><h3>📆 Daily score – last 12 months</h3><span class="legend"><i class="hm-1"></i>&lt;50 <i class="hm-2"></i>50+ <i class="hm-3"></i>70+ <i class="hm-4"></i>85+</span></div>
    <div id="hm" class="scroll-x"></div>
  </section>`;

  const hmKeys = S.dateRange(S.addDays(today, -364), today);
  heatmap(document.getElementById('hm'), {
    keys: hmKeys,
    values: Object.fromEntries(hmKeys.map((k) => [k, e[k] ? (ctx.scores[k] ?? -1) : null])),
    label: (v) => (v === -1 ? 'Logged (no score)' : `Score: <b>${v}</b>`),
    onClick: (k) => { location.hash = `#/log/${k}`; },
  });
}

function glance(key) {
  const m = S.dayMetrics(entries(), key);
  const e = entries()[key];
  const habits = state.settings.habits;
  const s = S.dayScore(entries(), key, state.settings);
  return `<div class="chips">${['sleepHours', 'wake', 'outOfBed', 'bedtime', 'screenInBed', 'phone', 'steps'].map((k) => statusChip(k, m[k])).join('')}</div>
    <div class="glance-extra">
      <span class="pill ${e.sport ? 'pill-on' : ''}">🏋️ ${e.sport ? esc(e.sport) : 'No workout'}</span>
      ${habits.map((h) => {
        const v = e.habits?.[h.id];
        return `<span class="pill ${v === true ? 'pill-on' : v === false ? 'pill-off' : ''}" title="${esc(h.name)}">${h.icon} ${v === true ? '✓' : v === false ? '✗' : '·'}</span>`;
      }).join('')}
      ${s?.score != null ? `<span class="pill" style="border-color:${scoreColor(s.score)}">Score <b>${s.score}</b></span>` : ''}
    </div>`;
}

function weeklyObjectives(week, weekKeys) {
  const o = state.settings.objectives;
  const rows = [];
  const sportTarget = o.sportPerWeek || 3;
  rows.push(['🏋️ Workouts', `${week.sportDays} / ${sportTarget}`, week.sportDays / sportTarget]);
  if (week.steps != null) rows.push(['🚶 Avg steps', `${Math.round(week.steps).toLocaleString()} / ${o.steps.goal.toLocaleString()}`, week.steps / o.steps.goal]);
  else rows.push(['🚶 Avg steps', `— / ${o.steps.goal.toLocaleString()}`, 0]);
  if (week.sleepHours != null) rows.push(['😴 Avg sleep', `${S.formatHours(week.sleepHours)} / ${S.formatHours(o.sleepHours.goal)}`, week.sleepHours / o.sleepHours.goal]);
  else rows.push(['😴 Avg sleep', `— / ${S.formatHours(o.sleepHours.goal)}`, 0]);
  rows.push(['📝 Days logged', `${week.logged} / ${weekKeys.length}`, week.logged / weekKeys.length]);
  if (week.score != null) rows.push(['⭐ Avg score', `${Math.round(week.score)} / 70`, week.score / 70]);
  return `<div class="objectives">${rows.map(([l, v, p]) => `<div class="obj-row"><span>${l}</span><span class="obj-val">${v} ${p >= 1 ? '✅' : ''}</span>${progressBar(p, p >= 1 ? STATUS_COLOR.ideal : 'var(--accent)')}</div>`).join('')}</div>`;
}

function streakList(ctx) {
  const st = ctx.streaks;
  const rows = [
    ['📝', 'Logging', st.logging],
    ['😴', 'Sleep goal reached', st.sleep],
    ['🌙', 'In bed on time', st.bedtime],
    ['📵', 'No screens in bed', st.noScreen],
    ['🚶', 'Steps goal', st.steps],
    ...state.settings.habits.map((h) => [h.icon, h.name, st.habits[h.id]]),
  ];
  const max = Math.max(7, ...rows.map((r) => r[2]?.best || 0));
  return `<div class="streaks">${rows.map(([i, l, s]) => `<div class="streak-row"><span>${i} ${esc(l)}</span>
    <span class="streak-val">${s.current ? `🔥 <b>${s.current}</b>` : '<span class="muted">0</span>'} <span class="muted small">best ${s.best}</span></span>
    ${progressBar(s.current / max, s.current && s.current >= s.best ? STATUS_COLOR.ideal : 'var(--accent)')}</div>`).join('')}</div>`;
}

function bodyCard() {
  const o = state.settings.objectives;
  const today = todayKey();
  const unit = state.settings.profile.weightUnit;
  const parts = [];
  for (const [field, target, label, u] of [['weight', o.weightTarget, 'Weight', unit], ['bodyFat', o.bodyFatTarget, 'Body fat', '%']]) {
    if (target == null) continue;
    const vals = Object.keys(entries()).sort().filter((k) => entries()[k][field] != null);
    if (!vals.length) {
      parts.push(`<p class="small muted">${label} target: <b>${target}${u}</b> – log a measurement to track your progress.</p>`);
      continue;
    }
    const first = entries()[vals[0]][field];
    const cur = entries()[vals.at(-1)][field];
    const p = first === target ? 1 : (first - cur) / (first - target);
    const proj = S.projectGoal(entries(), field, target, today, 45);
    parts.push(`<div class="obj-row"><span>${label}: <b>${cur}${u}</b> → ${target}${u}</span>
      <span class="obj-val small">${proj.days != null && proj.days > 0 ? `~${proj.days} days at current pace` : Math.abs(cur - target) < 0.1 ? '🎯 reached' : ''}</span>
      ${progressBar(p)}</div>`);
  }
  return parts.length ? `<h4>Body objectives</h4>${parts.join('')}` : '';
}

// ---------------- daily log ----------------

function renderLog(key) {
  if (!key || !/^\d{4}-\d{2}-\d{2}$/.test(key)) key = todayKey();
  const e = entries()[key] || {};
  const prev = S.addDays(key, -1), next = S.addDays(key, 1);
  const habits = state.settings.habits;
  const sports = [...new Set(Object.values(entries()).map((x) => x.sport).filter(Boolean))].slice(-6);
  const unit = state.settings.profile.weightUnit;
  const v = (k) => esc(e[k] ?? '');
  const isToday = key === todayKey();

  main.innerHTML = `
  <div class="log-head">
    <a class="btn" href="#/log/${prev}" title="Previous day">←</a>
    <div class="log-title"><h1>${isToday ? 'Today' : shortDate(key)}</h1><input type="date" id="pick" value="${key}" max="${todayKey()}"></div>
    <a class="btn ${key >= todayKey() ? 'disabled' : ''}" href="#/log/${next}" title="Next day">→</a>
  </div>
  <p class="muted center">${longDate(key)} ${entries()[key] ? '· <span class="saved-tag">saved</span>' : '· not logged yet'}</p>

  <form id="log" class="log-grid" autocomplete="off">
    <fieldset class="card">
      <legend>🌅 Morning</legend>
      <label>Woke up at<input type="time" name="wake" value="${v('wake')}"></label>
      <label>Got out of bed at<input type="time" name="outOfBed" value="${v('outOfBed')}"></label>
      <div class="field"><span>Was the night disrupted?</span>
        <div class="seg">${radio('disrupted', 'no', 'No 😌', e.disrupted === false)}${radio('disrupted', 'yes', 'Yes 😣', e.disrupted === true)}</div></div>
      <label>Sleep note<input name="sleepNote" value="${v('sleepNote')}" placeholder="e.g. woken up by noise"></label>
      <label>Nap (hours)<input type="number" step="0.25" min="0" name="napHours" value="${v('napHours')}"></label>
    </fieldset>

    <fieldset class="card">
      <legend>🌙 Night</legend>
      <label>Went to sleep at <small class="muted">(tonight – after midnight is fine)</small><input type="time" name="bedtime" value="${v('bedtime')}"></label>
      <label>Screen in bed (minutes)<input type="number" min="0" step="5" name="screenInBedMin" value="${v('screenInBedMin')}"></label>
      <div class="quick" data-target="screenInBedMin">${[0, 15, 30, 60, 90].map((m) => `<button type="button" data-v="${m}">${m ? `${m}m` : 'None'}</button>`).join('')}</div>
      <label>Screen note<input name="screenNote" value="${v('screenNote')}" placeholder="e.g. tablet, phone"></label>
    </fieldset>

    <fieldset class="card">
      <legend>🏃 Activity</legend>
      <label>Steps<input type="number" min="0" step="1" name="steps" value="${v('steps')}"></label>
      <label>Workout<input name="sport" value="${v('sport')}" placeholder="e.g. Gym upper body" list="sports"></label>
      <datalist id="sports">${sports.map((s) => `<option value="${esc(s)}">`).join('')}</datalist>
      <div class="quick" data-target="sport">${sports.map((s) => `<button type="button" data-v="${esc(s)}">${esc(s)}</button>`).join('')}</div>
      <label>Workout duration (min)<input type="number" min="0" step="5" name="sportMin" value="${v('sportMin')}"></label>
    </fieldset>

    <fieldset class="card">
      <legend>🧠 Work & focus</legend>
      <label>Work hours<input type="number" min="0" step="0.25" name="workHours" value="${v('workHours')}"></label>
      <label>…of which shallow / non-deep work (hours)<input type="number" min="0" step="0.25" name="shallowHours" value="${v('shallowHours')}"></label>
      <label>Worked on<input name="workedOn" value="${v('workedOn')}" placeholder="e.g. Thesis project description"></label>
      <label>Phone screen time (minutes)<input type="number" min="0" step="5" name="phoneMin" value="${v('phoneMin')}"></label>
    </fieldset>

    <fieldset class="card">
      <legend>✅ Habits</legend>
      ${habits.length ? habits.map((h) => {
        const hv = e.habits?.[h.id];
        return `<div class="habit-row"><span>${h.icon} ${esc(h.name)}</span><div class="seg">
          ${radio(`habit:${h.id}`, 'done', '✓', hv === true)}${radio(`habit:${h.id}`, 'missed', '✗', hv === false)}</div></div>`;
      }).join('') : '<p class="muted">No habits defined. Add some in <a href="#/goals">Objectives</a>.</p>'}
      <div class="field"><span>Mood</span><div class="seg emoji">${['😞', '😕', '😐', '🙂', '😄'].map((m, i) => radio('mood', i + 1, m, e.mood === i + 1)).join('')}</div></div>
      <div class="field"><span>Energy</span><div class="seg emoji">${['🪫', '😴', '😐', '⚡', '🚀'].map((m, i) => radio('energy', i + 1, m, e.energy === i + 1)).join('')}</div></div>
    </fieldset>

    <fieldset class="card">
      <legend>⚖️ Body <small class="muted">(optional)</small></legend>
      <div class="two">
        <label>Weight [${esc(unit)}]<input type="number" step="0.1" name="weight" value="${v('weight')}"></label>
        <label>Body fat [%]<input type="number" step="0.1" name="bodyFat" value="${v('bodyFat')}"></label>
        <label>Body water [%]<input type="number" step="0.1" name="bodyWater" value="${v('bodyWater')}"></label>
        <label>Muscle mass [%]<input type="number" step="0.1" name="muscle" value="${v('muscle')}"></label>
        <label>Bone mass [${esc(unit)}]<input type="number" step="0.1" name="bone" value="${v('bone')}"></label>
        <label>BMR [kcal]<input type="number" step="1" name="bmr" value="${v('bmr')}"></label>
        <label>BMI<input type="number" step="0.1" name="bmi" value="${v('bmi')}" id="bmi"></label>
      </div>
    </fieldset>

    <fieldset class="card wide">
      <legend>📝 Notes</legend>
      <textarea name="notes" rows="3" placeholder="How was your day? What went well? What will you do better tomorrow?">${v('notes')}</textarea>
    </fieldset>
  </form>

  <div class="card preview" id="preview"></div>

  <div class="actions sticky">
    ${entries()[key] ? '<button class="btn danger" id="del">Delete day</button>' : '<span></span>'}
    <button class="btn primary big" id="save">💾 Save ${isToday ? 'today' : shortDate(key)}</button>
  </div>`;

  const form = document.getElementById('log');
  document.getElementById('pick').onchange = (ev) => { if (ev.target.value) location.hash = `#/log/${ev.target.value}`; };
  form.querySelectorAll('.quick').forEach((q) => q.addEventListener('click', (ev) => {
    const b = ev.target.closest('button');
    if (!b) return;
    form.elements[q.dataset.target].value = b.dataset.v;
    updatePreview();
  }));
  // Allow un-selecting a segmented radio by clicking it again.
  form.querySelectorAll('.seg input').forEach((r) => {
    r.addEventListener('mousedown', () => { r.dataset.was = r.checked; });
    r.addEventListener('click', () => { if (r.dataset.was === 'true') { r.checked = false; updatePreview(); } });
  });

  function updatePreview() {
    const draft = readForm(form);
    const tmp = { ...entries(), [key]: draft };
    const s = S.dayScore(tmp, key, state.settings);
    const m = S.dayMetrics(tmp, key);
    const tonight = S.nightSleepHours(tmp, key);
    const h = state.settings.profile.heightCm;
    const bmiInput = document.getElementById('bmi');
    if (h && draft.weight) {
      const kg = state.settings.profile.weightUnit === 'lb' ? draft.weight * 0.45359237 : draft.weight;
      bmiInput.placeholder = `auto: ${(kg / (h / 100) ** 2).toFixed(1)}`;
    }
    document.getElementById('preview').innerHTML = `
      <div class="preview-score">${ring((s?.score ?? 0) / 100, { size: 96, stroke: 9, label: s?.score ?? '—', sub: 'score', color: scoreColor(s?.score) })}
      <div><b>Live score preview</b><p class="small muted">Each metric is scored against your objectives (ideal = 100, goal = 75, critical = 0).
      ${tonight != null ? `Tonight's sleep (until tomorrow's wake-up): <b>${S.formatHours(tonight)}</b>.` : ''}</p></div></div>
      <div class="chips">${['sleepHours', 'wake', 'outOfBed', 'bedtime', 'screenInBed', 'phone', 'steps'].map((k) => statusChip(k, m[k])).join('')}</div>`;
  }
  form.addEventListener('input', updatePreview);
  form.addEventListener('change', updatePreview);
  updatePreview();

  const doSave = async () => {
    const draft = readForm(form);
    const h = state.settings.profile.heightCm;
    if (h && draft.weight && draft.bmi == null) {
      const kg = state.settings.profile.weightUnit === 'lb' ? draft.weight * 0.45359237 : draft.weight;
      draft.bmi = Math.round((kg / (h / 100) ** 2) * 10) / 10;
    }
    if (!Object.keys(draft).length) return toast('Nothing to save yet – fill in at least one field.', 'warn');
    const before = context();
    const beforeUnlocked = new Set(M.evaluateAchievements(before).filter((a) => a.unlocked).map((a) => a.id));
    const old = entries()[key];
    entries()[key] = draft;
    try {
      await persist();
    } catch (err) {
      if (old) entries()[key] = old; else delete entries()[key];
      return toast(`Could not save: ${esc(err.message)}`, 'error');
    }
    const after = context();
    const gained = after.xp - before.xp;
    const fresh = M.evaluateAchievements(after).filter((a) => a.unlocked && !beforeUnlocked.has(a.id));
    toast(`Saved! ${gained > 0 ? `<b>+${gained} XP</b>` : ''}`);
    if (after.level.level > before.level.level) {
      celebrate(`🎉 Level ${after.level.level}!`, `You are now <b>${S.levelTitle(after.level.level)}</b>. Keep going!`);
    } else if (fresh.length) {
      celebrate('🏅 Achievement unlocked!', fresh.map((a) => `<div class="badge big"><span>${a.icon}</span>${esc(a.name)}<small>${esc(a.desc)}</small></div>`).join(''));
    } else if (after.scores[key] >= 90) confetti();
    renderLog(key);
  };
  document.getElementById('save').onclick = doSave;
  form.addEventListener('submit', (ev) => { ev.preventDefault(); doSave(); });
  state.onSaveShortcut = doSave;

  const del = document.getElementById('del');
  if (del) del.onclick = async () => {
    if (!confirm(`Delete all data for ${longDate(key)}?`)) return;
    const old = entries()[key];
    delete entries()[key];
    try {
      await persist();
      toast('Day deleted');
      renderLog(key);
    } catch (err) {
      entries()[key] = old;
      toast(`Could not delete: ${esc(err.message)}`, 'error');
    }
  };
}

function radio(name, value, label, checked) {
  return `<label class="seg-opt"><input type="radio" name="${esc(name)}" value="${esc(value)}" ${checked ? 'checked' : ''}><span>${label}</span></label>`;
}

function readForm(form) {
  const f = new FormData(form);
  const e = {};
  for (const k of ['wake', 'outOfBed', 'bedtime', 'sleepNote', 'screenNote', 'workedOn', 'sport', 'notes']) {
    const val = (f.get(k) || '').trim();
    if (val) e[k] = val;
  }
  for (const k of ['napHours', 'screenInBedMin', 'phoneMin', 'workHours', 'shallowHours', 'steps', 'sportMin', 'weight', 'bodyFat', 'bodyWater', 'muscle', 'bone', 'bmr', 'bmi', 'mood', 'energy']) {
    const val = f.get(k);
    if (val != null && val !== '' && !Number.isNaN(Number(val))) e[k] = Number(val);
  }
  if (f.get('disrupted')) e.disrupted = f.get('disrupted') === 'yes';
  const habits = {};
  for (const h of state.settings.habits) {
    const val = f.get(`habit:${h.id}`);
    if (val) habits[h.id] = val === 'done';
  }
  if (Object.keys(habits).length) e.habits = habits;
  return e;
}

// ---------------- statistics ----------------

const RANGES = [['30', '30 days'], ['90', '90 days'], ['182', '6 months'], ['365', '1 year'], ['all', 'All time'], ['logged', 'Logged period']];

function rangeKeys(range) {
  const today = todayKey();
  const all = Object.keys(entries()).sort();
  if (!all.length) return S.dateRange(S.addDays(today, -29), today);
  if (range === 'all') return S.dateRange(all[0] < today ? all[0] : today, today);
  if (range === 'logged') return S.dateRange(all[0], all.at(-1));
  return S.dateRange(S.addDays(today, -Number(range) + 1), today);
}

function defaultRange() {
  const recent = S.dateRange(S.addDays(todayKey(), -29), todayKey()).filter((k) => entries()[k]).length;
  return recent >= 5 ? '30' : 'logged';
}

function renderStats() {
  state.statsRange ||= defaultRange();
  const keys = rangeKeys(state.statsRange);
  const e = entries();
  const o = state.settings.objectives;
  const sum = S.periodSummary(e, keys, state.settings);
  const metrics = keys.map((k) => S.dayMetrics(e, k));
  const col = (f) => metrics.map((m) => m[f]);
  const unit = state.settings.profile.weightUnit;

  const tile = (metric, value, extra = '') => {
    const def = METRICS[metric];
    const st = S.tierStatus(value, S.tiers(o, metric));
    return `<div class="tile ${st ? `st-${st}` : 'st-none'}" title="${esc(objectiveText(metric))}"><span>${def.icon} ${def.label}</span><b>${value == null ? '—' : def.fmt(value)}</b><small>${st ? STATUS_TEXT[st] : 'no data'}${extra}</small></div>`;
  };

  main.innerHTML = `
  <div class="page-head"><h1>📊 Statistics</h1>
    <div class="seg ranges">${RANGES.map(([v, l]) => `<button class="${state.statsRange === v ? 'active' : ''}" data-r="${v}">${l}</button>`).join('')}</div></div>
  <p class="muted">${shortDate(keys[0])} → ${shortDate(keys.at(-1))} · ${sum.logged} of ${sum.days} days logged (${Math.round((sum.logged / sum.days) * 100)}%)</p>

  <section class="tiles">
    <div class="tile"><span>⭐ Avg score</span><b style="color:${scoreColor(sum.score)}">${sum.score == null ? '—' : Math.round(sum.score)}</b><small>out of 100</small></div>
    ${tile('sleepHours', sum.sleepHours, ' · avg/night')}
    ${tile('bedtime', sum.bedtime, ' · avg')}
    ${tile('wake', sum.wake, ' · avg')}
    ${tile('outOfBed', sum.outOfBed, ' · avg')}
    ${tile('steps', sum.steps, ' · avg/day')}
    <div class="tile"><span>🏋️ Workouts</span><b>${sum.sportDays}</b><small>${(sum.sportDays / (sum.days / 7)).toFixed(1)}/week · goal ${o.sportPerWeek}</small></div>
    <div class="tile"><span>📵 Screen in bed</span><b>${sum.screenNights}</b><small>nights · avg ${sum.screenInBed == null ? '—' : Math.round(sum.screenInBed)} min</small></div>
    ${tile('deepWork', sum.deepWork, ' · avg/day')}
    <div class="tile"><span>💼 Work</span><b>${S.formatHours(sum.workHours)}</b><small>total</small></div>
  </section>

  <section class="card"><h3>⭐ Daily score</h3><div id="c-score"></div></section>
  <section class="grid cards2">
    <div class="card"><h3>😴 Sleep duration <small class="muted">(night starting that day)</small></h3><div id="c-sleep"></div></div>
    <div class="card"><h3>🔋 Sleep debt</h3><div id="c-debt"></div></div>
    <div class="card"><h3>🌙 Bedtime</h3><div id="c-bed"></div></div>
    <div class="card"><h3>🌅 Wake-up & out of bed</h3><div id="c-wake"></div></div>
    <div class="card"><h3>🚶 Steps</h3><div id="c-steps"></div></div>
    <div class="card"><h3>🧠 Work hours <small class="muted">(deep vs shallow)</small></h3><div id="c-work"></div></div>
    <div class="card"><h3>📵 Screen in bed (min)</h3><div id="c-screen"></div></div>
    <div class="card"><h3>🙂 Mood & energy</h3><div id="c-mood"></div></div>
    <div class="card"><h3>⚖️ Weight [${esc(unit)}]</h3><div id="c-weight"></div></div>
    <div class="card"><h3>📉 Body fat [%]</h3><div id="c-fat"></div></div>
  </section>

  <section class="card"><h3>📅 Weekly summary</h3><div class="scroll-x">${weeklyTable(keys)}</div></section>
  <section class="card"><h3>📆 Calendar</h3><div id="c-hm" class="scroll-x"></div></section>`;

  main.querySelectorAll('.ranges button').forEach((b) => b.onclick = () => { state.statsRange = b.dataset.r; renderStats(); });

  const tierRefs = (metric, fmt) => {
    const t = S.tiers(o, metric);
    return [
      { y: t.ideal, label: `ideal ${fmt(t.ideal)}`, color: STATUS_COLOR.ideal },
      { y: t.goal, label: `goal ${fmt(t.goal)}`, color: STATUS_COLOR.goal },
      { y: t.critical, label: `critical ${fmt(t.critical)}`, color: STATUS_COLOR.critical },
    ];
  };
  const tierColor = (metric) => (v) => STATUS_COLOR[S.tierStatus(v, S.tiers(o, metric))] || '#94a3b8';
  const scores = keys.map((k) => S.dayScore(e, k, state.settings)?.score ?? null);
  const nights = keys.map((k) => S.nightSleepHours(e, k));
  const debtSeries = S.sleepDebtSeries(e, keys, o.sleepNeed ?? 7);

  timeChart(document.getElementById('c-score'), { keys, yMin: 0, yMax: 100, series: [
    { name: 'Score', type: 'bar', values: scores, colorAt: scoreColor, color: '#6366f1' },
    { name: '7-day avg', values: movingAverage(scores), color: '#8b5cf6', dots: false, connectGaps: true },
  ] });
  timeChart(document.getElementById('c-sleep'), { keys, yMin: 0, yFormat: (v) => S.formatHours(v), refs: tierRefs('sleepHours', S.formatHours), series: [
    { name: 'Sleep', type: 'bar', values: nights, colorAt: tierColor('sleepHours'), color: '#6366f1' },
    { name: '7-day avg', values: movingAverage(nights), color: '#6366f1', dots: false, connectGaps: true },
  ] });
  timeChart(document.getElementById('c-debt'), { keys, yMax: 0, yFormat: (v) => S.formatHours(v), series: [
    { name: 'Sleep debt', values: debtSeries.map((d) => (d.hours == null && !e[d.key] ? null : d.debt)), color: '#ef4444', connectGaps: true },
  ] });
  timeChart(document.getElementById('c-bed'), { keys, invert: true, yFormat: S.formatMinutes, refs: tierRefs('bedtime', S.formatMinutes), series: [
    { name: 'Bedtime', values: col('bedtime'), color: '#6366f1', colorAt: tierColor('bedtime') },
    { name: '7-day avg', values: movingAverage(col('bedtime')), color: '#a5b4fc', dots: false, connectGaps: true },
  ] });
  timeChart(document.getElementById('c-wake'), { keys, invert: true, yFormat: S.formatMinutes, refs: tierRefs('wake', S.formatMinutes), series: [
    { name: 'Woke up', values: col('wake'), color: '#f59e0b', colorAt: tierColor('wake') },
    { name: 'Out of bed', values: keys.map((k) => S.toMinutes(e[k]?.outOfBed)), color: '#94a3b8', dashed: true },
  ] });
  timeChart(document.getElementById('c-steps'), { keys, yMin: 0, yFormat: (v) => Math.round(v).toLocaleString(), refs: tierRefs('steps', (v) => Math.round(v).toLocaleString()).slice(0, 2), series: [
    { name: 'Steps', type: 'bar', values: col('steps'), colorAt: tierColor('steps'), color: '#14b8a6' },
    { name: '7-day avg', values: movingAverage(col('steps')), color: '#0f766e', dots: false, connectGaps: true },
  ] });
  timeChart(document.getElementById('c-work'), { keys, yMin: 0, stacked: true, yFormat: (v) => S.formatHours(v), series: [
    { name: 'Deep work', type: 'bar', values: col('deepWork'), color: '#6366f1' },
    { name: 'Shallow work', type: 'bar', values: keys.map((k) => e[k]?.shallowHours ?? null), color: '#c7d2fe' },
  ] });
  timeChart(document.getElementById('c-screen'), { keys, yMin: 0, yFormat: (v) => `${Math.round(v)}m`, series: [
    { name: 'Screen in bed', type: 'bar', values: col('screenInBed'), colorAt: tierColor('screenInBed'), color: '#f59e0b' },
  ] });
  timeChart(document.getElementById('c-mood'), { keys, yMin: 1, yMax: 5, series: [
    { name: 'Mood', values: keys.map((k) => e[k]?.mood ?? null), color: '#ec4899', connectGaps: true },
    { name: 'Energy', values: keys.map((k) => e[k]?.energy ?? null), color: '#eab308', connectGaps: true },
  ] });
  timeChart(document.getElementById('c-weight'), { keys, yFormat: (v) => v.toFixed(1), refs: o.weightTarget != null ? [{ y: o.weightTarget, label: `target ${o.weightTarget}`, color: STATUS_COLOR.ideal }] : [], series: [
    { name: 'Weight', values: col('weight'), color: '#0ea5e9', connectGaps: true },
  ] });
  timeChart(document.getElementById('c-fat'), { keys, yFormat: (v) => v.toFixed(1), refs: o.bodyFatTarget != null ? [{ y: o.bodyFatTarget, label: `target ${o.bodyFatTarget}%`, color: STATUS_COLOR.ideal }] : [], series: [
    { name: 'Body fat', values: col('bodyFat'), color: '#f97316', connectGaps: true },
  ] });
  heatmap(document.getElementById('c-hm'), {
    keys, values: Object.fromEntries(keys.map((k, i) => [k, e[k] ? (scores[i] ?? -1) : null])),
    label: (v) => (v === -1 ? 'Logged (no score)' : `Score: <b>${v}</b>`), onClick: (k) => { location.hash = `#/log/${k}`; },
  });
}

function weeklyTable(keys) {
  const weeks = S.weeklySummaries(entries(), state.settings, keys[0], keys.at(-1)).filter((w) => w.logged).reverse();
  if (!weeks.length) return '<p class="muted">No logged weeks in this period.</p>';
  const o = state.settings.objectives;
  const cell = (metric, v) => {
    const st = S.tierStatus(v, S.tiers(o, metric));
    return `<td class="${st ? `t-${st}` : ''}">${v == null ? '—' : METRICS[metric].fmt(v)}</td>`;
  };
  return `<table class="table"><thead><tr><th>Week of</th><th>Logged</th><th>Score</th><th>Sleep</th><th>Bedtime</th><th>Wake</th><th>Out of bed</th><th>Steps</th><th>Workouts</th><th>Screen nights</th><th>Work</th><th>Weight</th></tr></thead><tbody>
  ${weeks.map((w) => `<tr><td>${shortDate(w.week)}</td><td>${w.logged}/${w.days}</td>
    <td><b style="color:${scoreColor(w.score)}">${w.score == null ? '—' : Math.round(w.score)}</b></td>
    ${cell('sleepHours', w.sleepHours)}${cell('bedtime', w.bedtime)}${cell('wake', w.wake)}${cell('outOfBed', w.outOfBed)}${cell('steps', w.steps)}
    <td class="${w.sportDays >= o.sportPerWeek ? 't-ideal' : ''}">${w.sportDays}</td><td>${w.screenNights}</td><td>${S.formatHours(w.workHours)}</td><td>${w.weight == null ? '—' : w.weight.toFixed(1)}</td></tr>`).join('')}
  </tbody></table>`;
}

// ---------------- history ----------------

function renderHistory() {
  const e = entries();
  const keys = Object.keys(e).sort().reverse();
  main.innerHTML = `<div class="page-head"><h1>🗂️ History</h1><input id="q" type="search" placeholder="Search notes, workouts…"></div>
    <p class="muted">${keys.length} logged days. Click a row to edit it.</p>
    <div class="card scroll-x"><table class="table history" id="hist"></table></div>`;
  const draw = (q = '') => {
    const ql = q.toLowerCase();
    const rows = keys.filter((k) => !ql || k.includes(ql) || JSON.stringify(e[k]).toLowerCase().includes(ql));
    document.getElementById('hist').innerHTML = `<thead><tr><th>Date</th><th>Score</th><th>Sleep</th><th>Wake</th><th>Bed</th><th>Screen</th><th>Steps</th><th>Workout</th><th>Work</th><th>Notes</th></tr></thead><tbody>
    ${rows.map((k) => {
      const x = e[k];
      const s = S.dayScore(e, k, state.settings)?.score;
      const sl = S.nightSleepHours(e, S.addDays(k, -1));
      const note = [x.sleepNote, x.screenNote, x.workedOn, x.notes].filter(Boolean).join(' · ');
      return `<tr data-k="${k}"><td>${shortDate(k)} <small class="muted">${k.slice(0, 4)}</small></td><td><b style="color:${scoreColor(s)}">${s ?? '—'}</b></td>
        <td>${S.formatHours(sl)}</td><td>${x.wake || '—'}</td><td>${x.bedtime || '—'}</td><td>${x.screenInBedMin ? `${x.screenInBedMin}m` : x.screenInBedMin === 0 ? '✓' : '—'}</td>
        <td>${x.steps?.toLocaleString() ?? '—'}</td><td>${esc(x.sport || '')}</td><td>${x.workHours != null ? S.formatHours(x.workHours) : '—'}</td><td class="note">${esc(note)}</td></tr>`;
    }).join('') || '<tr><td colspan="10" class="muted">Nothing found.</td></tr>'}</tbody>`;
  };
  draw();
  document.getElementById('q').oninput = (ev) => draw(ev.target.value);
  document.getElementById('hist').onclick = (ev) => {
    const tr = ev.target.closest('tr[data-k]');
    if (tr) location.hash = `#/log/${tr.dataset.k}`;
  };
}

// ---------------- objectives / settings ----------------

const TIERED = [
  ['sleepHours', 'Sleep per night (hours)', 'number', 0.25],
  ['bedtime', 'Bedtime', 'time'],
  ['wake', 'Wake-up time', 'time'],
  ['outOfBed', 'Time to get out of bed (min)', 'number', 1],
  ['screenInBed', 'Screen in bed (min)', 'number', 5],
  ['phone', 'Phone screen time per day (min)', 'number', 5],
  ['steps', 'Steps per day', 'number', 500],
  ['deepWork', 'Deep work per day (hours)', 'number', 0.5],
];

function renderGoals() {
  const { objectives: o, profile, habits } = state.settings;
  main.innerHTML = `
  <div class="page-head"><h1>🎯 Objectives & habits</h1></div>
  <form id="goals">
    <section class="card">
      <h3>Daily objectives</h3>
      <p class="muted small">Each day is scored from these thresholds: reaching <b class="t-ideal">ideal</b> = 100 pts, <b class="t-goal">goal</b> = 75 pts, <b class="t-critical">critical</b> or worse = 0 pts.</p>
      <div class="scroll-x"><table class="table goals-table"><thead><tr><th>Objective</th><th class="t-ideal">Ideal</th><th class="t-goal">Goal</th><th class="t-critical">Critical</th><th>Weight in score</th></tr></thead><tbody>
      ${TIERED.map(([k, label, type, step]) => `<tr><td>${METRICS[k].icon} ${label}</td>
        ${['ideal', 'goal', 'critical'].map((t) => `<td><input type="${type}" ${step ? `step="${step}"` : ''} name="${k}.${t}" value="${esc(o[k]?.[t] ?? '')}" required></td>`).join('')}
        <td class="muted">${S.SCORE_WEIGHTS[k] ? `${S.SCORE_WEIGHTS[k]}%` : 'stats only'}</td></tr>`).join('')}
      </tbody></table></div>
    </section>

    <section class="grid cards2">
      <div class="card">
        <h3>Other objectives</h3>
        <label>Sleep needed per night for sleep debt (hours)<input type="number" step="0.25" min="0" name="sleepNeed" value="${esc(o.sleepNeed ?? 7)}"></label>
        <label>Workouts per week<input type="number" min="0" step="1" name="sportPerWeek" value="${esc(o.sportPerWeek)}"></label>
        <label>Target weight [${esc(profile.weightUnit)}]<input type="number" step="0.1" name="weightTarget" value="${esc(o.weightTarget ?? '')}"></label>
        <label>Target body fat [%]<input type="number" step="0.1" name="bodyFatTarget" value="${esc(o.bodyFatTarget ?? '')}"></label>
      </div>
      <div class="card">
        <h3>Profile</h3>
        <label>Your name<input name="name" value="${esc(profile.name)}"></label>
        <label>Height [cm] <small class="muted">(for automatic BMI)</small><input type="number" step="0.5" name="heightCm" value="${esc(profile.heightCm ?? '')}"></label>
        <label>Weight unit<select name="weightUnit">${['lb', 'kg'].map((u) => `<option ${profile.weightUnit === u ? 'selected' : ''}>${u}</option>`).join('')}</select></label>
      </div>
    </section>

    <section class="card">
      <h3>Habits checklist</h3>
      <p class="muted small">Yes/no habits you tick in your daily log. They count for ${S.SCORE_WEIGHTS.habits}% of the daily score and each completed habit gives +5 XP.</p>
      <div id="habits">${habits.map(habitRow).join('')}</div>
      <button type="button" class="btn" id="add-habit">➕ Add habit</button>
    </section>

    <div class="actions sticky"><button type="button" class="btn" id="reset">Reset objectives to defaults</button><button class="btn primary big">💾 Save objectives</button></div>
  </form>`;

  const form = document.getElementById('goals');
  document.getElementById('add-habit').onclick = () => {
    document.getElementById('habits').insertAdjacentHTML('beforeend', habitRow({ id: `h-${Date.now().toString(36)}`, name: '', icon: '✅' }));
  };
  document.getElementById('habits').onclick = (ev) => {
    if (ev.target.closest('.rm')) ev.target.closest('.habit-edit').remove();
  };
  document.getElementById('reset').onclick = async () => {
    if (!confirm('Reset all objectives to their default values? Habits and profile are kept.')) return;
    delete state.doc.settings.objectives;
    await persist();
    toast('Objectives reset');
    renderGoals();
  };
  form.onsubmit = async (ev) => {
    ev.preventDefault();
    const f = new FormData(form);
    const num = (k) => (f.get(k) === '' || f.get(k) == null ? null : Number(f.get(k)));
    const objectives = {};
    for (const [k, , type] of TIERED) {
      objectives[k] = Object.fromEntries(['ideal', 'goal', 'critical'].map((t) => [t, type === 'time' ? f.get(`${k}.${t}`) : num(`${k}.${t}`)]));
    }
    Object.assign(objectives, { sleepNeed: num('sleepNeed'), sportPerWeek: num('sportPerWeek'), weightTarget: num('weightTarget'), bodyFatTarget: num('bodyFatTarget') });
    const newHabits = [...form.querySelectorAll('.habit-edit')].map((r) => ({
      id: r.dataset.id, icon: r.querySelector('[name=h-icon]').value.trim() || '✅', name: r.querySelector('[name=h-name]').value.trim(),
    })).filter((h) => h.name);
    state.doc.settings = {
      ...state.doc.settings, objectives, habits: newHabits,
      profile: { name: f.get('name').trim(), heightCm: num('heightCm'), weightUnit: f.get('weightUnit') },
    };
    try {
      await persist();
      toast('Objectives saved 🎯');
    } catch (err) {
      toast(`Could not save: ${esc(err.message)}`, 'error');
    }
  };
}

function habitRow(h) {
  return `<div class="habit-edit" data-id="${esc(h.id)}"><input name="h-icon" value="${esc(h.icon)}" class="icon-input" maxlength="4">
    <input name="h-name" value="${esc(h.name)}" placeholder="Habit name, e.g. Meditate 10 minutes"><button type="button" class="btn rm" title="Remove">🗑️</button></div>`;
}

// ---------------- data ----------------

const CSV_FIELDS = ['wake', 'outOfBed', 'napHours', 'bedtime', 'disrupted', 'sleepNote', 'screenInBedMin', 'screenNote', 'phoneMin', 'workHours', 'shallowHours', 'workedOn', 'steps', 'sport', 'sportMin', 'mood', 'energy', 'weight', 'bodyFat', 'bodyWater', 'muscle', 'bone', 'bmr', 'bmi', 'notes'];

function download(name, content, type) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([content], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

function renderData() {
  const keys = Object.keys(entries()).sort();
  main.innerHTML = `
  <div class="page-head"><h1>💾 Your data</h1></div>
  <section class="grid cards2">
    <div class="card">
      <h3>Export</h3>
      <p class="muted">${keys.length} days logged${keys.length ? ` (${shortDate(keys[0])} → ${shortDate(keys.at(-1))})` : ''}. Data is stored locally in <code>data/data.json</code>, with a daily backup in <code>data/backups/</code>.</p>
      <div class="row"><button class="btn primary" id="exp-json">⬇️ Download JSON backup</button><button class="btn" id="exp-csv">⬇️ Export CSV (Excel)</button></div>
    </div>
    <div class="card">
      <h3>Import</h3>
      <p class="muted">Restore a JSON backup exported from this app. Existing days with the same date are replaced.</p>
      <input type="file" id="imp" accept=".json,application/json">
      <p class="muted small">To import an Excel workbook in the original template format, run:<br><code>python tools/import_excel.py "path\\to\\Habits Template.xlsx"</code></p>
    </div>
  </section>`;

  document.getElementById('exp-json').onclick = () => download(`habits-backup-${todayKey()}.json`, JSON.stringify(state.doc, null, 2), 'application/json');
  document.getElementById('exp-csv').onclick = () => {
    const habits = state.settings.habits;
    const q = (v) => (v == null ? '' : /[",\n;]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
    const header = ['date', 'score', 'sleepHours', ...CSV_FIELDS, ...habits.map((h) => `habit:${h.name}`)];
    const lines = keys.map((k) => {
      const x = entries()[k];
      const sl = S.nightSleepHours(entries(), k);
      return [k, S.dayScore(entries(), k, state.settings)?.score, sl == null ? null : sl.toFixed(2), ...CSV_FIELDS.map((f) => x[f]), ...habits.map((h) => x.habits?.[h.id])].map(q).join(',');
    });
    download(`habits-${todayKey()}.csv`, `\ufeff${[header.map(q).join(','), ...lines].join('\n')}`, 'text/csv');
  };
  document.getElementById('imp').onchange = async (ev) => {
    const file = ev.target.files[0];
    if (!file) return;
    try {
      const doc = JSON.parse(await file.text());
      if (!doc.entries || typeof doc.entries !== 'object') throw new Error('No "entries" found in file');
      const n = Object.keys(doc.entries).length;
      if (!confirm(`Import ${n} days from ${file.name}? Days with the same date will be replaced.`)) return;
      const backup = JSON.parse(JSON.stringify(state.doc));
      Object.assign(state.doc.entries, doc.entries);
      if (doc.settings && confirm('Also import objectives, habits and profile from this file?')) state.doc.settings = doc.settings;
      try {
        await persist();
      } catch (err) {
        state.doc = backup;
        state.settings = S.mergeSettings(state.doc.settings);
        throw err;
      }
      toast(`Imported ${n} days`);
      renderData();
    } catch (err) {
      toast(`Import failed: ${esc(err.message)}`, 'error');
    }
  };
}

// ---------------- router ----------------

const ROUTES = { dashboard: renderDashboard, log: renderLog, stats: renderStats, history: renderHistory, goals: renderGoals, data: renderData };

function currentRoute() {
  const [, name = 'dashboard', arg] = location.hash.split('/');
  return { view: ROUTES[name] ? name : 'dashboard', arg };
}

function route() {
  const { view, arg } = currentRoute();
  document.querySelectorAll('nav a').forEach((a) => a.classList.toggle('active', a.dataset.view === view));
  state.onSaveShortcut = null;
  ROUTES[view](arg);
  window.scrollTo(0, 0);
}

window.addEventListener('hashchange', route);
window.addEventListener('keydown', (ev) => {
  if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 's' && state.onSaveShortcut) {
    ev.preventDefault();
    state.onSaveShortcut();
  }
});
let resizeTimer;
window.addEventListener('resize', () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => {
    const { view } = currentRoute();
    if (view === 'stats' || view === 'dashboard') {
      const y = window.scrollY;
      ROUTES[view]();
      window.scrollTo(0, y);
    }
  }, 250);
});

document.getElementById('theme').onclick = () => {
  const dark = document.documentElement.dataset.theme !== 'dark';
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  localStorage.setItem('theme', dark ? 'dark' : 'light');
};

load().then(route).catch((err) => {
  main.innerHTML = `<div class="card"><h2>⚠️ Could not load your data</h2><p>${esc(err.message)}</p><p>Make sure the app is started with <code>node server.js</code> (or <code>start.bat</code>) and open <a href="http://localhost:4321">http://localhost:4321</a>.</p></div>`;
});
