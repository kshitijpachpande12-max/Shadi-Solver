import {spawnSync} from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const remotionDir = path.join(root, 'video', 'remotion');
const cli = path.join(remotionDir, 'node_modules', '@remotion', 'cli', 'remotion-cli.js');
const out = path.join(root, 'video', 'out', 'final.mp4');
fs.mkdirSync(path.dirname(out), {recursive: true});

function run(cmd, args, cwd) {
  const r = spawnSync(cmd, args, {cwd, stdio: 'inherit', shell: false});
  if (r.status !== 0) process.exit(r.status || 1);
}

run(process.execPath, [cli, 'render', 'ShaadiDemo', out, '--fps=30', '--concurrency=4', '--log=error'], remotionDir);
console.log(`Rendered ${out}`);
run(process.execPath, [path.join(root, 'scripts', 'check-video.mjs')], root);
