// Reproduce with Node.js 24: node prototype/evidence/compare-search.cjs > recalculated.json
// Only the checked-in, hash-pinned model is loaded. It is never written to.
"use strict";
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { createHash } = require("node:crypto");
const { resolve, join } = require("node:path");
const { runInNewContext } = require("node:vm");

const modelPath = process.argv[2] ? resolve(process.argv[2]) : join(__dirname, "..", "model.js");
const source = readFileSync(modelPath, "utf8");
const modelHash = createHash("sha256").update(source).digest("hex");
assert.equal(modelHash, "4c304ba1a797acedd813c5306edbcbb2ccf7250cb6dc12acfe7438b4c759b04a",
  "Expected the original model.js from prototype version 1.0.3");
const model = require(modelPath);
const classes = [3, 8];
const columns = ["AB", "BE", "AC", "CD", "DE", "BD", "CE"];
assert.deepEqual(model.graph.map(e => e.from + e.to), columns);

function counters() {
  return { searches: 0, setupEdgeReads: 0, edgeInspections: 0, verticesExpanded: 0 };
}

// In a fresh in-memory copy, attach counters to the existing scan loop. In a second
// copy, only replace the private search function; production filtering, missing-data
// diagnostics, route reconstruction from edge attributes and return types stay shared.
function replaceOnce(text, from, to) {
  assert.ok(text.includes(from) && text.indexOf(from) === text.lastIndexOf(from));
  return text.replace(from, to);
}
const scanCounters = counters();
const heapCounters = counters();
let activeTrace = null;
const verticesG1 = ["A", "B", "C", "D", "E"];
function traceSelection(vertex, distance, costs) {
  if (!activeTrace || vertex === undefined) return;
  const labels = Object.fromEntries(verticesG1.map(v => [v, costs.get(v) ?? null]));
  activeTrace.push({ vertex, distance, labelsAfter: labels, updates: [] });
}
function traceUpdate(edge, oldValue, newValue) {
  if (!activeTrace) return;
  const row = activeTrace.at(-1);
  row.updates.push({ edge: edge.from + edge.to, old: oldValue ?? null, value: newValue });
  row.labelsAfter[edge.to] = newValue;
}
let scanSource = replaceOnce(source,
  "const remaining = new Set(edges.flatMap(edge => [edge.from, edge.to]));",
  "stats.searches++; const remaining = new Set(edges.flatMap(edge => { stats.setupEdgeReads++; return [edge.from, edge.to]; }));");
scanSource = replaceOnce(scanSource, 'if (current === undefined || current === "E") break;',
  'traceSelection(current, lowest, costs); if (current === undefined || current === "E") break; stats.verticesExpanded++;');
scanSource = replaceOnce(scanSource, "if (edge.from !== current || !remaining.has(edge.to)) continue;",
  "stats.edgeInspections++; if (edge.from !== current || !remaining.has(edge.to)) continue;");
scanSource = replaceOnce(scanSource, "costs.set(edge.to, nextCost);",
  "traceUpdate(edge, costs.get(edge.to), nextCost); costs.set(edge.to, nextCost);");
function loadPrivateCopy(text, variables) {
  const localModule = { exports: {} };
  runInNewContext(text, { module: localModule, ...variables }, { filename: "model-1.0.3-in-memory.js" });
  return localModule.exports;
}
const instrumented = loadPrivateCopy(scanSource, { stats: scanCounters, traceSelection, traceUpdate });

