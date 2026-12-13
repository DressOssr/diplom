import { test } from 'node:test'
import assert from 'node:assert/strict'
import { draftSchema, makeRecord, parseRecord, approach } from '../src/domain/journal.ts'
import { graph } from '../src/domain/routing.ts'
import cards from './fixtures/cards.json' with { type: 'json' }

const data = { cargoId: 'F-01', volume: '12,5', packaging: '  Каністри ', hazardClass: 99 }

test('directory determines class, normalizes decimals and trims packaging', () => {
  const record = makeRecord(data, graph)
  assert.equal(record?.volume, 12.5)
  assert.equal(record.hazardClass, 3)
  assert.equal(record.packaging, 'Каністри')
  assert.equal(record.route?.score, 8)
  const other = makeRecord({ ...data, cargoId: 'O-02', volume: '.5' }, graph)
  assert.equal(other?.hazardClass, 8)
  assert.equal(other.route?.score, 4)
})

test('rejects unknown cargo, malformed quantities and empty packaging', () => {
  for (const volume of ['0', '', '  ', '1e3', '-1', '12,3,4', '0x10', 'Infinity', '1'.repeat(500)]) {
    assert.equal(draftSchema.safeParse({ ...data, volume }).success, false)
  }
  for (const invalid of [{ cargoId: 'X-99' }, { packaging: '  ' }]) {
    assert.equal(draftSchema.safeParse({ ...data, ...invalid }).success, false)
  }
})

test('saved records retain changed network observations and independent ids', () => {
  const network = graph.map(e => ({ ...e, closed: e.from === 'B' && e.to === 'E' }))
  const first = makeRecord(data, network)
  assert.ok(first)
  const next = makeRecord(data, graph)
  assert.ok(next)
  network[1].closed = false
  assert.notEqual(first.id, next.id)
  assert.equal(first.network?.[1].closed, true)
  assert.equal(first.graphSnapshot?.length, 6)
  assert.match(approach(first), /немає/)
  assert.deepEqual(parseRecord(first.id, JSON.stringify(first)), first)
})

test('missing evidence cannot be saved as an unreachable route', () => {
  assert.equal(makeRecord(data, graph.map(e => ({ ...e, severity: null }))), null)
  const unreachable = makeRecord(data, graph.map(e => ({ ...e, closed: e.to === 'E' })))
  assert.ok(unreachable)
  assert.equal(unreachable.route, null)
})

test('opens old cards using their saved data and reports a missing historical explanation', () => {
  for (const card of cards) {
    const saved = parseRecord(card.id, JSON.stringify({ ...card, cargoName: 'Архівна фарба' }))
    assert.ok(saved)
    assert.equal(saved.cargoName, 'Архівна фарба')
    assert.equal(saved.route?.nodes.join(''), 'ACDE')
    assert.match(approach(saved), card.graphSnapshot ? /для класу 3/ : /не записано/)
  }
})

test('skips malformed, mismatched and contradictory cards without overwriting them', () => {
  const card = cards[2]
  assert.equal(parseRecord(card.id, '{'), null)
  for (const invalid of [
    { id: 'mismatch' }, { graphSnapshot: undefined }, { createdAt: 'bad' },
    { graphSnapshot: [] }, { route: { ...card.route, score: 9 } },
    { route: { ...card.route, nodes: ['A', 'X', 'E'] } },
  ]) assert.equal(parseRecord(card.id, JSON.stringify({ ...card, ...invalid })), null)
})
