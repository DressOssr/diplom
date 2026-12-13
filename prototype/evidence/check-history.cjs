"use strict";
const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { chromium } = require("playwright");

const prototype = path.resolve(__dirname, "..");
const writer = process.argv[2] ? path.resolve(process.argv[2]) : prototype;
const prefix = "diploma.route-request.v1.";
const files = ["index.html", "styles.css", "model.js", "app.js"];

// Change only the data shipped in a temporary copy, as in an update at the same file URL.
async function deploy(from, folder, scenario) {
  for (const file of files) await fs.copyFile(path.join(from, file), path.join(folder, file));
  const model = path.join(folder, "model.js");
  if (scenario === "graph") {
    const content = await fs.readFile(model, "utf8");
    assert.ok(content.includes('const graphVersion = "G1";'));
    await fs.writeFile(model, content.replace('const graphVersion = "G1";', 'const graphVersion = "G2";') +
      '\nRouteModel.graph.find(e => e.from === "B" && e.to === "E").blockedClass = 8;\n');
  } else if (scenario === "retired") {
    await fs.appendFile(model, '\nRouteModel.catalog.splice(RouteModel.catalog.findIndex(c => c.id === "F-01"), 1);\n');
  } else if (scenario === "reclassified") {
    await fs.appendFile(model, '\nObject.assign(RouteModel.catalog.find(c => c.id === "F-01"), {name: "Оновлена позиція", hazardClass: 8});\n');
  }
}

async function readScreen(page) {
  return page.evaluate(() => {
    const el = id => document.getElementById(id);
    return {
      count: Number(el("count").textContent), cargo: el("cargo").selectedOptions[0]?.textContent,
      cargoId: el("cargo").value, hazard: el("hazard").value, volume: el("volume").value,
      packaging: el("packaging").value, graph: el("graph-version").textContent,
      path: el("route-path").textContent, score: el("score").textContent,
      explanation: el("decision").textContent, saved: el("calculate").disabled,
    };
  });
}

async function verify(browser, scenario) {
  const folder = await fs.mkdtemp(path.join(os.tmpdir(), "route-history-"));
  const context = await browser.newContext({ offline: true, locale: "uk-UA" });
  try {
    await deploy(writer, folder);
    const page = await context.newPage();
    page.setDefaultTimeout(5000);
    await page.goto(pathToFileURL(path.join(folder, "index.html")).href);
    await page.locator("#cargo").selectOption("F-01");
    await page.locator("#volume").fill("100");
    await page.locator("#packaging").fill("Каністри");
    await page.locator("#calculate").click();
    const before = await readScreen(page);
    assert.equal(before.score, "8");
    assert.equal(before.count, 1);
    const [key, original] = await page.evaluate(prefix => Object.entries(localStorage)
      .find(([key]) => key.startsWith(prefix)), prefix);
    const record = JSON.parse(original);

    await deploy(prototype, folder, scenario);
    await page.reload();
    const active = await page.evaluate(() => ({ graph: RouteModel.graphVersion,
      paint: RouteModel.catalog.find(c => c.id === "F-01") ?? null }));
    assert.equal(active.graph, scenario === "graph" ? "G2" : "G1");
    assert.equal(active.paint?.hazardClass ?? null, { graph: 3, retired: null, reclassified: 8 }[scenario]);
    assert.equal(await page.locator("#history tr").count(), 1, scenario + ": the saved card must remain visible");
    await page.locator("#new-request").click();
    await page.getByRole("button", { name: "Відкрити заявку «Фарба Ф-01»" }).click();
    const reopened = await readScreen(page);
    for (const key of ["cargo", "cargoId", "hazard", "volume", "packaging", "path", "score", "saved"]) {
      assert.equal(reopened[key], before[key], scenario + ": " + key);
    }
    if (record.graphSnapshot) {
      assert.equal(reopened.graph, "Граф G1 · ребер 7");
      assert.equal(reopened.explanation, before.explanation);
      assert.match(await page.locator("#network").getAttribute("aria-label"), /Граф G1.*A → C → D → E/u);
    } else {
      assert.match(reopened.graph, /G1/u);
      assert.match(reopened.graph, /без знімка/u);
      assert.doesNotMatch(reopened.explanation, /виключено для класу/u);
    }
    await page.locator("#volume").fill("101");
    if (scenario === "retired") {
      assert.equal(await page.locator('#cargo option[value="F-01"]').count(), 0);
      assert.equal(await page.locator("#hazard").inputValue(), "");
      await page.locator("#cargo").selectOption("O-02");
    }
    if (scenario === "reclassified") assert.equal(await page.locator("#hazard").inputValue(), "8");
    await page.locator("#calculate").click();
    const next = await readScreen(page);
    assert.equal(next.count, 2);
    assert.equal(next.score, "4");
    assert.equal(next.graph, "Граф " + active.graph + " · ребер 7");
    assert.equal(await page.evaluate(key => localStorage.getItem(key), key), original);
    return { scenario, writer: record.version, active, reopened, newRequest: next, originalBytesUnchanged: true };
  } finally {
    await context.close();
    await fs.rm(folder, { recursive: true, force: true });
  }
}

async function main() {
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  try {
    const outcomes = await Promise.allSettled(["graph", "retired", "reclassified"].map(s => verify(browser, s)));
    const failures = outcomes.filter(o => o.status === "rejected");
    if (failures.length) throw new AggregateError(failures.map(f => f.reason), "Historical card acceptance");
    const sources = {};
    for (const file of [...files, "evidence/check-history.cjs"]) {
      sources[file] = createHash("sha256").update(await fs.readFile(path.join(prototype, file))).digest("hex");
    }
    console.log(JSON.stringify({ modelVersion: require("../model.js").version, date: new Date().toISOString(),
      browser: browser.version(), playwright: require("playwright/package.json").version,
      urlScheme: "file", offline: true, sources, checks: outcomes.map(o => o.value) }, null, 2));
  } finally { await browser.close(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
