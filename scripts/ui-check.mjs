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
  await page.goto(base, { waitUntil: "domcontentloaded" });
  await page.evaluate(() => localStorage.clear());
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: "Load sample" }).first().click();
  await page.getByRole("button", { name: "Seat everyone" }).click();
  await page.waitForTimeout(1000);
}

const browser = await chromium.launch({
  headless: true,
  executablePath: "C:/Users/KSHITIJ/AppData/Local/ms-playwright/chromium_headless_shell-1259/chrome-headless-shell-win64/chrome-headless-shell.exe",
});
const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
const page = await context.newPage();

// Prevent offline Google Fonts failures from cluttering app console errors
const fontErrors = [];
await page.route("https://fonts.googleapis.com/**", (route) => route.abort());
await page.route("https://fonts.gstatic.com/**", (route) => route.abort());

const consoleErrors = [];
page.on("pageerror", (err) => consoleErrors.push(String(err)));
page.on("console", (msg) => {
  if (msg.type() === "error" || msg.type() === "pageerror") {
    const text = msg.text();
    if (text.includes("ERR_FAILED") || text.includes("ERR_NAME_NOT_RESOLVED")) {
      fontErrors.push(text);
    } else {
      consoleErrors.push(text);
    }
  }
});

for (const vp of [{ width: 1280, height: 800, name: "1280x800" }, { width: 360, height: 800, name: "360x800" }]) {
  await page.setViewportSize({ width: vp.width, height: vp.height });
  await seedAndSeat(page);

  if (vp.width >= 1000) {
    // Select Table 1 on desktop to verify non-overlapping side panel + family initials + peacock ring
    await page.locator(".table-node").first().click();
    await page.waitForTimeout(350);
  }
  await page.screenshot({ path: path.join(outDir, `check-${vp.name}.png`), fullPage: false });

  const metrics = await page.evaluate(() => {
    const hall = document.querySelector(".hall-scroll");
    const hallBox = hall?.getBoundingClientRect();
    const tables = [...document.querySelectorAll(".table-node")];
    const tableBoxes = tables.map((el) => {
      const b = el.getBoundingClientRect();
      return { x: b.x, y: b.y, w: b.width, h: b.height, right: b.right, bottom: b.bottom, left: b.left, top: b.top, label: el.getAttribute("aria-label") || "" };
    });
    const hallRect = hallBox ? { x: hallBox.x, y: hallBox.y, w: hallBox.width, h: hallBox.height, right: hallBox.right, bottom: hallBox.bottom, left: hallBox.left, top: hallBox.top } : null;

    // Check interactive chrome buttons (exclude skip-link and items inside scrollable lists)
    const overflowing = [...document.querySelectorAll("button, a, .zoom-btn, .toggle-btn")].filter((el) => {
      if (el.classList.contains("skip-link")) return false;
      if (el.closest(".rail .sheet-body") || el.closest(".table-panel .guest-list") || el.closest(".moves")) return false;
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) return false;
      const style = getComputedStyle(el);
      if (style.display === "none" || style.visibility === "hidden") return false;
      return r.left < -1 || r.top < -1 || r.right > window.innerWidth + 1 || r.bottom > window.innerHeight + 1;
    }).map((el) => {
      const r = el.getBoundingClientRect();
      return { text: (el.textContent || "").trim().slice(0, 40), left: Math.round(r.left), right: Math.round(r.right), top: Math.round(r.top), bottom: Math.round(r.bottom), vw: window.innerWidth, vh: window.innerHeight };
    });

    const clippedText = [...document.querySelectorAll("body *")].filter((el) => {
      if (el.children.length > 0) return false;
      if (el.closest("svg")) return false;
      const t = (el.textContent || "").trim();
      if (!t) return false;
      const s = getComputedStyle(el);
      if (s.display === "none" || s.visibility === "hidden") return false;
      const over = s.overflowX === "hidden" || s.overflow === "hidden" || s.textOverflow === "ellipsis";
      return over && el.scrollWidth > el.clientWidth + 1;
    }).map((el) => ({ text: (el.textContent || "").trim().slice(0, 40), sw: el.scrollWidth, cw: el.clientWidth }));

    return {
      docScrollWidth: document.documentElement.scrollWidth,
      docClientWidth: document.documentElement.clientWidth,
      tableCount: tables.length,
      hallRect,
      tableBoxes,
      overflowing,
      clippedText,
    };
  });

  log(`[${vp.name}] no sideways scroll`, metrics.docScrollWidth <= metrics.docClientWidth + 1, `scrollWidth=${metrics.docScrollWidth} clientWidth=${metrics.docClientWidth}`);
  const badTables = metrics.hallRect
    ? metrics.tableBoxes.filter((b) => !(b.left >= metrics.hallRect.left - 2 && b.top >= metrics.hallRect.top - 2 && b.right <= metrics.hallRect.right + 2 && b.bottom <= metrics.hallRect.bottom + 2))
    : metrics.tableBoxes;
  log(`[${vp.name}] every table inside hall box`, !!metrics.hallRect && badTables.length === 0, badTables.length ? `bad=${badTables.map((b) => b.label).join("|")}` : `all ${metrics.tableCount} inside`);
  log(`[${vp.name}] 12 tables in DOM`, metrics.tableCount === 12, `count=${metrics.tableCount}`);
  log(`[${vp.name}] every button inside viewport`, metrics.overflowing.length === 0, metrics.overflowing.slice(0, 5).map((o) => `${o.text}(${o.left},${o.right})`).join("|"));
  log(`[${vp.name}] no clipped text`, metrics.clippedText.length === 0, metrics.clippedText.slice(0, 5).map((o) => o.text).join("|"));

  // Trigger a re-seat via Late RSVP and capture post re-seat screenshot
  if (vp.width >= 1000) {
    await page.getByRole("button", { name: "Close" }).click();
    await page.waitForTimeout(220);
  }
  await page.getByRole("button", { name: "Late RSVP" }).click();
  await page.waitForTimeout(1000);
  await page.screenshot({ path: path.join(outDir, `reseat-${vp.name}.png`), fullPage: false });
}

log(`[all] zero console errors`, consoleErrors.length === 0, consoleErrors.slice(0, 3).join(" || "));
if (fontErrors.length) {
  console.log(`INFO  offline Google Fonts blocked during check (${fontErrors.length} requests)`);
}

await browser.close();
const failed = results.filter((r) => !r.pass);
console.log(`\n${failed.length === 0 ? "ALL PASS" : `${failed.length} FAIL`}`);
process.exit(failed.length === 0 ? 0 : 1);
