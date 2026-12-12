import { test } from 'node:test';
import assert from 'node:assert/strict';
import { heatmap } from '../../public/js/charts.js';
import { dateRange } from '../../public/shared/stats.js';

function createMockElement({ clientWidth = 360, clientHeight = 200, overflowX = 'auto', parentElement = null } = {}) {
  const children = [];
  const el = {
    attrs: {},
    children,
    clientWidth,
    clientHeight,
    scrollLeft: 0,
    isConnected: true,
    parentElement,
    _overflowX: overflowX,
    get scrollWidth() {
      const svg = children.find((c) => c.tag === 'svg');
      const contentWidth = svg
        ? Number(svg.attrs.width || 0)
        : children.reduce((max, c) => Math.max(max, c.scrollWidth || 0), 0);
      return Math.max(this.clientWidth, contentWidth);
    },
    set innerHTML(_v) {
      children.length = 0;
    },
    appendChild(child) {
      child.parentElement = this;
      children.push(child);
      return child;
    },
    setAttribute(k, v) {
      this.attrs[k] = v;
    },
    addEventListener() {},
  };
  return el;
}

function withMockDom(fn) {
  const prevDoc = globalThis.document;
  const prevStyle = globalThis.getComputedStyle;
  const prevRaf = globalThis.requestAnimationFrame;
  const rafQueue = [];

  globalThis.document = {
    body: { tag: 'body' },
    documentElement: { tag: 'html' },
    createElementNS(_ns, tag) {
      return {
        tag,
        attrs: {},
        children: [],
        textContent: '',
        setAttribute(k, v) {
          this.attrs[k] = v;
        },
        appendChild(child) {
          this.children.push(child);
          return child;
        },
        addEventListener() {},
      };
    },
  };
  globalThis.getComputedStyle = (node) => ({ overflowX: node._overflowX || 'visible' });
  globalThis.requestAnimationFrame = (cb) => {
    rafQueue.push(cb);
    return rafQueue.length;
  };

  try {
    fn({
      flushRaf: () => {
        while (rafQueue.length) rafQueue.shift()();
      },
    });
  } finally {
    globalThis.document = prevDoc;
    globalThis.getComputedStyle = prevStyle;
    globalThis.requestAnimationFrame = prevRaf;
  }
}

test('heatmap scrolls overflowing container completely to the right by default', () => {
  withMockDom(({ flushRaf }) => {
    const container = createMockElement({ clientWidth: 360, overflowX: 'auto' });
    const keys = dateRange('2025-12-11', '2026-12-10');
    const values = Object.fromEntries(keys.map((k) => [k, 80]));

    heatmap(container, { keys, values });

    assert.ok(container.scrollWidth > container.clientWidth, '12-month heatmap should overflow a 360px container');
    assert.equal(container.scrollLeft, container.scrollWidth - container.clientWidth);

    // Also verifies rAF pass keeps it pinned to the right if clientWidth changes during layout
    container.clientWidth = 320;
    flushRaf();
    assert.equal(container.scrollLeft, container.scrollWidth - 320);
  });
});

test('heatmap stays at scrollLeft 0 when duration fits within container', () => {
  withMockDom(({ flushRaf }) => {
    const container = createMockElement({ clientWidth: 1000, overflowX: 'auto' });
    const keys = dateRange('2026-11-11', '2026-12-10');
    const values = Object.fromEntries(keys.map((k) => [k, 90]));

    heatmap(container, { keys, values });
    flushRaf();

    assert.equal(container.scrollWidth, container.clientWidth);
    assert.equal(container.scrollLeft, 0);
  });
});

test('heatmap scrolls scrollable ancestor when rendered inside expanded modal wrapper', () => {
  withMockDom(({ flushRaf }) => {
    const modalBody = createMockElement({ clientWidth: 380, clientHeight: 400, overflowX: 'auto' });
    const canvas = createMockElement({ clientWidth: 380, clientHeight: 400, overflowX: 'visible' });
    modalBody.appendChild(canvas);

    const keys = dateRange('2025-12-11', '2026-12-10');
    const values = Object.fromEntries(keys.map((k) => [k, 75]));

    heatmap(canvas, { keys, values, fit: true });
    flushRaf();

    assert.ok(modalBody.scrollWidth > modalBody.clientWidth, 'expanded 12-month heatmap should overflow modal body');
    assert.equal(canvas.scrollLeft, 0);
    assert.equal(modalBody.scrollLeft, modalBody.scrollWidth - modalBody.clientWidth);
  });
});

test('heatmap highlights selectedKey with ring and centers off-screen selected day', () => {
  withMockDom(({ flushRaf }) => {
    const container = createMockElement({ clientWidth: 360, overflowX: 'auto' });
    const keys = dateRange('2025-12-11', '2026-12-10');
    const values = Object.fromEntries(keys.map((k) => [k, 80]));
    const selectedKey = '2026-04-15';

    heatmap(container, { keys, values, selectedKey });
    flushRaf();

    const svg = container.children.find((c) => c.tag === 'svg');
    const selectedRect = svg.children.find((c) => c.tag === 'rect' && c.attrs['data-day'] === selectedKey);
    const ring = svg.children.find((c) => c.tag === 'rect' && c.attrs.class === 'hm-selected-ring');
    assert.ok(selectedRect, 'selected day rect should exist');
    assert.ok(selectedRect.attrs.class.includes('hm-selected'), 'selected day rect should have hm-selected class');
    assert.ok(ring, 'selected day ring overlay should exist');
    assert.equal(ring, svg.children.at(-1), 'ring should be rendered on top of all cells');

    const maxScroll = container.scrollWidth - container.clientWidth;
    assert.ok(
      container.scrollLeft > 0 && container.scrollLeft < maxScroll,
      'earlier selected day should be scrolled into view rather than pinned right',
    );
  });
});
