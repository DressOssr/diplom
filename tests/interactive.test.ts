import { test } from 'node:test'
import assert from 'node:assert/strict'
import { calculate, graph, vertex } from '../src/domain/routing.ts'
import { replay, cases, scenarioFor, segmentState, withState, scoreOn } from '../src/domain/explore.ts'
import search from './fixtures/search-results.json' with { type: 'json' }

for (const hazard of [3, 8] as const) {
  test('each Dijkstra step and label agrees with the archived trace, class ' + hazard, () => {
    const { graphSnapshot } = calculate(graph, hazard)
    const steps = replay(graphSnapshot)
    const actual = steps.map(({ vertex: node, distance, labelsAfter, updates }) => ({
      vertex: node, distance, updates,
      labelsAfter: Object.fromEntries(vertex.options.map(key => [key, labelsAfter[key] ?? null])),
    }))
    assert.deepEqual(actual, search.trace[hazard].steps)
  })
}

test('replay uses the observed weights and ignores unverified approaches, even on a disconnected network', () => {
  const edges = calculate(graph, 8).graphSnapshot
  const be = edges.find(e => e.from === 'B' && e.to === 'E')!
  be.access = null
  assert.equal(replay(edges).at(-1)?.distance, 8)
  const cd = edges.find(e => e.from === 'C' && e.to === 'D')!
  cd.weight = 15.5
  assert.equal(replay(edges).at(-1)?.distance, 9)
  cd.complete = false
  assert.ok(!replay(edges).flatMap(s => s.updates).some(u => u.edge === 'CD'))
  assert.deepEqual(replay([]).map(s => s.vertex), ['A'])
})

test('demonstration scenarios have distinct outcomes for both cargo classes and leave G1 intact', () => {
  const before = JSON.stringify(graph)
  for (const hazard of [3, 8] as const) {
    const outcomes = cases.map(item => {
      const result = calculate(item.network, hazard)
      return result.route?.nodes.join('') ?? result.status
    })
    assert.deepEqual(outcomes, [hazard === 3 ? 'ACDE' : 'ABE', 'ACE', 'clarify', 'unreachable'])
  }
  assert.equal(JSON.stringify(graph), before)
  assert.equal(scenarioFor(graph.map(e => ({ ...e, closed: false })))?.id, 'base')
  assert.equal(scenarioFor(graph.map(e => ({ ...e, severity: 25 }))), undefined)
})

test('a previous path has a comparable score only if it is still verified', () => {
  const paint = calculate(graph, 3).route!
  const updated = graph.map(e => e.from === 'C' && e.to === 'D' ? { ...e, severity: 30 } : e)
  assert.equal(scoreOn(paint.nodes, calculate(updated, 3).graphSnapshot), 21.5)
  assert.equal(scoreOn(['A', 'B', 'E'], calculate(graph, 3).graphSnapshot), undefined)
  for (const { network } of cases.slice(1)) {
    assert.equal(scoreOn(paint.nodes, calculate(network, 3).graphSnapshot), undefined)
  }
})

test('only the B–E rule can be unknown and restoring it does not grant class 3 access', () => {
  const be = graph[1]
  assert.deepEqual(withState(graph[0], 'permission'), graph[0])
  const noRule = withState(be, 'permission')
  assert.equal(segmentState(noRule), 'permission')
  assert.equal(!!noRule.blockedClass, false)
  const restored = withState(noRule, 'open')
  assert.equal(restored.blockedClass, 3)
  assert.equal(restored.severity, 3)
  const closed = withState({ ...be, severity: 9 }, 'closed')
  assert.equal(withState(closed, 'open').severity, 9)
  assert.equal(withState(be, 'unknown').severity, null)
})
