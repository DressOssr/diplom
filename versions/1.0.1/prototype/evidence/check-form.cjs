"use strict";
const assert = require("node:assert/strict");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { chromium } = require("playwright");
const url = pathToFileURL(path.join(__dirname, "..", "index.html")).href;
const prefix = "diploma.route-request.v1.";

async function input(page, cargo, litres, pack) {
  await page.locator("#cargo").selectOption(cargo);
  await page.locator("#volume").fill(litres);
  await page.locator("#packaging").fill(pack);
  await page.locator("#calculate").click();
}
async function snapshot(page) {
  return page.evaluate(() => {
    const read = id => document.getElementById(id).textContent;
    const input = id => document.getElementById(id).value;
    return { cargo: input("cargo"), hazard: input("hazard"), volume: input("volume"),
      packaging: input("packaging"), state: read("form-state"), count: Number(read("count")),
      path: read("route-path"), score: read("score"), message: read("form-error"),
      storage: read("storage-error"), locked: document.getElementById("calculate").disabled };
  });
}
async function profile(browser) {
  const context = await browser.newContext({ offline: true, locale: "uk-UA", timezoneId: "Europe/Vienna",
    serviceWorkers: "block", viewport: { width: 1080, height: 940 } });
  const page = await context.newPage();
  await page.goto(url);
  return { context, page };
}
async function main() {
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  const checks = {};
  try {
    const { context, page } = await profile(browser);
    await input(page, "F-01", "0", "Каністри");
    checks.invalid = await snapshot(page);
    assert.match(checks.invalid.message, /більший за нуль/);
    assert.equal(checks.invalid.count, 0);
    await input(page, "F-01", "12,5", "  Каністри  ");
    checks.decimal = await snapshot(page);
    assert.equal(checks.decimal.packaging, "Каністри");
    assert.equal(checks.decimal.volume, "12,5");
    assert.equal(checks.decimal.score, "8");
    assert.ok(checks.decimal.locked);
    await page.locator("#volume").fill("14");
    checks.edit = await snapshot(page);
    assert.equal(checks.edit.state, "Чернетка");
    assert.equal(checks.edit.count, 1);
    assert.equal(checks.edit.locked, false);
    await page.locator("#calculate").click();
    checks.copy = await snapshot(page);
    assert.equal(checks.copy.count, 2);
    await page.reload();
    const rows = await page.locator("#history tr").allTextContents();
    assert.equal(rows.length, 2);
    assert.ok(rows.some(r => r.includes("12,5 л")) && rows.some(r => r.includes("14 л")));
    checks.savedVolumes = await page.evaluate(prefix => Object.keys(localStorage)
      .filter(k => k.startsWith(prefix)).map(k => JSON.parse(localStorage.getItem(k)).volume).sort((a,b) => a-b), prefix);
    assert.deepEqual(checks.savedVolumes, [12.5, 14]);
    await page.evaluate(prefix => {
      localStorage.setItem(prefix + "unreadable", "{");
      localStorage.setItem("unrelated-demo-field", "neutral");
    }, prefix);
    await page.reload();
    checks.mixedHistory = await snapshot(page);
    assert.equal(checks.mixedHistory.count, 2);
    assert.match(checks.mixedHistory.storage, /Частину записів/);
    await context.close();
    const fresh = await profile(browser);
    checks.separateProfile = await snapshot(fresh.page);
    assert.equal(checks.separateProfile.count, 0);
    await fresh.page.evaluate(() => {
      Storage.prototype.setItem = () => { throw new DOMException("Test quota", "QuotaExceededError"); };
    });
    await input(fresh.page, "O-02", "100", "Каністри");
    checks.writeFailure = await snapshot(fresh.page);
    assert.equal(checks.writeFailure.state, "Розраховано");
    assert.equal(checks.writeFailure.count, 0);
    assert.equal(checks.writeFailure.score, "4");
    assert.match(checks.writeFailure.message, /Зберегти заявку.*не вдалося/);
    await fresh.page.reload();
    checks.afterFailedWrite = await snapshot(fresh.page);
    assert.equal(checks.afterFailedWrite.count, 0);
    assert.equal(checks.afterFailedWrite.state, "Чернетка");
    await fresh.context.close();
    process.stdout.write(JSON.stringify({ date: new Date().toISOString(), browser: browser.version(),
      playwright:require("playwright/package.json").version, urlScheme: "file", offline: true, checks }, null, 2) + "\n");
  } finally { await browser.close(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });

