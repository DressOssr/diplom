"use strict";

const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const { readFileSync } = require("node:fs");
const { version, graphVersion, graph, findRoute } = require("../model.js");

const modelSha256 = createHash("sha256")
  .update(readFileSync(require.resolve("../model.js"))).digest("hex");
assert.equal(modelSha256, "4c304ba1a797acedd813c5306edbcbb2ccf7250cb6dc12acfe7438b4c759b04a");
assert.equal(version, "1.0.3");
assert.equal(graphVersion, "G1");
const isCD = edge => edge.from === "C" && edge.to === "D";
assert.equal(graph.filter(isCD).length, 1);
const hazardClass = 3;

// Change one primary observation in a copy. Both searches receive the same new observation.
const withOldWeight = graph.map(edge => isCD(edge) ? { ...edge, severity: 30 } : { ...edge });
const withNewWeight = withOldWeight.map(edge => {
  if (!isCD(edge)) return { ...edge };
  const risk = 0.001 * edge.severity;
  const weight = 0.3 * (edge.km / 10) + 0.2 * (edge.minutes / 10) + 0.5 * (risk / 0.001);
  return { ...edge, risk, weight };
});

function observe(network) {
  const edge = network.find(isCD);
  const route = findRoute(network, hazardClass);
  return {
    inputCD: { severity: edge.severity, risk: edge.risk, weight: edge.weight },
    selectedPath: route.nodes.join("-"),
    score: route.score,
  };
}

const baseline = observe(graph);
const stale = observe(withOldWeight);
const refreshed = observe(withNewWeight);
assert.deepEqual(baseline, { inputCD: { severity: 3, risk: 0.003, weight: 2 }, selectedPath: "A-C-D-E", score: 8 });
assert.deepEqual(stale, { inputCD: { severity: 30, risk: 0.003, weight: 2 }, selectedPath: "A-C-D-E", score: 8 });
assert.deepEqual(refreshed, { inputCD: { severity: 30, risk: 0.030, weight: 15.5 }, selectedPath: "A-B-D-E", score: 9 });

// Independently sum every permitted simple path in the refreshed example from the printed edge weights.
const refreshedScores = { "A-C-D-E": 3 + 15.5 + 3, "A-B-D-E": 2 + 4 + 3, "A-C-E": 3 + 7 };
assert.equal(refreshedScores[stale.selectedPath], 21.5);
assert.equal(refreshed.score, Math.min(...Object.values(refreshedScores)));
process.stdout.write(JSON.stringify({
  modelVersion: version, modelSha256, graphVersion, hazardClass, input: "synthetic G1, edge C-D",
  baseline, stale, refreshed, refreshedScores,
}, null, 2) + "\n");

