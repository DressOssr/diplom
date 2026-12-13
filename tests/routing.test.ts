import { test } from 'node:test'
import assert from 'node:assert/strict'
import { graph, calculate, evaluate, type Segment } from '../src/domain/routing.ts'
import { shortestPath } from '../src/domain/dijkstra.ts'
import matrix from './fixtures/matrix-1.0.3.json' with { type: 'json' }
import search from './fixtures/search-results.json' with { type: 'json' }

function update(key: string, change: Partial<Segment>, input = graph) {
  return input.map(e => e.from + e.to === key ? { ...e, ...change } : e)
}

for (const [hazard, nodes, weights, km, risk] of [
  [3, 'ACDE', [3, 2, 3], 50, 0.011],
  [8, 'ABE', [2, 2], 20, 0.006],
] as const) {
  test('G1 restores the route, weights, time and risk for class ' + hazard, () => {
    const { route } = calculate(graph, hazard)
    assert.ok(route)
    assert.equal(route.nodes.join(''), nodes)
    assert.deepEqual(route.weights, weights)
    assert.equal(route.score, hazard === 3 ? 8 : 4)
    assert.equal(route.km, km)
    assert.equal(route.minutes, km)
    assert.ok(Math.abs(route.risk - risk) < 1e-12)
  })
}

test('recomputes risk and cost from primary observations even if old weights are present', () => {
  const change = { severity: 30, risk: 0.003, weight: 2 }
  const decision = calculate(update('CD', change), 3)
  assert.equal(decision.route?.nodes.join(''), 'ABDE')
  assert.equal(decision.route?.score, 9)
  assert.equal(decision.graphSnapshot.find(e => e.from === 'C' && e.to === 'D')?.weight, 15.5)
  assert.equal(calculate(graph, 3).route?.score, 8)
})

test('incomplete or closed approaches never override the class prohibition', () => {
  const onlyB = graph.filter(e => e.to !== 'E' || e.from === 'B')
  const incomplete = update('BE', { severity: null }, onlyB)
  assert.equal(calculate(incomplete, 3).status, 'unreachable')
  assert.match(calculate(incomplete, 8).message, /B–E.*наслідків/)
  assert.equal(calculate(update('BE', { severity: 0 }, onlyB), 8).route?.score, 2.5)
  assert.equal(calculate(update('BE', { closed: true }, onlyB), 8).status, 'unreachable')
  assert.equal(calculate(update('CD', { closed: true }), 3).route?.nodes.join(''), 'ABDE')
  assert.equal(calculate(update('BE', { severity: NaN }), 8).route?.nodes.join(''), 'ACDE')
  assert.equal(calculate(update('BE', { minutes: -1 }), 8).route?.nodes.join(''), 'ACDE')
})

test('an unknown class rule requires confirmation only if no verified route exists', () => {
  const edges = update('BE', { blockedClass: null })
  assert.equal(calculate(edges, 8).route?.nodes.join(''), 'ACDE')
  for (const hazard of [3, 8] as const) {
    const d = calculate(edges.filter(e => e.to !== 'E' || e.from === 'B'), hazard)
    assert.equal(d.status, 'clarify')
    assert.match(d.message, /B–E.*допуск/)
    assert.equal(d.route, null)
  }
})

