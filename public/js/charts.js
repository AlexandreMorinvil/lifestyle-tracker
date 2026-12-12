// Tiny dependency-free SVG chart helpers.
import { fromKey } from '../shared/stats.js';

const NS = 'http://www.w3.org/2000/svg';

function el(tag, attrs = {}, parent) {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) if (v != null) e.setAttribute(k, v);
  if (parent) parent.appendChild(e);
  return e;
}

let tooltip;
export function showTooltip(html, x, y, { centered = false, flipBelowY } = {}) {
  if (!tooltip) {
    tooltip = document.createElement('div');
    tooltip.className = 'chart-tooltip';
    document.body.appendChild(tooltip);
  }
  tooltip.innerHTML = html;
  tooltip.style.display = 'block';
  const r = tooltip.getBoundingClientRect();
  const rawLeft = centered ? x - r.width / 2 : x + 14;
  const left = Math.max(8, Math.min(window.innerWidth - r.width - 8, rawLeft));
  let top = y - r.height - 10;
  if (top < 8 && flipBelowY != null) top = flipBelowY + 10;
  tooltip.style.left = `${left}px`;
  tooltip.style.top = `${Math.max(8, top)}px`;
}
export function hideTooltip() {
  if (tooltip) tooltip.style.display = 'none';
}

function niceTicks(min, max, count = 5) {
  const span = max - min || 1;
  const step0 = span / count;
  const mag = 10 ** Math.floor(Math.log10(step0));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= step0);
  const ticks = [];
  for (let v = Math.ceil(min / step) * step; v <= max + 1e-9; v += step) ticks.push(+v.toFixed(10));
  return ticks;
}

const shortDate = (k) => fromKey(k).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });

/**
 * series: [{ name, color, type: 'line'|'bar'|'area', values: (number|null)[], dashed }]
 * refs:   [{ y, label, color }]
 */
export function timeChart(
  container,
  {
    keys,
    series,
    refs = [],
    yFormat = (v) => v,
    xTooltipFormat,
    yMin,
    yMax,
    height = 220,
    invert = false,
    stacked = false,
  },
) {
  container.innerHTML = '';
  const width = Math.max(320, container.clientWidth || 600);
  const large = height >= 360;
  const pad = large ? { l: 68, r: 18, t: 16, b: 32 } : { l: 60, r: 12, t: 12, b: 26 };
  const W = width - pad.l - pad.r;
  const H = height - pad.t - pad.b;
  const svg = el('svg', { viewBox: `0 0 ${width} ${height}`, width: '100%', height, class: 'chart' }, container);

  const all = [];
  const stackTotals = keys.map(() => 0);
  for (const s of series) {
    s.values.forEach((v, i) => {
      if (v == null) return;
      if (stacked && s.type === 'bar') {
        stackTotals[i] += v;
        all.push(stackTotals[i]);
      } else all.push(v);
    });
  }
  refs.forEach((r) => r.y != null && all.push(r.y));
  if (all.length === refs.filter((r) => r.y != null).length) {
    el('text', { x: width / 2, y: height / 2, 'text-anchor': 'middle', class: 'chart-empty' }, svg).textContent =
      'No data for this period yet';
    return;
  }
  let lo = yMin ?? Math.min(...all);
  let hi = yMax ?? Math.max(...all);
  if (lo === hi) {
    lo -= 1;
    hi += 1;
  }
  const margin = (hi - lo) * 0.08;
  if (yMin == null) lo -= margin;
  if (yMax == null) hi += margin;

  const n = keys.length;
  const band = W / n;
  const xAt = (i) => pad.l + band * (i + 0.5);
  const yAt = (v) => {
    const t = (v - lo) / (hi - lo);
    return pad.t + (invert ? t : 1 - t) * H;
  };

  const tickCount = Math.max(5, Math.min(12, Math.round(H / 55)));
  for (const t of niceTicks(lo, hi, tickCount)) {
    const y = yAt(t);
    el('line', { x1: pad.l, x2: width - pad.r, y1: y, y2: y, class: 'gridline' }, svg);
    el('text', { x: pad.l - 6, y: y + 4, 'text-anchor': 'end', class: 'axis' }, svg).textContent = yFormat(t);
  }
  const labelEvery = Math.ceil(n / Math.max(2, Math.floor(W / 70)));
  keys.forEach((k, i) => {
    if (i % labelEvery === 0)
      el('text', { x: xAt(i), y: height - 8, 'text-anchor': 'middle', class: 'axis' }, svg).textContent = shortDate(k);
  });

  for (const r of refs) {
    if (r.y == null) continue;
    const y = yAt(r.y);
    el('line', { x1: pad.l, x2: width - pad.r, y1: y, y2: y, stroke: r.color, class: 'ref' }, svg);
    el(
      'text',
      { x: width - pad.r - 4, y: y - 4, 'text-anchor': 'end', fill: r.color, class: 'ref-label' },
      svg,
    ).textContent = r.label;
  }

  const base = keys.map(() => 0);
  for (const s of series) {
    if (s.type === 'bar') {
      const bw = Math.max(1, Math.min(84, band * 0.7));
      s.values.forEach((v, i) => {
        if (v == null) return;
        const from = stacked ? base[i] : Math.max(lo, 0);
        const to = from + (stacked ? v : v - from);
        const y1 = yAt(to),
          y0 = yAt(from);
        el(
          'rect',
          {
            x: xAt(i) - bw / 2,
            y: Math.min(y0, y1),
            width: bw,
            height: Math.max(0.5, Math.abs(y0 - y1)),
            rx: Math.min(3, bw / 3),
            fill: s.colorAt ? s.colorAt(v, i) : s.color,
            opacity: 0.9,
          },
          svg,
        );
        if (stacked) base[i] += v;
      });
    } else {
      let d = '';
      let pen = false;
      s.values.forEach((v, i) => {
        if (v == null) {
          if (!s.connectGaps) pen = false;
          return;
        }
        d += `${pen ? 'L' : 'M'}${xAt(i).toFixed(1)},${yAt(v).toFixed(1)}`;
        pen = true;
      });
      el(
        'path',
        {
          d,
          fill: 'none',
          stroke: s.color,
          'stroke-width': s.width || 2,
          'stroke-dasharray': s.dashed ? '5 4' : null,
          'stroke-linejoin': 'round',
          'stroke-linecap': 'round',
        },
        svg,
      );
      if (s.dots !== false && (n <= 120 || band >= 7)) {
        const dotR = large ? 3.5 : 2.6;
        s.values.forEach((v, i) => {
          if (v != null)
            el('circle', { cx: xAt(i), cy: yAt(v), r: dotR, fill: s.colorAt ? s.colorAt(v, i) : s.color }, svg);
        });
      }
    }
  }

  const cursor = el('line', { y1: pad.t, y2: pad.t + H, class: 'cursor', visibility: 'hidden' }, svg);
  const overlay = el('rect', { x: pad.l, y: pad.t, width: W, height: H, fill: 'transparent' }, svg);
  overlay.addEventListener('mousemove', (ev) => {
    const box = svg.getBoundingClientRect();
    const sx = ((ev.clientX - box.left) / box.width) * width;
    const i = Math.max(0, Math.min(n - 1, Math.floor((sx - pad.l) / band)));
    cursor.setAttribute('x1', xAt(i));
    cursor.setAttribute('x2', xAt(i));
    cursor.setAttribute('visibility', 'visible');
    const rows = series
      .filter((s) => !s.hideInTooltip)
      .map(
        (s) =>
          `<div><span class="dot" style="background:${s.color}"></span>${s.name}: <b>${s.values[i] == null ? '—' : yFormat(s.values[i])}</b></div>`,
      )
      .join('');
    const ttTitle = xTooltipFormat
      ? xTooltipFormat(keys[i], i)
      : fromKey(keys[i]).toLocaleDateString(undefined, {
          weekday: 'short',
          month: 'short',
          day: 'numeric',
          year: 'numeric',
        });
    showTooltip(`<div class="tt-date">${ttTitle}</div>${rows}`, ev.clientX, ev.clientY);
  });
  overlay.addEventListener('mouseleave', () => {
    cursor.setAttribute('visibility', 'hidden');
    hideTooltip();
  });
}

/** GitHub-style calendar heatmap. values: {key: number | null}. */
export function heatmap(
  container,
  { keys, values, onClick, label = (v) => `${v}`, classFor = heatClass, fit = false, selectedKey = null },
) {
  container.innerHTML = '';
  if (!keys.length) return;
  const first = fromKey(keys[0]);
  const offset = (first.getDay() + 6) % 7;
  const cols = Math.ceil((keys.length + offset) / 7);
  let cell = 14,
    gap = 3,
    left = 30,
    top = 18;
  if (fit) {
    const availW = Math.max(320, container.clientWidth || 800);
    const availH = Math.max(240, container.clientHeight || 400);
    const byW = Math.floor((availW - 44) / Math.max(1, cols) / 1.2);
    const byH = Math.floor((availH - 36) / 7 / 1.2);
    cell = Math.max(18, Math.min(48, Math.min(byW, byH)));
    gap = Math.max(3, Math.round(cell * 0.2));
    left = cell >= 24 ? 40 : 30;
    top = cell >= 24 ? 24 : 18;
  }
  const rx = Math.max(3, Math.round(cell * 0.2));
  const width = left + cols * (cell + gap);
  const height = top + 7 * (cell + gap);
  const svg = el('svg', { viewBox: `0 0 ${width} ${height}`, width, height, class: 'heatmap' }, container);
  ['Mon', '', 'Wed', '', 'Fri', '', 'Sun'].forEach((d, i) => {
    if (d)
      el('text', { x: 0, y: top + i * (cell + gap) + Math.round(cell * 0.72), class: 'axis' }, svg).textContent = d;
  });
  let lastMonth = -1;
  let selectedPos = null;
  keys.forEach((k, idx) => {
    const p = idx + offset;
    const c = Math.floor(p / 7),
      r = p % 7;
    const x = left + c * (cell + gap),
      y = top + r * (cell + gap);
    const date = fromKey(k);
    if (r === 0 || idx === 0) {
      if (date.getMonth() !== lastMonth && (date.getDate() <= 7 || idx === 0)) {
        el('text', { x, y: top - 7, class: 'axis' }, svg).textContent = date.toLocaleDateString(undefined, {
          month: 'short',
        });
        lastMonth = date.getMonth();
      }
    }
    const v = values[k];
    const isSelected = Boolean(selectedKey && k === selectedKey);
    if (isSelected) selectedPos = { x, y };
    const rect = el(
      'rect',
      {
        x,
        y,
        width: cell,
        height: cell,
        rx,
        class: `hm ${classFor(v, k)}${isSelected ? ' hm-selected' : ''}`,
        'data-day': k,
      },
      svg,
    );
    rect.addEventListener('mousemove', (ev) =>
      showTooltip(
        `<div class="tt-date">${date.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })}${isSelected ? ' · Selected' : ''}</div>${v == null ? 'Not logged' : label(v, k)}`,
        ev.clientX,
        ev.clientY,
      ),
    );
    rect.addEventListener('mouseleave', hideTooltip);
    if (onClick)
      rect.addEventListener('click', () => {
        hideTooltip();
        onClick(k);
      });
  });
  if (selectedPos) {
    el(
      'rect',
      {
        x: selectedPos.x - 1.5,
        y: selectedPos.y - 1.5,
        width: cell + 3,
        height: cell + 3,
        rx: rx + 1,
        class: 'hm-selected-ring',
      },
      svg,
    );
  }
  scrollHeatmap(container, selectedPos ? selectedPos.x + cell / 2 : null);
}

function findHorizontalScrollContainer(container) {
  let node = container;
  while (node && node !== document.body && node !== document.documentElement) {
    if (typeof getComputedStyle === 'function') {
      const ox = getComputedStyle(node).overflowX;
      if (ox === 'auto' || ox === 'scroll') return node;
    } else if (node.scrollWidth > node.clientWidth) {
      return node;
    }
    node = node.parentElement;
  }
  return container;
}

function scrollHeatmap(container, focusX = null) {
  const scroller = findHorizontalScrollContainer(container);
  if (!scroller) return;
  const apply = () => {
    const maxScroll = Math.max(0, scroller.scrollWidth - scroller.clientWidth);
    if (focusX != null && maxScroll > 0 && focusX < maxScroll + 16) {
      scroller.scrollLeft = Math.max(0, Math.min(maxScroll, Math.round(focusX - scroller.clientWidth / 2)));
    } else {
      scroller.scrollLeft = maxScroll;
    }
  };
  apply();
  if (typeof requestAnimationFrame === 'function') {
    requestAnimationFrame(() => {
      if (scroller.isConnected !== false) apply();
    });
  }
}

function heatClass(v) {
  if (v == null) return 'hm-empty';
  if (v === -1) return 'hm-logged';
  if (v >= 100) return 'hm-5';
  if (v >= 85) return 'hm-4';
  if (v >= 70) return 'hm-3';
  if (v >= 50) return 'hm-2';
  if (v >= 25) return 'hm-1';
  return 'hm-0';
}

/** Circular progress ring. */
export function ring(progress, { size = 120, stroke = 10, color = 'var(--accent)', label = '', sub = '' } = {}) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const p = Math.max(0, Math.min(1, progress || 0));
  return `<svg class="ring" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
    <circle cx="${size / 2}" cy="${size / 2}" r="${r}" stroke-width="${stroke}" class="ring-bg" fill="none"/>
    <circle cx="${size / 2}" cy="${size / 2}" r="${r}" stroke-width="${stroke}" fill="none" stroke="${color}"
      stroke-linecap="round" stroke-dasharray="${c}" stroke-dashoffset="${c * (1 - p)}" transform="rotate(-90 ${size / 2} ${size / 2})"/>
    <text x="50%" y="${sub ? '47%' : '53%'}" text-anchor="middle" class="ring-label">${label}</text>
    ${sub ? `<text x="50%" y="64%" text-anchor="middle" class="ring-sub">${sub}</text>` : ''}
  </svg>`;
}

/** 7-day trailing moving average. */
export function movingAverage(values, window = 7) {
  return values.map((_, i) => {
    const w = values.slice(Math.max(0, i - window + 1), i + 1).filter((v) => v != null);
    return w.length >= Math.min(3, window) ? w.reduce((a, b) => a + b, 0) / w.length : null;
  });
}
