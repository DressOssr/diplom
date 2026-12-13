const test = require("node:test");
const assert = require("node:assert/strict");
const { createRequest, findRoute, graph, isAllowed } = require("./model.js");

const examples = [
  { cargoId: "F-01", hazardClass: 3, nodes: ["A", "C", "D", "E"], weights: [3, 2, 3], score: 8, km: 50, minutes: 50, risk: 0.011, beAllowed: false },
  { cargoId: "O-02", hazardClass: 8, nodes: ["A", "B", "E"], weights: [2, 2], score: 4, km: 20, minutes: 20, risk: 0.006, beAllowed: true },
];

for (const expected of examples) {
  test(`directory entry ${expected.cargoId} determines the permitted route`, () => {
    const request = createRequest({ cargoId: expected.cargoId, volume: "100", packaging: "Каністри", hazardClass: 99 });
    assert.deepEqual(request?.route?.nodes, expected.nodes);
    assert.equal(request.hazardClass, expected.hazardClass);
    assert.equal(request.volume, 100);
    assert.equal(request.packaging, "Каністри");
    assert.deepEqual(request.route.weights, expected.weights);
    assert.equal(request.route.score, expected.score);
    assert.equal(request.route.km, expected.km);
    assert.equal(request.route.minutes, expected.minutes);
    assert.ok(Math.abs(request.route.risk - expected.risk) < 1e-12);
    assert.equal(request.beAllowed, expected.beAllowed);
  });
}

test("a saved request keeps the graph used to explain a detour", () => {
  const index = graph.findIndex(edge => edge.from === "B" && edge.to === "E");
  const [approach] = graph.splice(index, 1);
  let request;
  try {
    request = createRequest({ cargoId: "O-02", volume: 100, packaging: "Каністри" });
  } finally {
    graph.splice(index, 0, approach);
  }
  assert.equal(request.beAllowed, null);
  assert.deepEqual(request.route.nodes, ["A", "C", "D", "E"]);
  assert.equal(request.route.score, 8);
  assert.equal(request.graphSnapshot.length, 6);
  assert.ok(!request.graphSnapshot.some(edge => edge.from === "B" && edge.to === "E"));
});

test("removing the other approaches to E leaves no path for class 3", () => {
  const network = graph.filter(edge => edge.to !== "E" || edge.from === "B");
  assert.equal(findRoute(network, 3), null);
  assert.deepEqual(findRoute(network, 8).nodes, ["A", "B", "E"]);
});

test("a closure is applied to the network before the search", () => {
  const network = graph.filter(edge => !(edge.from === "C" && edge.to === "D"));
  const route = findRoute(network, 3);
  assert.deepEqual(route?.nodes, ["A", "B", "D", "E"]);
  assert.equal(route.score, 9);
});

test("manual values accept a decimal comma and reject incomplete requests", () => {
  const data = { cargoId: "F-01", volume: "12,5", packaging: "  Каністри  " };
  const request = createRequest(data);
  assert.equal(request?.volume, 12.5);
  assert.equal(request.packaging, "Каністри");
  for (const invalid of [{ cargoId: "unknown" }, { volume: "" }, { volume: 0 }, { volume: "-1" }, { volume: "NaN" }, { packaging: "   " }]) {
    assert.throws(() => createRequest({ ...data, ...invalid }));
  }
});

test("the length-only minimum is 40 km for paint and 20 km for cleaner", () => {
  // Перебір усіх простих шляхів дає незалежну перевірку, включно з рівними мінімумами.
  function minimumByLength(hazardClass) {
    const paths = [];
    function visit(nodes, km) {
      const last = nodes.at(-1);
      if (last === "E") {
        paths.push({ path: nodes.join("-"), km });
        return;
      }
      for (const edge of graph) {
        if (edge.from === last && edge.blockedClass !== hazardClass && !nodes.includes(edge.to)) {
          visit([...nodes, edge.to], km + edge.km);
        }
      }
    }
    visit(["A"], 0);
    const minimum = Math.min(...paths.map(p => p.km));
    return paths.filter(p => p.km === minimum).map(p => p.path).sort();
  }
  const byLength = graph.map(edge => ({ ...edge, weight: edge.km }));
  const paint = findRoute(byLength, 3);
  const cleaner = findRoute(byLength, 8);
  const shortestPaint = minimumByLength(3);
  assert.deepEqual(shortestPaint, ["A-B-D-E", "A-C-E"]);
  assert.deepEqual(minimumByLength(8), ["A-B-E"]);
  assert.equal(paint.km, 40);
  assert.ok(shortestPaint.includes(paint.nodes.join("-")));
  assert.deepEqual(cleaner.nodes, ["A", "B", "E"]);
  assert.equal(cleaner.km, 20);
});

test("changing risk priority changes the paint route and preserves the cleaner route", () => {
  for (const sample of [
    { a: 0.5, b: 0.3, g: 0.2, paint: ["A-B-D-E"], score: 6, cleaner: 2.8 },
    { a: 0.45, b: 0.30, g: 0.25, paint: ["A-B-D-E", "A-C-D-E"], score: 6.5, cleaner: 3 },
  ]) {
    const network = graph.map(edge => ({
      ...edge,
      weight: sample.a * edge.km / 10 + sample.b * edge.minutes / 10 + sample.g * edge.risk / 0.001,
    }));
    const paint = findRoute(network, 3);
    const cleaner = findRoute(network, 8);
    assert.ok(sample.paint.includes(paint.nodes.join("-")));
    assert.ok(Math.abs(paint.score - sample.score) < 1e-9);
    assert.deepEqual(cleaner.nodes, ["A", "B", "E"]);
    assert.ok(Math.abs(cleaner.score - sample.cleaner) < 1e-9);
  }
});

test("an edge with unknown consequences is excluded even if it carries an old weight", () => {
  const incomplete = graph.map(edge => edge.from === "C" && edge.to === "D" ? { ...edge, severity: null } : edge);
  const alternative = findRoute(incomplete, 3);
  assert.deepEqual(alternative.nodes, ["A", "B", "D", "E"]);
  assert.equal(alternative.score, 9);
  assert.deepEqual(findRoute(incomplete, 8).nodes, ["A", "B", "E"]);
});

const onlyViaB = graph.filter(edge => edge.to !== "E" || edge.from === "B");
function replaceApproach(network, changes) {
  return network.map(edge => edge.from === "B" && edge.to === "E" ? { ...edge, ...changes } : edge);
}

test("missing risk on the only permitted approach requests data, a forbidden approach stays unreachable", () => {
  for (const value of [null, undefined, NaN]) {
    const network = replaceApproach(onlyViaB, { severity: value, risk: value, weight: value });
    assert.throws(() => findRoute(network, 8), { code: "INSUFFICIENT_DATA", message: /B–E.*наслідк/u });
    assert.equal(findRoute(network, 3), null);
  }
});

test("a missing class rule on B–E is never interpreted as permission", () => {
  for (const value of [null, undefined, "omitted"]) {
    const network = replaceApproach(onlyViaB, { blockedClass: value });
    const approach = network.find(edge => edge.from === "B" && edge.to === "E");
    if (value === "omitted") delete approach.blockedClass;
    for (const hazardClass of [3, 8]) {
      assert.equal(isAllowed(approach, hazardClass), null);
      assert.throws(() => findRoute(network, hazardClass), { code: "INSUFFICIENT_DATA", message: /B–E.*допуск/u });
    }
  }
  const withDetour = replaceApproach(graph, { blockedClass: null });
  assert.deepEqual(findRoute(withDetour, 8).nodes, ["A", "C", "D", "E"]);
});

test("valid zero risk is accepted and incomplete edges outside any path do not imply missing data", () => {
  const measured = replaceApproach(onlyViaB, { severity: 0, risk: 0, weight: 0.5 });
  assert.equal(findRoute(measured, 8).score, 2.5);
  const cut = graph.filter(edge => edge.to !== "E").map(edge => ({ ...edge, risk: null }));
  assert.equal(findRoute(cut, 8), null);
});
