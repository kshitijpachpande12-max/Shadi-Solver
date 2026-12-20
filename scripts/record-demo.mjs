import { chromium } from "file:///C:/Users/KSHITIJ/AppData/Local/npm-cache/_npx/e41f203b7505f1fb/node_modules/playwright/index.mjs";
import fs from 'node:fs/promises';
import path from 'node:path';

const base = 'http://127.0.0.1:5173';
const outDir = path.resolve('video/raw');
await fs.mkdir(outDir, { recursive: true });
const exe = "C:/Users/KSHITIJ/AppData/Local/ms-playwright/chromium-1260/chrome-win64/chrome.exe";

const browser = await chromium.launch({ headless: false, executablePath: exe });
const context = await browser.newContext({ viewport: { width: 1920, height: 1080 }, recordVideo: { dir: outDir, size: { width: 1920, height: 1080 } } });
const page = await context.newPage();
const t0 = Date.now();
const timeline = [];
const mark = (name, start, end, extra = {}) => timeline.push({ name, startMs: start - t0, endMs: end - t0, durMs: end - start, ...extra });

let s = Date.now();
await page.goto(base, { waitUntil: 'networkidle' });
await page.evaluate(() => localStorage.clear());
await page.reload({ waitUntil: 'networkidle' });
await page.getByRole('button', { name: 'Load demo event' }).click();
await page.waitForTimeout(1200);
mark('load_demo', s, Date.now());

s = Date.now();
await page.screenshot({ path: 'video/raw/01-loaded.png' });
await page.waitForTimeout(2500);
mark('pause_after_load', s, Date.now());

const seatStart = Date.now();
await page.getByRole('button', { name: 'Seat everyone' }).click();
await page.waitForFunction(() => {
  const t = document.body.innerText;
  return t.includes('Solved by Lambda (SAM local)') || t.includes('offline fallback');
}, { timeout: 180000 });
const seatEnd = Date.now();
const status = (await page.locator('.solver-status').textContent())?.trim();
const bar = (await page.locator('.status-bar').innerText()).replace(/\s+/g, ' ').trim();
mark('seat_everyone', seatStart, seatEnd, { status, bar });
await page.screenshot({ path: 'video/raw/02-seated.png' });
s = Date.now();
await page.waitForTimeout(2500);
mark('pause_after_seat', s, Date.now());

s = Date.now();
const table = page.locator('.table-node').nth(0);
await table.click();
await page.waitForTimeout(1200);
await page.screenshot({ path: 'video/raw/03-table.png' });
await page.waitForTimeout(2500);
mark('click_table', s, Date.now());

s = Date.now();
await page.getByRole('button', { name: 'Late RSVP' }).click();
await page.waitForTimeout(500);
await page.locator('#late-size').fill('4');
const acc = page.getByRole('checkbox', { name: /accessible/i });
if (!(await acc.isChecked())) await acc.check();
await page.screenshot({ path: 'video/raw/04-late-form.png' });
mark('late_form', s, Date.now());
const lateStart = Date.now();
await page.getByRole('button', { name: 'Seat late family' }).click();
await page.waitForFunction(() => {
  const t = document.body.innerText;
  return (t.includes('Solved by Lambda (SAM local)') || t.includes('offline fallback')) && (t.includes('Late family') || t.includes('moved'));
}, null, { timeout: 180000 });
const lateEnd = Date.now();
const status2 = (await page.locator('.solver-status').textContent())?.trim();
const bar2 = (await page.locator('.status-bar').innerText()).replace(/\s+/g, ' ').trim();
let movesSummary = '';
try { movesSummary = (await page.locator('details.moves-log summary').textContent())?.trim() || ''; } catch {}
let notice = '';
try { notice = (await page.locator('.notice').textContent())?.trim() || ''; } catch {}
mark('late_rsvp', lateStart, lateEnd, { status: status2, bar: bar2, movesSummary, notice });
await page.screenshot({ path: 'video/raw/05-late-result.png' });
await page.waitForTimeout(3000);
mark('pause_after_late', lateEnd, Date.now());

const video = page.video();
await fs.writeFile(path.join(outDir, 'timeline.json'), JSON.stringify({ t0, timeline, status, status2, bar, bar2, movesSummary, notice }, null, 2));
await context.close();
const videoPath = video ? await video.path() : null;
await browser.close();
console.log('DONE');
console.log('STATUS1=', status);
console.log('STATUS2=', status2);
console.log('BAR1=', bar);
console.log('BAR2=', bar2);
console.log('MOVES=', movesSummary);
console.log('NOTICE=', notice);
console.log('VIDEO=', videoPath);