// One entry per pending vertex. A secondary key reproduces the scan implementation's
// Set iteration order on equal costs. Changing the key on a strict improvement
// requires only sifting the affected entry up (an indexed decrease-key heap).
class MinHeap {
  constructor(rank) {
    this.rank = rank;
    this.entries = [];
    this.index = new Map();
  }
  before(a, b) {
    return a.cost < b.cost || (a.cost === b.cost && this.rank.get(a.node) < this.rank.get(b.node));
  }
  swap(i, j) {
    const a = this.entries;
    [a[i], a[j]] = [a[j], a[i]];
    this.index.set(a[i].node, i);
    this.index.set(a[j].node, j);
  }
  put(node, cost) {
    let i = this.index.get(node);
    if (i === undefined) {
      i = this.entries.length;
      this.entries.push({ node, cost });
      this.index.set(node, i);
    } else {
      this.entries[i].cost = cost;
    }
    while (i > 0) {
      const parent = Math.floor((i - 1) / 2);
      if (!this.before(this.entries[i], this.entries[parent])) break;
      this.swap(i, parent);
      i = parent;
    }
  }
  take() {
    const a = this.entries;
    const min = a[0];
    const last = a.pop();
    this.index.delete(min.node);
    if (!a.length) return min;
    a[0] = last;
    this.index.set(last.node, 0);
    let i = 0;
    while (2 * i + 1 < a.length) {
      let child = 2 * i + 1;
      if (child + 1 < a.length && this.before(a[child + 1], a[child])) child++;
      if (!this.before(a[child], a[i])) break;
      this.swap(i, child);
      i = child;
    }
    return min;
  }
}
function heapPath(edges, edgeCost) {
  heapCounters.searches++;
  const outgoing = new Map();
  const rank = new Map();
  for (const edge of edges) {
    heapCounters.setupEdgeReads++;
    for (const node of [edge.from, edge.to]) if (!rank.has(node)) rank.set(node, rank.size);
    if (!outgoing.has(edge.from)) outgoing.set(edge.from, []);
    outgoing.get(edge.from).push(edge);
  }
  if (!rank.has("A") || !rank.has("E")) return null;
  const pending = new MinHeap(rank);
  const costs = new Map([["A", 0]]);
  const previous = new Map();
  pending.put("A", 0);
  while (pending.entries.length) {
    const { node, cost } = pending.take();
    if (node === "E") break;
    heapCounters.verticesExpanded++;
    for (const edge of outgoing.get(node) ?? []) {
      heapCounters.edgeInspections++;
      const next = cost + edgeCost(edge);
      if (next >= (costs.get(edge.to) ?? Infinity)) continue;
      costs.set(edge.to, next);
      previous.set(edge.to, edge);
      pending.put(edge.to, next);
    }
  }
  if (!previous.has("E")) return null;
  const path = [];
  for (let node = "E"; node !== "A";) {
    const edge = previous.get(node);
    path.push(edge);
    node = edge.from;
  }
  return path.reverse();
}
const heapSource = replaceOnce(source, "function shortestPath(edges, edgeCost) {",
  "const shortestPath = heapPath;\n  function originalShortestPath(edges, edgeCost) {");
const indexed = loadPrivateCopy(heapSource, { heapPath });

// Independent oracle: these are all simple A-to-E paths in G1. The seven edge
// configurations below vary only by presence and whether severity is known.
const paths = ["ABE", "ABDE", "ACDE", "ACE"].map(name => ({
  name, edges: [...name.slice(0, -1)].map((s, i) => s + name[i + 1]),
}));
function oracle(network, hazardClass) {
  const edges = new Map(network.map(e => [e.from + e.to, e]));
  const possible = paths.filter(p => p.edges.every(s => edges.has(s) && !(s === "BE" && hazardClass === 3)));
  const complete = possible.filter(p => p.edges.every(s => edges.get(s).severity !== null));
  if (!complete.length) return { status: possible.length ? "clarify" : "unreachable" };
  const costs = complete.map(p => p.edges.reduce((a, s) => a + edges.get(s).weight, 0));
  const minimum = Math.min(...costs);
  return { status: "route", minimum, optimal: complete.filter((p, i) => Math.abs(costs[i] - minimum) < 1e-10).map(p => p.name) };
}
function run(engine, network, c) {
  try {
    const route = engine.findRoute(network, c);
    return route ? { status: "route", route } : { status: "unreachable" };
  } catch (e) {
    if (e.code !== "INSUFFICIENT_DATA") throw e;
    return { status: "clarify", message: e.message };
  }
}
function checked(network, c) {
  const ref = oracle(network, c);
  const original = run(model, network, c);
  const scan = run(instrumented, network, c);
  const heap = run(indexed, network, c);
  assert.equal(JSON.stringify(scan), JSON.stringify(original));
  for (const got of [scan, heap]) {
    assert.equal(got.status, ref.status);
    if (got.route) {
      assert.ok(ref.optimal.includes(got.route.nodes.join("")));
      assert.ok(Math.abs(got.route.score - ref.minimum) < 1e-10);
    }
  }
  // Stronger observation of the chosen tie policy: even texts listing missing
  // edges and all returned route fields agree for this data set and ordering.
  assert.equal(JSON.stringify(heap), JSON.stringify(original));
  return { heap, ref };
}
function tally(obj, k) { obj[k] = (obj[k] ?? 0) + 1; }
const matrix = { networks: 3 ** columns.length, checks: 0, countsByClass: { 3: {}, 8: {} } };
for (let code = 0; code < matrix.networks; code++) {
  let k = code;
  const edges = [];
  for (const e of model.graph) {
    const digit = k % 3;
    k = Math.floor(k / 3);
    if (digit === 1) edges.push(e);
    if (digit === 2) edges.push({ ...e, severity: null });
  }
  for (const c of classes) {
    tally(matrix.countsByClass[c], checked(edges, c).heap.status);
    matrix.checks++;
  }
}
function* permutations(edges) {
  if (edges.length === 0) { yield []; return; }
  for (const [i, edge] of edges.entries()) {
    for (const tail of permutations(edges.filter((_, n) => n !== i))) yield [edge, ...tail];
  }
}
const objectives = {
  base: e => e.weight,
  length: e => e.km,
  threshold: e => .45 * e.km / 10 + .30 * e.minutes / 10 + .25 * e.risk / .001,
};
const tieTests = { permutationsPerObjective: 5040, checks: 0, results: {} };
for (const [name, cost] of Object.entries(objectives)) {
  const result = { 3: {}, 8: {} };
  let count = 0;
  for (const order of permutations(model.graph.map(e => ({ ...e, weight: cost(e) })))) {
    for (const c of classes) {
      const { heap } = checked(order, c);
      tally(result[c], heap.route.nodes.join(""));
      tieTests.checks++;
    }
    count++;
  }
  assert.equal(count, tieTests.permutationsPerObjective);
  tieTests.results[name] = result;
}

