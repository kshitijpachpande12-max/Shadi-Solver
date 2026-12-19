import { chromium } from "file:///C:/Users/KSHITIJ/AppData/Local/npm-cache/_npx/e41f203b7505f1fb/node_modules/playwright/index.mjs";
import fs from "node:fs/promises";
import path from "node:path";

const base = process.env.BASE_URL || "http://127.0.0.1:5173";
const outDir = path.resolve(".tmp-screenshots");
await fs.mkdir(outDir, { recursive: true });

const results = [];
function log(name, pass, detail = "") {
  results.push({ name, pass, detail });
  console.log(`${pass ? "PASS" : "FAIL"}  ${name}${detail ? " — " + detail : ""}`);
}

async function seedAndSeat(page) {
  await page.goto(base, { waitUntil: "networkidle" });
  await page.evaluate(() => localStorage.clear());
  await page.reload({ waitUntil: "networkidle" });
  await page.getByRole("button", { name: "Load sample" }).click();
  await page.getByRole("button", { name: "Seat everyone" }).click();
  await page.waitForTimeout(1200); // allow motion/layout settle
}

const browser = await chromium.launch({
  headless: true,
  executablePath: "C:/Users/KSHITIJ/AppData/Local/ms-playwright/chromium_headless_shell-1259/chrome-headless-shell-win64/chrome-headless-shell.exe",
});
const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
const page = await context.newPage();
const consoleErrors = [];
page.on("pageerror", (err) => consoleErrors.push(String(err)));
page.on("console", (msg) => { if (msg.type() === "error" || msg.type() === "pageerror") consoleErrors.push(msg.text()); });

for (const vp of [{ width: 1280, height: 800, name: "1280x800" }, { width: 360, height: 800, name: "360x800" }]) {
  await page.setViewportSize({ width: vp.width, height: vp.height });
  await seedAndSeat(page);
  await page.screenshot({ path: path.join(outDir, `check-${vp.name}.png`), fullPage: false });

  const metrics = await page.evaluate(() => {
    const hall = document.querySelector('.hall-scroll');
    const hallBox = hall?.getBoundingClientRect();
    const tables = [...document.querySelectorAll('.table-node')];
    const tableBoxes = tables.map((el) => {
      const b = el.getBoundingClientRect();
      return { x: b.x, y: b.y, w: b.width, h: b.height, right: b.right, bottom: b.bottom, left: b.left, top: b.top, label: el.getAttribute('aria-label') || '' };
    });
    const hallRect = hallBox ? { x: hallBox.x, y: hallBox.y, w: hallBox.width, h: hallBox.height, right: hallBox.right, bottom: hallBox.bottom, left: hallBox.left, top: hallBox.top } : null;
    const overflowing = [...document.querySelectorAll('button, input, [role="button"], a')].filter((el) => {
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) return false;
      const style = getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden') return false;
      return r.left < -1 || r.top < -1 || r.right > window.innerWidth + 1 || r.bottom > window.innerHeight + 1;
    }).map((el) => ({ text: (el.textContent || '').trim().slice(0, 40), left: el.getBoundingClientRect().left, right: el.getBoundingClientRect().right, top: el.getBoundingClientRect().top, bottom: el.getBoundingClientRect().bottom, vw: window.innerWidth, vh: window.innerHeight }));
    const clippedText = [...document.querySelectorAll('body *')].filter((el) => {
      if (el.children.length > 0) return false;
      const t = (el.textContent || '').trim();
      if (!t) return false;
      const s = getComputedStyle(el);
      if (s.display === 'none' || s.visibility === 'hidden') return false;
      const over = s.overflowX === 'hidden' || s.overflow === 'hidden' || s.textOverflow === 'ellipsis';
      return over && el.scrollWidth > el.clientWidth + 1;
    }).map((el) => ({ text: (el.textContent || '').trim().slice(0, 40), sw: el.scrollWidth, cw: el.clientWidth }));
    return {
      viewport: { w: window.innerWidth, h: window.innerHeight, dpr: window.devicePixelRatio },
      docScrollWidth: document.documentElement.scrollWidth,
      docClientWidth: document.documentElement.clientWidth,
      tableCount: tables.length,
      hallRect,
      tableBoxes,
      overflowing,
      clippedText,
    };
  });

  log(`[${vp.name}] page has no sideways scroll`, metrics.docScrollWidth <= metrics.docClientWidth + 1, `scrollWidth=${metrics.docScrollWidth} clientWidth=${metrics.docClientWidth}`);
  const allInside = metrics.hallRect && metrics.tableBoxes.every((b) => b.left >= metrics.hallRect.left - 2 && b.top >= metrics.hallRect.top - 2 && b.right <= metrics.hallRect.right + 2 && b.bottom <= metrics.hallRect.bottom + 2);
  log(`[${vp.name}] every table inside hall container`, !!allInside, metrics.hallRect ? `hall=${JSON.stringify(metrics.hallRect)} bad=${metrics.tableBoxes.filter(b=>!(b.left>=metrics.hallRect.left-2&&b.top>=metrics.hallRect.top-2&&b.right<=metrics.hallRect.right+2&&b.bottom<=metrics.hallRect.bottom+2)).map(b=>b.label).join('|')}` : 'no hall');
  log(`[${vp.name}] all 12 tables present`, metrics.tableCount === 12, `count=${metrics.tableCount}`);
  log(`[${vp.name}] no button/control outside viewport`, metrics.overflowing.length === 0, metrics.overflowing.slice(0,5).map(o=>o.text).join('|'));
  log(`[${vp.name}] no clipped text nodes`, metrics.clippedText.length === 0, metrics.clippedText.slice(0,5).map(o=>o.text).join('|'));
}
log(`[all] zero console errors`, consoleErrors.length === 0, consoleErrors.slice(0,3).join(' || '));

await browser.close();
const failed = results.filter(r => !r.pass);
console.log(`\n${failed.length === 0 ? 'ALL PASS' : `${failed.length} FAIL`}`);
process.exit(failed.length === 0 ? 0 : 1);
