"use strict";
const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const { readFileSync } = require("node:fs");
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

async function explanationCases(browser) {
  const detour = ["A → C → D → E", "8", "3 + 2 + 3 = 8."];
  const direct = ["A → B → E", "4", "2 + 2 = 4."];
  const cases = [
    ["absent", "O-02", detour, "Ділянки B–E немає в цій версії графа."],
    ["absent", "F-01", detour, "Ділянки B–E немає в цій версії графа."],
    ["base", "F-01", detour, "Ділянку B–E виключено для класу 3."],
    ["base", "O-02", direct, "Ділянку B–E допущено для класу 8."],
    ["unknown", "O-02", detour, "Допуск B–E для класу 8 потребує уточнення. Ділянку пропущено."],
    ["incomplete", "O-02", detour, "Проїзд B–E для класу 8 дозволено. Ділянку пропущено через неповні числові дані."],
  ];
  const results = [];
  for (const [variant, cargo, [path, score, sum], reason] of cases) {
    const { context, page } = await profile(browser);
    try {
      await page.evaluate(variant => {
        const edges = RouteModel.graph;
        const i = edges.findIndex(edge => edge.from === "B" && edge.to === "E");
        if (variant === "absent") edges.splice(i, 1);
        if (variant === "unknown") delete edges[i].blockedClass;
        if (variant === "incomplete") edges[i].severity = null;
      }, variant);
      await input(page, cargo, "100", "Каністри");
      const read = () => page.evaluate(() => ({
        path: document.getElementById("route-path").textContent,
        score: document.getElementById("score").textContent,
        explanation: document.getElementById("decision").textContent,
        graph: document.getElementById("network").getAttribute("aria-label"),
      }));
      const first = await read();
      assert.equal(first.path, path);
      assert.equal(first.score, score);
      assert.equal(first.explanation, reason + " Сума ваг " + sum);
      assert.equal(first.graph.includes("B–E "), variant !== "absent");
      await page.reload();
      const reopened = await read();
      assert.deepEqual(reopened, first);
      results.push({ variant, cargo, first, reopened });
      if (variant === "absent" && cargo === "O-02") {
        // A pre-1.0.2 false value could mean a missing edge or a class prohibition.
        await page.evaluate(prefix => {
          const key = Object.keys(localStorage).find(k => k.startsWith(prefix));
          const record = JSON.parse(localStorage.getItem(key));
          record.version = "1.0.1";
          record.beAllowed = false;
          delete record.graphSnapshot;
          localStorage.setItem(key, JSON.stringify(record));
        }, prefix);
        await page.reload();
        const legacy = await read();
        assert.equal(legacy.path, path);
        assert.equal(legacy.score, score);
        assert.match(legacy.explanation, /Причину.*не записано/u);
        assert.doesNotMatch(legacy.explanation, /для класу|заборон|немає в цій версії/u);
        results[results.length - 1].legacy = legacy;
      }
    } finally { await context.close(); }
  }
  return results;
}

async function main() {
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  const checks = {};
  try {
    checks.explanations = await explanationCases(browser);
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
      const source = Object.keys(localStorage).find(k => k.startsWith(prefix) && k !== prefix + "unreadable");
      const damaged = JSON.parse(localStorage.getItem(source));
      damaged.id = "missing-snapshot";
      delete damaged.graphSnapshot;
      localStorage.setItem(prefix + damaged.id, JSON.stringify(damaged));
      localStorage.setItem("unrelated-demo-field", "neutral");
    }, prefix);
    await page.reload();
    checks.mixedHistory = await snapshot(page);
    assert.equal(checks.mixedHistory.count, 2);
    assert.match(checks.mixedHistory.storage, /Частину записів/);
    checks.ruleInventory = await page.evaluate(() => {
      const { graph, isAllowed } = RouteModel;
      const approach = graph.find(edge => edge.from === "B" && edge.to === "E");
      const withoutValue = { ...approach };
      delete withoutValue.blockedClass;
      const unlisted = { ...withoutValue };
      delete unlisted.requiresClassRule;
      return { registeredRule: isAllowed(approach, 3), unknownValue: isAllowed(withoutValue, 3),
        unlistedRule: isAllowed(unlisted, 3) };
    });
    assert.deepEqual(checks.ruleInventory, { registeredRule: false, unknownValue: null, unlistedRule: true });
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
    const { version } = require("../model.js");
    const sources = {};
    for (const file of ["model.js", "app.js", "styles.css", "evidence/check-form.cjs"]) {
      sources[file] = createHash("sha256").update(readFileSync(path.join(__dirname, "..", file))).digest("hex");
    }
    process.stdout.write(JSON.stringify({ date: new Date().toISOString(), modelVersion: version, sources, browser: browser.version(),
      playwright:require("playwright/package.json").version, urlScheme: "file", offline: true, checks }, null, 2) + "\n");
  } finally { await browser.close(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });

