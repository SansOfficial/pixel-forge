// 端到端测试：起本地预览 → 生成测试素材 → 并行跑各工具用例 → 有 FAIL 就退出码 1。
// 需要本机装有 Google Chrome 和 ffmpeg。测线上：BASE=https://sansofficial.github.io/pixel-forge/ pnpm e2e
import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
const dir = fileURLToPath(new URL('.', import.meta.url));
const root = fileURLToPath(new URL('..', import.meta.url));
const base = process.env.BASE || 'http://localhost:5310/';
let server;
if (!process.env.BASE) {
  execFileSync(process.execPath, ['node_modules/typescript/bin/tsc', '--noEmit'], { cwd: root, stdio: 'inherit' });
  execFileSync(process.execPath, ['node_modules/vite/bin/vite.js', 'build', '--logLevel', 'warn'], { cwd: root, stdio: 'inherit' });
  server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--port', '5310', '--strictPort'], { cwd: root, stdio: 'ignore', detached: true });
  for (let i = 0; i < 40; i++) { try { if ((await fetch(base)).ok) break; } catch { /* 等待启动 */ } await new Promise((r) => setTimeout(r, 250)); }
}
fs.rmSync(dir + 'out', { recursive: true, force: true });
execFileSync(process.execPath, ['mkfx.mjs'], { cwd: dir, stdio: 'inherit' });
execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=0x00ff00:s=320x240:d=2:r=24', '-f', 'lavfi', '-i', 'color=c=0xe43b44:s=40x40:d=2:r=24', '-filter_complex', "[0][1]overlay=x='20+t*120':y=100,format=yuv420p", '-c:v', 'libx264', '-t', '2', 'fx/green.mp4'], { cwd: dir });
const suites = [['t-process.mjs'], ['t-gen.mjs', 'character'], ['t-gen.mjs', 'effects'], ['t-gen.mjs', 'tileset'], ['t-anim.mjs', 'editor'], ['t-anim.mjs', 'sprite'], ['t-anim.mjs', 'video'], ['t-ss2.mjs'], ['t-ai.mjs'], ['t-real.mjs'], ['t-cli.mjs']];
const outs = await Promise.all(suites.map((args) => new Promise((resolve) => {
  let out = '';
  const c = spawn(process.execPath, args, { cwd: dir, env: { ...process.env, BASE: base } });
  c.stdout.on('data', (d) => (out += d)); c.stderr.on('data', (d) => (out += d));
  c.on('close', (code) => resolve({ name: args.join(' '), out, code }));
})));
let pass = 0, fail = 0;
for (const o of outs) {
  const lines = o.out.split('\n').filter((l) => /^(PASS|FAIL)/.test(l));
  pass += lines.filter((l) => l.startsWith('PASS')).length;
  const bad = lines.filter((l) => l.startsWith('FAIL'));
  fail += bad.length + (o.code !== 0 || !/passed/.test(o.out) ? 1 : 0);
  console.log(`== ${o.name}: ${lines.length - bad.length}/${lines.length}${o.code !== 0 ? ' 脚本异常退出' : ''}`);
  for (const l of bad) console.log('  ' + l);
  if (o.code !== 0) console.log(o.out.split('\n').slice(-8).join('\n'));
}
if (server) process.kill(-server.pid);
console.log(`\n合计 ${pass} 通过，${fail} 失败`);
process.exit(fail ? 1 : 0);
