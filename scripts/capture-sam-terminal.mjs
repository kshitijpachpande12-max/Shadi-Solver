import {chromium} from 'file:///C:/Users/KSHITIJ/AppData/Local/npm-cache/_npx/e41f203b7505f1fb/node_modules/playwright/index.mjs';
import fs from 'node:fs/promises';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const log = await fs.readFile(path.join(root, 'video', 'raw', 'sam-solve-excerpt.txt'), 'utf8');
const browser = await chromium.launch({
  headless: true,
  executablePath: 'C:/Users/KSHITIJ/AppData/Local/ms-playwright/chromium_headless_shell-1260/chrome-headless-shell-win64/chrome-headless-shell.exe',
});
const page = await browser.newPage({viewport: {width: 1500, height: 560}, deviceScaleFactor: 1});
await page.setContent(`<!doctype html><html><body style="margin:0;background:#0B1410;color:#D8E8DC;font-family:Consolas,monospace;">
<div style="height:48px;background:#16261F;color:#FBF7EC;display:flex;align-items:center;padding:0 20px;font-size:22px">SAM local terminal — real Lambda invocation</div>
<pre id="log" style="font-size:23px;line-height:1.32;white-space:pre-wrap;padding:24px;margin:0"></pre>
</body></html>`);
await page.locator('#log').evaluate((el, text) => { el.textContent = text; }, log.trim());
await page.screenshot({path: path.join(root, 'video', 'raw', 'sam-terminal.png')});
await browser.close();
console.log('wrote video/raw/sam-terminal.png');
