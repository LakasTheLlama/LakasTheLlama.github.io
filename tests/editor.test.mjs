// Unit tests for the page editor helpers and the colour contrast checks.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  newId, insertBlock, moveBlock, duplicateBlock, removeBlock, updateBlock, pageFile, UndoHistory, splitFieldPath,
} from '../assets/js/admin/editor/ops.js';
import { normaliseHex, contrastRatio, checkTheme, CLUB_COLOURS } from '../assets/js/lib/contrast.js';

const page = () => [{ id: 'a', type: 'hero', data: { title: 'A' } }, { id: 'b', type: 'cta', data: {} }, { id: 'c', type: 'faq', data: {} }];
const ids = (bs) => bs.map((b) => b.id).join('');

test('insert, move, remove and update never change the original list', () => {
  const p = page();
  const snapshot = JSON.stringify(p);
  assert.equal(ids(insertBlock(p, { id: 'x' })), 'abcx');
  assert.equal(ids(insertBlock(p, { id: 'x' }, -1)), 'xabc');
  assert.equal(ids(insertBlock(p, { id: 'x' }, 0)), 'axbc');
  assert.equal(ids(moveBlock(p, 0, 2)), 'bca');
  assert.equal(ids(moveBlock(p, 2, 0)), 'cab');
  assert.equal(moveBlock(p, 0, 5), p, 'out-of-range move is ignored');
  assert.equal(ids(removeBlock(p, 1)), 'ac');
  assert.equal(updateBlock(p, 'b', { hidden: true })[1].hidden, true);
  assert.equal(JSON.stringify(p), snapshot);
});

test('duplicate makes a deep copy with a new id, straight after the original', () => {
  const p = page();
  const { blocks, index, block } = duplicateBlock(p, 0);
  assert.equal(index, 1);
  assert.equal(blocks.length, 4);
  assert.notEqual(block.id, 'a');
  assert.deepEqual(block.data, { title: 'A' });
  block.data.title = 'changed';
  assert.equal(p[0].data.title, 'A', 'copy is independent');
});

test('newId avoids ids already used', () => {
  const seen = new Set();
  for (let i = 0; i < 200; i++) seen.add(newId([...seen]));
  assert.equal(seen.size, 200);
  assert.match(newId(), /^b-[a-z0-9]+$/);
});

test('undo and redo walk back and forward through snapshots', () => {
  const h = new UndoHistory(3);
  let state = { n: 1 };
  assert.equal(h.undo(state), null);
  h.record(state); state = { n: 2 };
  h.record(state); state = { n: 3 };
  state.n = 3;
  assert.ok(h.canUndo);
  state = h.undo(state); assert.equal(state.n, 2);
  state = h.undo(state); assert.equal(state.n, 1);
  assert.equal(h.undo(state), null);
  state = h.redo(state); assert.equal(state.n, 2);
  h.record(state); // a new change clears redo
  assert.equal(h.canRedo, false);
  for (let i = 0; i < 10; i++) h.record({ n: 10 + i });
  assert.equal(h.past.length, 3, 'history is capped');
  h.record({ n: 19 });
  assert.equal(h.past.length, 3, 'identical snapshot not recorded twice');
});

test('page files and preview field paths', () => {
  assert.equal(pageFile('home'), 'index.html');
  assert.equal(pageFile('play'), 'play.html');
  assert.deepEqual(splitFieldPath('title'), { top: 'title', index: null, sub: '' });
  assert.deepEqual(splitFieldPath('cards.2.title'), { top: 'cards', index: 2, sub: 'title' });
  assert.deepEqual(splitFieldPath('buttons.0.label'), { top: 'buttons', index: 0, sub: 'label' });
  assert.deepEqual(splitFieldPath('button.label'), { top: 'button', index: null, sub: 'label' });
});

test('contrast ratios match WCAG reference values', () => {
  assert.equal(normaliseHex('fff'), '#FFFFFF');
  assert.equal(normaliseHex('#1e4fd8'), '#1E4FD8');
  assert.equal(normaliseHex('blue'), null);
  assert.equal(contrastRatio('#000000', '#FFFFFF'), 21);
  assert.equal(contrastRatio('#FFFFFF', '#FFFFFF'), 1);
  assert.equal(contrastRatio('#777777', '#FFFFFF'), 4.48);
  assert.equal(contrastRatio('nope', '#FFFFFF'), null);
});

test('the club colours pass every check; a pale blue fails the right ones', () => {
  assert.ok(checkTheme(CLUB_COLOURS).every((c) => c.ok), JSON.stringify(checkTheme(CLUB_COLOURS)));
  const bad = checkTheme({ ...CLUB_COLOURS, primary: '#7FB2FF' });
  const failed = bad.filter((c) => !c.ok).map((c) => c.id);
  assert.deepEqual(failed, ['links', 'primary-button']);
  assert.ok(checkTheme({ primary: 'rubbish' }).every((c) => c.ok), 'invalid values fall back to club colours');
});

test('every section on every demo page survives the edit form unchanged', async () => {
  const { readFileSync, readdirSync } = await import('node:fs');
  const { LIBRARY, toForm, fromForm, blockSummary } = await import('../assets/js/admin/editor/library.js');
  const dir = new URL('../assets/data/demo/', import.meta.url);
  let n = 0;
  for (const f of readdirSync(dir).filter((x) => x.endsWith('.json'))) {
    const { page } = JSON.parse(readFileSync(new URL(f, dir), 'utf8'));
    for (const b of page.blocks) {
      assert.ok(LIBRARY[b.type], `${f}: no editor for "${b.type}"`);
      const back = fromForm(b.type, toForm(b.type, b.data), b.data);
      // Blank values and the settings a section uses anyway when none is set don't count as changes.
      const DEFAULTS = { tone: 'light', imageSide: 'right', style: 'light' };
      const clean = (o) => JSON.parse(JSON.stringify(o, (k, v) => (v === null || v === '' || DEFAULTS[k] === v
        || (Array.isArray(v) && !v.length && k !== 'competitions') ? undefined : v)));
      assert.deepEqual(clean(back), clean(b.data), `${f}: ${b.type} changed after a round trip`);
      assert.equal(typeof blockSummary(b), 'string');
      n++;
    }
  }
  assert.ok(n >= 20, `checked ${n} sections`);
});

test('every section type has starting content and a label', async () => {
  const { LIBRARY, ADD_ORDER } = await import('../assets/js/admin/editor/library.js');
  assert.deepEqual([...ADD_ORDER].sort(), Object.keys(LIBRARY).sort());
  for (const [type, def] of Object.entries(LIBRARY)) {
    assert.ok(def.label && def.description && def.icon, type);
    assert.equal(typeof def.defaults(), 'object', type);
    for (const f of def.fields) assert.ok(f.type === 'heading' || f.name, `${type}: field without a name`);
  }
});
