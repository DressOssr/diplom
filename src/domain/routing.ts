import { z } from 'zod'
import { shortestPath } from './dijkstra.ts'

export const vertex = z.enum(['A', 'B', 'C', 'D', 'E'])
export type Vertex = z.infer<typeof vertex>
const measure = z.number().nonnegative()
export const segmentSchema = z.object({
  from: vertex, to: vertex, km: measure.nullable(), minutes: measure.nullable(),
  severity: measure.nullable(), closed: z.boolean().optional(),
  requiresClassRule: z.boolean().optional(), blockedClass: z.number().int().positive().nullable().optional(),
})
export type Segment = z.infer<typeof segmentSchema>
export const graph: readonly Segment[] = [
  { from: 'A', to: 'B', km: 10, minutes: 10, severity: 3 },
  { from: 'B', to: 'E', km: 10, minutes: 10, severity: 3, requiresClassRule: true, blockedClass: 3 },
  { from: 'A', to: 'C', km: 20, minutes: 20, severity: 4 },
  { from: 'C', to: 'D', km: 10, minutes: 10, severity: 3 },
  { from: 'D', to: 'E', km: 20, minutes: 20, severity: 4 },
  { from: 'B', to: 'D', km: 10, minutes: 10, severity: 7 },
  { from: 'C', to: 'E', km: 20, minutes: 20, severity: 12 },
]

export function sameNetwork(network: readonly Segment[], reference: readonly Segment[]) {
  return network.length === reference.length && network.every((e, i) => {
    const other = reference[i]
    return e.from === other.from && e.to === other.to && !!e.closed === !!other.closed &&
      e.km === other.km && e.minutes === other.minutes && e.severity === other.severity &&
      e.blockedClass === other.blockedClass && e.requiresClassRule === other.requiresClassRule
  })
}

export const snapshotEdge = z.object({
  from: vertex, to: vertex, access: z.boolean().nullable(),
  weight: measure.nullable(), complete: z.boolean(),
}).refine(e => !e.complete || e.weight !== null)
export type Snapshot = z.infer<typeof snapshotEdge>[]
export const routeSchema = z.object({
  nodes: z.array(vertex).min(2), weights: z.array(measure),
  score: measure, km: measure, minutes: measure, risk: measure,
}).refine(r => r.nodes[0] === 'A' && r.nodes.at(-1) === 'E' &&
  new Set(r.nodes).size === r.nodes.length && r.weights.length === r.nodes.length - 1 &&
  Math.abs(r.weights.reduce((sum, w) => sum + w, 0) - r.score) < 1e-9)
export type Route = z.infer<typeof routeSchema>
export type Decision = {
  status: 'route' | 'clarify' | 'unreachable'
  message: string
  route: Route | null
  graphSnapshot: Snapshot
}

function known(value: number | null): value is number {
  return value !== null && Number.isFinite(value) && value >= 0
}

function accessFor(edge: Segment, hazard: number) {
  if (!edge.requiresClassRule && !Object.hasOwn(edge, 'blockedClass')) return true
  const blocked = edge.blockedClass
  return blocked && Number.isInteger(blocked) && blocked > 0 ? blocked !== hazard : null
}

// Store only primary observations in an editable network. Never reuse an earlier weight.
export function evaluate(edge: Segment) {
  const { km, minutes, severity } = edge
  if (!known(km) || !known(minutes) || !known(severity)) return null
  const risk = 0.001 * severity
  const weight = 0.3 * (km / 10) + 0.2 * (minutes / 10) + 0.5 * (risk / 0.001)
  return { from: edge.from, to: edge.to, km, minutes, risk, weight }
}

export function calculate(network: readonly Segment[], hazard: 3 | 8): Decision {
  const graphSnapshot: Snapshot = []
  const verified = []
  const possible = []
  for (const edge of network) {
    if (edge.closed) continue
    const { from, to } = edge
    const access = accessFor(edge, hazard)
    const data = evaluate(edge)
    graphSnapshot.push({ from, to, access, complete: !!data, weight: data?.weight ?? null })
    if (access === false) continue
    const gaps: string[] = []
    if (access === null) gaps.push('допуск за класом')
    if (!known(edge.km)) gaps.push('довжина')
    if (!known(edge.minutes)) gaps.push('тривалість')
    if (!known(edge.severity)) gaps.push('оцінка наслідків')
    possible.push({ from, to, gaps })
    if (data && access) verified.push(data)
  }

  const { path } = shortestPath(verified, edge => edge.weight)
  if (path) {
    const sum = (field: 'km' | 'minutes' | 'risk' | 'weight') =>
      path.reduce((total, e) => total + e[field], 0)
    return {
      status: 'route', graphSnapshot, message: '',
      route: {
        nodes: ['A', ...path.map(e => e.to)], weights: path.map(e => e.weight),
        km: sum('km'), minutes: sum('minutes'), risk: sum('risk'), score: sum('weight'),
      },
    }
  }

  // This second pass identifies a minimum-hop witness only. It never approves it.
  const candidate = possible.length > verified.length ? shortestPath(possible, () => 1).path : null
  if (!candidate) {
    return { status: 'unreachable', route: null, graphSnapshot, message: 'Допустимого шляху з A до E немає.' }
  }
  const missing = candidate.filter(e => e.gaps.length)
    .map(e => e.from + '–' + e.to + ' (' + e.gaps.join(', ') + ')')
  return {
    status: 'clarify', route: null, graphSnapshot,
    message: 'Недостатньо даних для розрахунку маршруту. Уточніть параметри ' + missing.join(', ') + '.',
  }
}
