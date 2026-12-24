/* =============================================================================
   Page editor: plain functions on a page's list of sections, plus undo/redo.
   No DOM here, so it's covered by the unit tests (tests/editor.test.mjs).
   Every function returns a NEW array and never changes the one it was given.
   ============================================================================= */

/** A short unique id for a new section, e.g. "b-k3x9f2a". */
export function newId(existing = []) {
  const taken = new Set(existing);
  let id;
  do id = `b-${Math.random().toString(36).slice(2, 9)}`; while (taken.has(id));
  return id;
}

const clone = (v) => JSON.parse(JSON.stringify(v));

/** Insert a section after position `after` (-1 = at the top; default = at the end). */
export function insertBlock(blocks, block, after = blocks.length - 1) {
  const at = Math.max(0, Math.min(blocks.length, after + 1));
  return [...blocks.slice(0, at), block, ...blocks.slice(at)];
}

/** Move the section at `from` to position `to`. Out-of-range moves change nothing. */
export function moveBlock(blocks, from, to) {
  if (from === to || from < 0 || to < 0 || from >= blocks.length || to >= blocks.length) return blocks;
  const out = [...blocks];
  const [b] = out.splice(from, 1);
  out.splice(to, 0, b);
  return out;
}

/** Copy the section at `i` (with a new id) and put the copy straight after it. */
export function duplicateBlock(blocks, i) {
  const copy = { ...clone(blocks[i]), id: newId(blocks.map((b) => b.id)) };
  return { blocks: insertBlock(blocks, copy, i), index: i + 1, block: copy };
}

export function removeBlock(blocks, i) {
  return blocks.filter((_, j) => j !== i);
}

/** Replace one section's fields (by id). */
export function updateBlock(blocks, id, changes) {
  return blocks.map((b) => (b.id === id ? { ...b, ...changes } : b));
}

/** The public page file for a page slug ("home" is index.html). */
export function pageFile(slug) {
  return slug === 'home' ? 'index.html' : `${slug}.html`;
}

/**
 * Undo/redo history of whole-page snapshots.
 *   history.record(before)  call BEFORE making a change, with the state as it was
 *   history.undo(now)       returns the state to go back to (or null)
 *   history.redo(now)       returns the state to go forward to (or null)
 * Snapshots are stored as JSON text so later edits can't change them.
 */
export class UndoHistory {
  constructor(limit = 60) { this.limit = limit; this.past = []; this.future = []; }
  record(state) {
    const s = JSON.stringify(state);
    if (this.past.at(-1) === s) return;
    this.past.push(s);
    if (this.past.length > this.limit) this.past.shift();
    this.future = [];
  }
  undo(current) {
    if (!this.past.length) return null;
    this.future.push(JSON.stringify(current));
    return JSON.parse(this.past.pop());
  }
  redo(current) {
    if (!this.future.length) return null;
    this.past.push(JSON.stringify(current));
    return JSON.parse(this.future.pop());
  }
  get canUndo() { return this.past.length > 0; }
  get canRedo() { return this.future.length > 0; }
  clear() { this.past = []; this.future = []; }
}

/** Turn a "data-field" path from the preview ("cards.2.title") into its parts. */
export function splitFieldPath(path = '') {
  const [top, index, ...rest] = String(path).split('.');
  return { top: top || '', index: /^\d+$/.test(index ?? '') ? Number(index) : null, sub: rest.join('.') || (/^\d+$/.test(index ?? '') ? '' : index || '') };
}
