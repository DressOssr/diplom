// Run from any folder: node /path/to/prototype/evidence/check-matrix.cjs
// stdout is the experiment record. A failed comparison stops the run.
"use strict";
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { createHash } = require("node:crypto");
const { cpus, platform, arch } = require("node:os");
const { performance } = require("node:perf_hooks");
const { version, graph, findRoute } = require("../model.js");

// An independent copy of table 3.2, entered in the order used for encoding configurations.
// Columns: edge, length = travel time in G1, consequence score, baseline weight.
const source = [
  ["AB", 10, 3, 2], ["BE", 10, 3, 2], ["AC", 20, 4, 3], ["CD", 10, 3, 2],
  ["DE", 20, 4, 3], ["BD", 10, 7, 4], ["CE", 20, 12, 7],
];
const paths = [
  { name: "ABE", edges: [0, 1] }, { name: "ABDE", edges: [0, 5, 4] },
  { name: "ACDE", edges: [2, 3, 4] }, { name: "ACE", edges: [2, 6] },
];
const classes = [3, 8];
const states = ["route", "clarify", "unreachable"];
const graphByName = new Map(graph.map(edge => [edge.from + edge.to, edge]));
for (const [name, km, severity, weight] of source) {
  const edge = graphByName.get(name);
  assert.deepEqual([edge.km, edge.minutes, edge.severity, edge.weight], [km, km, severity, weight]);
}
function tally(row, key) { row[key] = (row[key] || 0) + 1; }
function oracle(digits, hazardClass) {
  const possible = paths.filter(path => path.edges.every(i =>
    digits[i] !== 0 && !(hazardClass === 3 && i === 1)));
  const complete = possible.filter(path => path.edges.every(i => digits[i] === 1));
  if (!complete.length) return { status: possible.length ? "clarify" : "unreachable" };
  const weight = path => path.edges.reduce((sum, i) => sum + source[i][3], 0);
  const best = Math.min(...complete.map(weight));
  return { status: "route", paths: complete.filter(p => weight(p) === best), best };
}
function observed(network, hazardClass) {
  try {
    const route = findRoute(network, hazardClass);
    return route ? { status: "route", route } : { status: "unreachable" };
  } catch (err) {
    if (err.code !== "INSUFFICIENT_DATA") throw err;
    return { status: "clarify", message: err.message };
  }
}
function verify(digits, hazardClass, got) {
  const ref = oracle(digits, hazardClass);
  assert.equal(got.status, ref.status, [digits.join(""), hazardClass].join("/"));
  if (got.status === "clarify") {
    const possible = paths.filter(p => p.edges.every(i => digits[i] !== 0 && !(hazardClass === 3 && i === 1)));
    const mentioned = source.flatMap(([name], i) => got.message.includes(name[0] + "–" + name[1]) ? [i] : []);
    assert.ok(mentioned.length && possible.some(p => {
      const missing = p.edges.filter(i => digits[i] === 2);
      return missing.length === mentioned.length && missing.every(i => mentioned.includes(i));
    }));
  }
  if (got.status !== "route") return;
  const route = got.route;
  const match = ref.paths.find(p => p.name === route.nodes.join(""));
  assert.ok(match);
  assert.deepEqual(route.weights, match.edges.map(i => source[i][3]));
  assert.equal(route.score, ref.best);
  const km = match.edges.reduce((sum, i) => sum + source[i][1], 0);
  const severity = match.edges.reduce((sum, i) => sum + source[i][2], 0);
  assert.equal(route.km, km);
  assert.equal(route.minutes, km);
  assert.ok(Math.abs(route.risk - severity / 1000) < 1e-12);
}
function groupRow() { return Object.fromEntries(states.map(s => [s, 0])); }
const cohorts = Object.fromEntries(classes.map(c => [c, {
  total: groupRow(), byUnknown: Array.from({ length: 8 }, groupRow),
  closuresOnlyByPresent: Array.from({ length: 8 }, groupRow), paths: {},
}]));
const pair = Object.fromEntries(states.map(s => [s, groupRow()]));
const matches = [];
for (let code = 0; code < 3 ** source.length; code++) {
  let remainder = code;
  const digits = source.map(() => { const digit = remainder % 3; remainder = Math.floor(remainder / 3); return digit; });
  const network = [];
  for (const [i, [name]] of source.entries()) {
    const edge = graphByName.get(name);
    if (digits[i] === 1) network.push(edge);
    if (digits[i] === 2) network.push({ ...edge, severity: null });
  }
  const unknown = digits.filter(d => d === 2).length;
  const checked = classes.map(c => {
    const got = observed(network, c);
    verify(digits, c, got);
    const cohort = cohorts[c];
    tally(cohort.total, got.status);
    tally(cohort.byUnknown[unknown], got.status);
    if (!unknown) tally(cohort.closuresOnlyByPresent[network.length], got.status);
    if (got.route) tally(cohort.paths, got.route.nodes.join(""));
    return got;
  });
  tally(pair[checked[0].status], checked[1].status);
  // Index equals base-3 code. Store the decisive path, or the status and diagnostic text.
  matches.push(checked.map(got => got.route ? got.route.nodes.join("") : got.message || got.status));
}
function *permutations(values) {
  if (!values.length) { yield []; return; }
  for (let i = 0; i < values.length; i++) {
    const rest = values.filter((_, index) => index !== i);
    for (const tail of permutations(rest)) yield [values[i], ...tail];
  }
}
const objectives = [
  { key: "base", cost: e => e.weight, expected: [["ACDE"], ["ABE"]], score: [8, 4] },
  { key: "length", cost: e => e.km, expected: [["ABDE", "ACE"], ["ABE"]], score: [40, 20] },
  { key: "threshold", cost: e => .45 * e.km / 10 + .30 * e.minutes / 10 + .25 * e.risk / .001,
    expected: [["ABDE", "ACDE"], ["ABE"]], score: [6.5, 3] },
];
const order = {};
for (const spec of objectives) {
  const counts = { 3: {}, 8: {} };
  const edges = graph.map(e => ({ ...e, weight: spec.cost(e) }));
  for (const sequence of permutations(edges)) {
    for (const [idx, c] of classes.entries()) {
      const route = findRoute(sequence, c);
      assert.ok(spec.expected[idx].includes(route.nodes.join("")));
      assert.ok(Math.abs(route.score - spec.score[idx]) < 1e-9);
      tally(counts[c], route.nodes.join(""));
    }
  }
  order[spec.key] = counts;
}
function lattice(side) {
  const edges = [];
  function name(row, col) {
    if (!row && !col) return "A";
    if (row === side - 1 && col === side - 1) return "E";
    return row + "_" + col;
  }
  for (let r = 0; r < side; r++) for (let c = 0; c < side; c++) {
    for (const [rr, cc] of [[r, c + 1], [r + 1, c]]) {
      if (rr >= side || cc >= side) continue;
      edges.push({ from: name(r, c), to: name(rr, cc), km: 20, minutes: 20, severity: 0, risk: 0, weight: 1 });
    }
  }
  return edges;
}
const scales = [8, 16, 24, 32, 40].map(side => ({
  side, nodes: side * side, network: lattice(side), sample: [],
}));
for (const item of scales) for (let k = 0; k < 2; k++) findRoute(item.network, 3);
for (let round = 0; round < 15; round++) {
  for (let offset = 0; offset < scales.length; offset++) {
    const item = scales[(round + offset) % scales.length];
    const start = performance.now();
    const route = findRoute(item.network, 3);
    const elapsed = performance.now() - start;
    assert.equal(route.score, 2 * (item.side - 1));
    assert.equal(route.nodes.length, route.score + 1);
    assert.equal(route.km, 20 * route.score);
    item.sample.push(elapsed);
  }
}
const benchmark = scales.map(({ side, nodes, network, sample }) => {
  const sorted = [...sample].sort((a, b) => a - b);
  const at = q => sorted[Math.ceil(q * sorted.length) - 1];
  return { side, nodes, edges: network.length, cost: 2 * (side - 1),
    medianMs: at(.5), p90Ms: at(.9), minMs: sorted[0], maxMs: sorted.at(-1), rawMs: sample };
});
const result = {
  date: new Date().toISOString(), node: process.version, platform: platform(), arch: arch(), cpu: cpus()[0].model,
  modelVersion: version, sha256: createHash("sha256").update(readFileSync(require.resolve("../model.js"))).digest("hex"),
  columns: source.map(r => r[0]), trits: ["absent", "complete", "unknown severity"], classes,
  nNetworks: matches.length, nChecks: matches.length * classes.length, cohorts, pair, order, benchmark, matches,
};
process.stdout.write(JSON.stringify(result, null, 2) + "\n");