test('all 4,374 answers agree with the archived matrix and independent path enumeration', () => {
  assert.deepEqual(graph.map(e => e.from + e.to), matrix.columns)
  assert.equal(matrix.matches.length, 2187)
  const totals = { route: 0, clarify: 0, unreachable: 0 }
  // The paths and totals below come from the hand-calculated G1 example.
  const paths = [
    { name: 'ABE', uses: [0,1], score: 4, km: 20, risk: 0.006 },
    { name: 'ACDE', uses: [2,3,4], score: 8, km: 50, risk: 0.011 },
    { name: 'ABDE', uses: [0,5,4], score: 9, km: 40, risk: 0.014 },
    { name: 'ACE', uses: [2,6], score: 10, km: 40, risk: 0.016 },
  ]
  for (const [code, row] of matrix.matches.entries()) {
    const digits = graph.map((_, i) => Math.floor(code / 3 ** i) % 3)
    const network = graph.flatMap((e, i) => !digits[i] ? [] :
      [{ ...e, severity: digits[i] === 2 ? null : e.severity }])
    for (const [i, hazard] of ([3, 8] as const).entries()) {
      const possible = paths.filter(p => p.uses.every(j => digits[j] && !(hazard === 3 && j === 1)))
      const best = possible.find(p => p.uses.every(j => digits[j] === 1))
      const d = calculate(network, hazard)
      assert.equal(d.status, best ? 'route' : possible.length ? 'clarify' : 'unreachable')
      assert.equal(d.route?.nodes.join('') ?? (d.status === 'clarify' ? d.message : 'unreachable'),
        row[i], 'configuration ' + code + ' class ' + hazard)
      if (best) {
        assert.ok(d.route)
        assert.equal(d.route.nodes.join(''), best.name)
        assert.equal(d.route.score, best.score)
        assert.equal(d.route.km, best.km)
        assert.equal(d.route.minutes, best.km)
        assert.ok(Math.abs(d.route.risk - best.risk) < 1e-12)
      }
      totals[d.status]++
    }
  }
  assert.deepEqual(totals, { route: 914, clarify: 2258, unreachable: 1202 })
})

test('the indexed search visits only outgoing edges on all five archived grids', () => {
  for (const { side, score, heap } of search.grids) {
    const name = (i: number) => i === 0 ? 'A' : i === side * side - 1 ? 'E' : String(i)
    const edges = []
    for (let i = 0; i < side * side; i++) {
      if ((i + 1) % side) edges.push({ from: name(i), to: name(i + 1) })
      if (i + side < side * side) edges.push({ from: name(i), to: name(i + side) })
    }
    const result = shortestPath(edges, () => 1)
    assert.equal(result.path?.length, score)
    assert.equal(result.inspections, heap.edgeInspections)
  }
})

test('a late improvement to a pending vertex wins even with a zero-cost cycle', () => {
  const edges = [
    { from: 'A', to: 'E', w: 6 }, { from: 'A', to: 'B', w: 5 },
    { from: 'A', to: 'C', w: 1 }, { from: 'C', to: 'B', w: 0 },
    { from: 'B', to: 'C', w: 0 }, { from: 'B', to: 'E', w: 1 },
  ]
  const path = shortestPath(edges, e => e.w).path
  assert.deepEqual(path?.map(e => e.to), ['C', 'B', 'E'])
})

function* permutations<T>(items: readonly T[]): Generator<T[]> {
  if (!items.length) { yield []; return }
  for (const [index, item] of items.entries()) {
    for (const tail of permutations(items.filter((_, n) => n !== index))) yield [item, ...tail]
  }
}

test('replays 30,240 order and tie cases for three objectives and two classes', () => {
  const counts: Record<string, Record<number, Record<string, number>>> = {}
  let checks = 0
  for (const objective of ['base', 'length', 'threshold']) {
    const byClass = counts[objective] = { 3: {}, 8: {} }
    for (const order of permutations(graph)) {
      for (const hazard of [3, 8] as const) {
        const eligible = order.filter(e => e.blockedClass !== hazard).map(e => evaluate(e)!)
        const { path } = shortestPath(eligible, e => {
          if (objective === 'length') return e.km
          if (objective === 'threshold') return .45 * e.km / 10 + .30 * e.minutes / 10 + .25 * e.risk / .001
          return e.weight
        })
        assert.ok(path)
        const key = 'A' + path.map(e => e.to).join('')
        const results: Record<string, number> = byClass[hazard]
        results[key] = (results[key] ?? 0) + 1
        checks++
      }
    }
  }
  assert.equal(checks, 30240)
  assert.deepEqual(counts, search.tieTests.results)
})
