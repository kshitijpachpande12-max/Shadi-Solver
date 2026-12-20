import {spawnSync} from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const video = path.join(root, 'video', 'out', 'final.mp4');
const framesDir = path.join(root, 'video', 'out', 'frames');
const remotionDir = path.join(root, 'video', 'remotion');
const cli = path.join(remotionDir, 'node_modules', '@remotion', 'cli', 'remotion-cli.js');
fs.mkdirSync(framesDir, {recursive: true});

const compositorRoot = path.join(remotionDir, 'node_modules', '@remotion');
const compositorDir = fs.readdirSync(compositorRoot).find((name) => name.startsWith('compositor-'));
if (!compositorDir) throw new Error('Remotion compositor binary not found');
const ffprobe = path.join(compositorRoot, compositorDir, process.platform === 'win32' ? 'ffprobe.exe' : 'ffprobe');

const probe = spawnSync(ffprobe, ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=nw=1:nk=1', video], {
  encoding: 'utf8',
});
if (probe.status !== 0) {
  console.error((probe.stderr || probe.stdout || '').slice(-2000));
  process.exit(probe.status || 1);
}
const duration = Number(probe.stdout.trim());
if (!Number.isFinite(duration) || duration <= 0) {
  console.error(`Could not read duration from ${ffprobe}: ${JSON.stringify(probe.stdout)}`);
  process.exit(1);
}
console.log(`final.mp4 duration: ${duration.toFixed(3)} s`);
if (duration >= 180) {
  console.error('FAIL: duration is not under 3:00');
  process.exit(1);
}
console.log('PASS: duration is under 3:00');

const streams = spawnSync(ffprobe, ['-v', 'error', '-show_entries', 'stream=codec_type', '-of', 'default=nw=1:nk=1', video], {
  encoding: 'utf8',
});
if (streams.status !== 0) process.exit(streams.status || 1);
const streamTypes = streams.stdout.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
if (streamTypes.includes('audio')) {
  console.error('FAIL: final.mp4 contains an audio stream');
  process.exit(1);
}
console.log('PASS: no audio stream (silent)');

const times = [2, 8, 24, 56, 88, 103];
for (const t of times) {
  const frame = Math.round(t * 30);
  const out = path.join(framesDir, `frame-${String(t).padStart(3, '0')}s.png`);
  const r = spawnSync(process.execPath, [cli, 'still', 'ShaadiDemo', out, `--frame=${frame}`, '--log=error'], {
    cwd: remotionDir,
    stdio: 'inherit',
  });
  if (r.status !== 0) process.exit(r.status || 1);
  console.log(`wrote ${out}`);
}