const trace = {};
for (const c of classes) {
  activeTrace = [];
  const outcome = run(instrumented, model.graph, c);
  trace[c] = { route: Array.from(outcome.route.nodes), score: outcome.route.score, steps: activeTrace };
  activeTrace = null;
}
const originalEdges = new Map(model.graph.map(e => [e.from + e.to, e]));
const sensitivity = paths.filter(p => !p.edges.includes("BE")).map(p => {
  const length = p.edges.reduce((s, key) => s + originalEdges.get(key).km / 10, 0);
  const time = p.edges.reduce((s, key) => s + originalEdges.get(key).minutes / 10, 0);
  const risk = p.edges.reduce((s, key) => s + originalEdges.get(key).risk / .001, 0);
  assert.equal(time, length);
  return { name: p.name, normalizedLength: length, normalizedTime: time, normalizedRisk: risk,
    intercept: length, slope: risk - length };
});
for (const gamma of [0, .2, .25, .251, .5, 1]) {
  const network = model.graph.map(e => ({ ...e, weight:
    (1 - gamma) * (.6 * e.km / 10 + .4 * e.minutes / 10) + gamma * e.risk / .001 }));
  const { heap } = checked(network, 3);
  assert.ok(Math.abs(heap.route.score - Math.min(...sensitivity.map(p => p.intercept + p.slope * gamma))) < 1e-10);
}

function grid(side) {
  const edges = [];
  function id(r, c) {
    if (r === 0 && c === 0) return "A";
    if (r === side - 1 && c === side - 1) return "E";
    return r + "_" + c;
  }
  for (let r = 0; r < side; r++) for (let c = 0; c < side; c++) {
    for (const [toR, toC] of [[r, c + 1], [r + 1, c]]) {
      if (toR < side && toC < side) edges.push({ from: id(r, c), to: id(toR, toC),
        km: 20, minutes: 20, severity: 0, risk: 0, weight: 1 });
    }
  }
  return edges;
}
const grids = [8, 16, 24, 32, 40].map(side => {
  const network = grid(side);
  const nodes = side * side, edges = network.length;
  assert.equal(edges, 2 * side * (side - 1));
  Object.assign(scanCounters, counters());
  Object.assign(heapCounters, counters());
  const original = model.findRoute(network, 3);
  const scan = instrumented.findRoute(network, 3);
  const heap = indexed.findRoute(network, 3);
  assert.equal(original.score, 2 * (side - 1));
  assert.equal(original.nodes.length, original.score + 1);
  assert.equal(original.km, original.score * 20);
  assert.equal(JSON.stringify(scan), JSON.stringify(original));
  assert.equal(JSON.stringify(heap), JSON.stringify(original));
  for (const measured of [scanCounters, heapCounters]) {
    assert.equal(measured.searches, 1);
    assert.equal(measured.setupEdgeReads, edges);
    assert.equal(measured.verticesExpanded, nodes - 1);
  }
  assert.equal(scanCounters.edgeInspections, (nodes - 1) * edges);
  assert.equal(heapCounters.edgeInspections, edges);
  return { side, nodes, edges, score: original.score, scan: { ...scanCounters }, heap: { ...heapCounters } };
});
const result = {
  experimentVersion: 1, node: process.version, modelVersion: model.version, modelSha256: modelHash,
  description: "Deterministic operation counts, no elapsed-time measurements. Inputs use abstract graph G1 and synthetic right/down grids.",
  edgeInspection: "One edge record examined in the inner neighbour/relaxation loop of a chosen vertex, including records rejected by the scan. Separate one-time search setup reads are excluded, as are request filtering, vertex selection, heap maintenance and route reconstruction.",
  tiePolicy: "Strict improvement only; compare vertices of equal cost by first appearance in the filtered edge list. Oracle accepts any path of minimal cost. Original and indexed outputs, including diagnostic text, also matched for every enumerated case.",
  trits: ["absent", "complete", "unknown severity"], columns, matrix, tieTests, trace, sensitivity, grids,
};
process.stdout.write(JSON.stringify(result, null, 2) + "\n");
