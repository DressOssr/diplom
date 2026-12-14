import { shortestPath, type SearchStep } from './dijkstra.ts'
import { graph, sameNetwork, type Route, type Snapshot, type Segment } from './routing.ts'

// Price the original path on the edited network only when every leg is still available.
export function scoreOn(nodes: Route['nodes'], edges: Snapshot) {
  let score = 0
  for (let i = 1; i < nodes.length; i++) {
    const edge = edges.find(e => e.from === nodes[i - 1] && e.to === nodes[i])
    if (!edge?.access || !edge.complete || edge.weight === null) return undefined
    score += edge.weight
  }
  return score
}

// Replay the verified network from the card. Do not mix it with the current catalog
// or the separate minimum-hop diagnostic pass when a route cannot be approved.
export function replay(edges: Snapshot) {
  const available = edges.flatMap(e => e.access === true && e.complete && e.weight !== null
    ? [{ from: e.from, to: e.to, cost: e.weight }] : [])
  const steps: SearchStep[] = []
  shortestPath(available, e => e.cost, steps)
  return steps
}

export function segmentState(edge: Segment) {
  if (edge.closed) return 'closed'
  if (edge.severity == null) return 'unknown'
  if (edge.requiresClassRule && !edge.blockedClass) return 'permission'
  return 'open'
}

export function withState(edge: Segment, status: string): Segment {
  if (status === 'permission' && !edge.requiresClassRule) return edge
  const base = graph.find(e => e.from === edge.from && e.to === edge.to)
  const next = {
    ...edge, closed: status === 'closed',
    severity: status === 'unknown' ? null : edge.severity ?? base?.severity ?? null,
  }
  if (edge.requiresClassRule) {
    next.blockedClass = status === 'permission' ? null : edge.blockedClass ?? base?.blockedClass
  }
  return next
}

function scenario(changes: Record<string, 'unknown' | 'closed'>) {
  return graph.map(e => {
    const status = changes[e.from + e.to]
    return status ? withState(e, status) : e
  })
}

export const cases = [
  { id: 'base', label: 'Базова G1', network: graph },
  { id: 'detour', label: 'Об’їзд', network: scenario({ BE: 'closed', DE: 'closed' }) },
  { id: 'missing', label: 'Брак даних', network: scenario({ AB: 'closed', AC: 'unknown' }) },
  { id: 'cut', label: 'Розрив мережі', network: scenario({ AB: 'closed', AC: 'closed' }) },
] as const

export function scenarioFor(network: readonly Segment[]) {
  return cases.find(item => sameNetwork(network, item.network))
}
