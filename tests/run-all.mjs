// 运行全部卡片测试：node tests/run-all.mjs [t205|T-205 ...]（可只跑指定卡片）
import { readdir } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join, relative } from 'node:path';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = dirname(HERE);
const all = (await readdir(HERE)).filter((f) => /^t\d{3}\.mjs$/.test(f)).sort();
const wanted = process.argv.slice(2).map((a) => a.replace(/^t/i, '').replace(/^T-?/i, '').toLowerCase());
const files = wanted.length ? all.filter((f) => wanted.some((w) => f.toLowerCase().includes(w))) : all;

const TIMEOUT = Number(process.env.TEST_TIMEOUT_MS || 240000);
const results = [];
for (const f of files) {
  console.log(`\n===== ${f} =====`);
  const t0 = Date.now();
  const r = spawnSync(process.execPath, [join(HERE, f)], { stdio: 'inherit', cwd: ROOT, timeout: TIMEOUT, killSignal: 'SIGKILL' });
  const timedOut = r.error && r.error.code === 'ETIMEDOUT';
  const code = timedOut ? 124 : r.status;
  if (timedOut) console.log(`\n!! ${f} 超时（>${TIMEOUT / 1000}s），已终止`);
  results.push({ f, code, ms: Date.now() - t0 });
}

console.log('\n===== SUMMARY =====');
for (const { f, code, ms } of results) console.log(`${code === 0 ? 'PASS' : 'FAIL'}  ${f}  ${(ms / 1000).toFixed(1)}s`);
const failed = results.filter((r) => r.code !== 0);
console.log(`${results.length - failed.length}/${results.length} files passed`);
process.exit(failed.length ? 1 : 0);
