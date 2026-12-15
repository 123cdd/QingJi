// tests/harness.mjs — lead-owned mini test harness (no dependencies).
// Usage inside a card test file:
//   import { suite, test, finish, assert, eq, ... } from './harness.mjs';
//   suite('T-201', 'title');  await test('1', 'acceptance text', async () => { ... });  finish();
// Every acceptance line of the card gets one numbered check; finish() sets exit code 1 if any failed.
import { readFile, access } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const results = [];
let suiteId = '';

export const ROOT = fileURLToPath(new URL('../', import.meta.url));

export function suite(id, title = '') {
  suiteId = id;
  console.log(`\n== ${id}${title ? ' ' + title : ''} ==`);
}

export async function test(id, title, fn) {
  const full = `${suiteId}.${id}`;
  try {
    await fn();
    results.push({ ok: true, full });
    console.log(`  ok   ${full}  ${title}`);
  } catch (e) {
    results.push({ ok: false, full });
    const msg = String(e && e.message !== undefined ? e.message : e).split('\n').join('\n       ');
    console.log(`  FAIL ${full}  ${title}\n       ${msg}`);
  }
}

export function finish() {
  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} checks passed${failed.length ? ' -- FAILED: ' + failed.map((f) => f.full).join(', ') : ''}`);
  process.exitCode = failed.length ? 1 : 0;
  return failed.length;
}

export function assert(cond, msg) {
  if (!cond) throw new Error(msg || 'assertion failed');
}

export function eq(actual, expected, msg) {
  if (actual !== expected) throw new Error(`${msg || 'not equal'}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
}

export function deepEq(actual, expected, msg) {
  const a = JSON.stringify(actual);
  const b = JSON.stringify(expected);
  if (a !== b) throw new Error(`${msg || 'deep not equal'}: expected ${b}, got ${a}`);
}

export function approx(actual, expected, eps = 1e-9, msg) {
  if (typeof actual !== 'number' || Math.abs(actual - expected) > eps) {
    throw new Error(`${msg || 'not approx equal'}: expected ${expected}, got ${actual}`);
  }
}

export async function rejects(fnOrPromise, pattern, msg) {
  let threw = false;
  let err;
  try {
    await (typeof fnOrPromise === 'function' ? fnOrPromise() : fnOrPromise);
  } catch (e) {
    threw = true;
    err = e;
  }
  if (!threw) throw new Error(msg || 'expected function to reject');
  if (pattern && !pattern.test(String(err && err.message))) {
    throw new Error(`${msg || 'rejection message mismatch'}: got "${err && err.message}", expected /${pattern}/`);
  }
  return err;
}

export async function read(rel) {
  return readFile(path.join(ROOT, rel), 'utf8');
}

export async function exists(rel) {
  try {
    await access(path.join(ROOT, rel));
    return true;
  } catch {
    return false;
  }
}

// Extract the CSS rule body for a selector that starts with `selector` (first match), e.g. cssBlock(css, '.tab') -> 'min-height: 56px; ...'
export function cssBlock(css, selector) {
  const re = new RegExp(`(^|})\\s*(${selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[^{}]*)\\{([^}]*)\\}`);
  const m = css.match(re);
  if (!m) throw new Error(`CSS rule not found: ${selector}`);
  return { selector: m[2].trim(), body: m[3] };
}

export function pxValue(body, prop) {
  const m = body.match(new RegExp(`(?:^|;)\\s*${prop}\\s*:\\s*(\\d+(?:\\.\\d+)?)px`));
  return m ? Number(m[1]) : null;
}
