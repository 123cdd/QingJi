#!/usr/bin/env node
// 轻记 loop：串行循环的“验证器”。只做确定性的事，不调用模型。
//   node loop.mjs status            列出所有卡片状态
//   node loop.mjs next              打印下一张未通过的卡片 id
//   node loop.mjs verify <cardId> [--run=runs/T-xxx-ts]   NOOP 闸 -> 越界检查 -> 跑 verify -> 记录状态 -> PASS 时提交
// 退出码：0 PASS / 1 verify 失败 / 2 越界 / 3 NOOP / 4 用法或配置错误
import { readFileSync, writeFileSync, appendFileSync, mkdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join, relative } from 'node:path';

const ROOT = dirname(fileURLToPath(import.meta.url));
const PRD = join(ROOT, 'prd.json');
const PROGRESS = join(ROOT, 'progress.txt');
// lead 专属文件：implementer 改了也不算“越界提交”，但会被单独提示
const LEAD_ONLY = [/^prd\.json$/, /^progress\.txt$/, /^AGENTS\.md$/, /^loop\.mjs$/, /^tests\//, /^runs\//, /^\.agents\//, /^package(-lock)?\.json$/, /^server\.mjs$/, /^\.gitignore$/, /^_.*\.mjs$/];

const p2 = (n) => String(n).padStart(2, '0');
const stamp = () => { const d = new Date(); return `${d.getFullYear()}${p2(d.getMonth() + 1)}${p2(d.getDate())}-${p2(d.getHours())}${p2(d.getMinutes())}${p2(d.getSeconds())}`; };
const load = () => JSON.parse(readFileSync(PRD, 'utf8'));
const save = (prd) => writeFileSync(PRD, JSON.stringify(prd, null, 2) + '\n', 'utf8');
const git = (...args) => {
  const r = spawnSync('git', args, { cwd: ROOT, encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`git ${args.join(' ')} failed:\n${r.stderr}`);
  return r.stdout;
};
const changed = (paths) =>
  git('status', '--porcelain', '--untracked-files=all', '--', ...paths)
    .split('\n')
    .filter(Boolean)
    .map((l) => l.slice(3).trim().replace(/^"|"$/g, '').split(' -> ').pop().replace(/\\/g, '/'));
const appendProgress = (id, status, lesson) => appendFileSync(PROGRESS, `${new Date().toLocaleString('zh-CN', { hour12: false })} | ${id} | ${status} | ${String(lesson).replace(/\s+/g, ' ').slice(0, 300)}\n`, 'utf8');

const [cmd = 'status', ...rest] = process.argv.slice(2);

if (cmd === 'status') {
  const prd = load();
  for (const s of [...prd.stories].sort((a, b) => a.priority - b.priority)) {
    const mark = s.passes ? 'PASS' : s.attempted ? 'todo*' : 'todo ';
    console.log(`${mark}  ${s.id}  attempted=${s.attempted}  ${s.title}`);
  }
  process.exit(0);
}

if (cmd === 'next') {
  const s = [...load().stories].sort((a, b) => a.priority - b.priority).find((x) => !x.passes);
  if (!s) { console.log('ALL DONE'); process.exit(0); }
  console.log(s.id);
  process.exit(0);
}

if (cmd === 'verify') {
  const id = rest[0];
  const runDirArg = rest.find((a) => a.startsWith('--run='));
  const prd = load();
  const card = prd.stories.find((s) => s.id === id);
  if (!card) { console.error(`unknown card: ${id}`); process.exit(4); }
  if (card.passes) { console.log(JSON.stringify({ id, result: 'ALREADY_PASS' })); process.exit(0); }

  card.attempted = (card.attempted || 0) + 1;
  const dir = runDirArg ? join(ROOT, runDirArg.slice(6)) : join(ROOT, 'runs', `${id}-${stamp()}`);
  mkdirSync(dir, { recursive: true });

  // 1) NOOP 闸：verify 是状态检查，不是变更检查。allowed_paths 没有改动 => 没开工。
  const touched = changed(card.allowed_paths);
  if (!touched.length) {
    appendProgress(id, 'NOOP', 'allowed_paths 无任何改动');
    save(prd);
    console.log(JSON.stringify({ id, result: 'NOOP', exit: 3 }));
    process.exit(3);
  }

  // 2) 越界检查：implementer 只能写 allowed_paths。
  const allowed = card.allowed_paths.map((a) => a.replace(/\/$/, ''));
  const isAllowed = (p) => allowed.some((a) => p === a || p.startsWith(a + '/'));
  const oob = changed(['.']).filter((p) => !isAllowed(p) && !LEAD_ONLY.some((re) => re.test(p)));
  if (oob.length) {
    appendProgress(id, 'FAIL', `越界文件: ${oob.join(', ')}`);
    writeFileSync(join(dir, 'verify.log'), `越界文件（不在 allowed_paths 内）:\n${oob.join('\n')}\n`, 'utf8');
    save(prd);
    console.log(JSON.stringify({ id, result: 'OOB', files: oob, exit: 2 }));
    process.exit(2);
  }

  // 3) 跑 verify（唯一事实来源是退出码）。
  const t0 = Date.now();
  const r = spawnSync(card.verify, { cwd: ROOT, encoding: 'utf8', shell: true, maxBuffer: 256 * 1024 * 1024, timeout: 20 * 60 * 1000 });
  const out = `${r.stdout || ''}${r.stderr || ''}\n[exit code: ${r.status}]${r.error ? `\n[error: ${r.error.message}]` : ''}`;
  const logRel = relative(ROOT, join(dir, 'verify.log')).replace(/\\/g, '/');
  writeFileSync(join(dir, 'verify.log'), out, 'utf8');
  card.lastVerify = { at: new Date().toISOString(), exitCode: r.status, log: logRel, seconds: +((Date.now() - t0) / 1000).toFixed(1) };

  if (r.status === 0) {
    card.passes = true;
    appendProgress(id, 'PASS', card.title);
    save(prd);
    git('add', '--', ...changed(card.allowed_paths));
    const staged = git('diff', '--cached', '--name-only').trim();
    if (staged) git('commit', '-m', `feat(${id}): ${card.title}`);
    console.log(JSON.stringify({ id, result: 'PASS', exit: 0, log: logRel, committed: Boolean(staged) }));
    process.exit(0);
  }
  const fails = out.split('\n').filter((l) => /^\s*FAIL\b/.test(l)).slice(0, 5).map((l) => l.trim());
  appendProgress(id, 'FAIL', fails.join(' ; ') || `exit ${r.status}`);
  save(prd);
  console.log(JSON.stringify({ id, result: 'FAIL', exit: r.status, log: logRel, fails }));
  process.exit(1);
}

console.log('usage: node loop.mjs status | next | verify <cardId> [--run=runs/<dir>]');
process.exit(4);
