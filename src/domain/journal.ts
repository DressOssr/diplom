import { z } from 'zod'
import { calculate, graph, routeSchema, segmentSchema, snapshotEdge, type Segment } from './routing.ts'

export const version = '2.0.0'
export const prefix = 'diploma.route-request.v1.'
export const catalog = [
  { id: 'F-01', name: 'Фарба Ф-01', hazardClass: 3 },
  { id: 'O-02', name: 'Очищувач О-02', hazardClass: 8 },
] as const
export type Draft = { cargoId: string; volume: string; packaging: string }

const invalidVolume = 'Введіть об’єм у літрах, більший за нуль.'
export const draftSchema = z.object({
  cargoId: z.string().refine(id => catalog.some(c => c.id === id), 'Оберіть вантаж.'),
  volume: z.string().trim().regex(/^(?:\d+(?:[.,]\d+)?|[.,]\d+)$/, invalidVolume)
    .transform(s => Number(s.replace(',', '.'))).pipe(z.number({error: invalidVolume}).positive(invalidVolume)),
  packaging: z.string().trim().min(1, 'Вкажіть тип пакування.'),
})

const nonempty = z.string().refine(value => !!value.trim())
const cardSchema = z.object({
  id: nonempty, createdAt: z.iso.datetime(), version: nonempty, graphVersion: nonempty,
  cargoId: nonempty, cargoName: nonempty, hazardClass: z.number().int().positive(),
  volume: z.number().positive(), packaging: nonempty, beAllowed: z.boolean().nullable().optional(),
  graphSnapshot: z.array(snapshotEdge).optional(), route: routeSchema.nullable(),
  network: z.array(segmentSchema).optional(),
}).refine(card => {
  const edges = card.graphSnapshot
  if (!edges) return ['1.0.0', '1.0.1'].includes(card.version)
  if (card.version === version && (!card.network || card.network.length !== graph.length ||
      card.network.some((e, i) => e.from !== graph[i].from || e.to !== graph[i].to))) return false
  // Check against the original snapshot, never against today's catalog or permissions.
  const path = card.route
  return !path || path.weights.every((weight, i) => edges.some(e => e.from === path.nodes[i] &&
    e.to === path.nodes[i + 1] && e.weight === weight && e.access === true && e.complete))
})
export type Card = z.infer<typeof cardSchema>

export function isDefault(network: readonly Segment[]) {
  return network.length === graph.length && network.every((e, i) => {
    const original = graph[i]
    return e.from === original.from && e.to === original.to && !e.closed &&
      e.km === original.km && e.minutes === original.minutes && e.severity === original.severity &&
      e.blockedClass === original.blockedClass && e.requiresClassRule === original.requiresClassRule
  })
}

export function makeRecord(draft: Draft, network: readonly Segment[]): Card | null {
  const input = draftSchema.parse(draft)
  const cargo = catalog.find(c => c.id === input.cargoId)!
  const decision = calculate(network, cargo.hazardClass)
  if (decision.status === 'clarify') return null
  const { graphSnapshot, route } = decision
  return cardSchema.parse({
    ...input, id: crypto.randomUUID(), createdAt: new Date().toISOString(), version,
    graphVersion: isDefault(network) ? 'G1' : 'G1 зі змінами',
    cargoName: cargo.name, hazardClass: cargo.hazardClass, network, graphSnapshot, route,
    beAllowed: graphSnapshot.find(e => e.from === 'B' && e.to === 'E')?.access ?? null,
  })
}

export function parseRecord(id: string, value: string): Card | null {
  try {
    const card = cardSchema.safeParse(JSON.parse(value))
    return card.success && card.data.id === id ? card.data : null
  } catch {
    return null
  }
}

export function readJournal(): { records: Card[]; warning: string } {
  const records: Card[] = []
  let warning = ''
  try {
    for (const key of Object.keys(localStorage)) {
      if (!key.startsWith(prefix)) continue
      const record = parseRecord(key.slice(prefix.length), localStorage.getItem(key) ?? '')
      if (record) records.push(record)
      else warning = 'Частину записів не вдалося прочитати.'
    }
  } catch {
    warning = 'Локальне сховище браузера недоступне.'
  }
  records.sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id))
  return { records, warning }
}

export function approach({ graphSnapshot, hazardClass, beAllowed }: Pick<Card, 'graphSnapshot' | 'hazardClass' | 'beAllowed'>) {
  if (!graphSnapshot) {
    if (beAllowed === false) return 'Ділянку B–E виключено. Причину в картці не записано.'
    if (beAllowed !== true) return 'Допуск B–E у збереженій картці не підтверджено.'
  } else {
    const edge = graphSnapshot.find(e => e.from === 'B' && e.to === 'E')
    if (!edge) return 'У цьому варіанті мережі немає ділянки B–E.'
    if (edge.access === false) return 'Ділянку B–E виключено для класу ' + hazardClass + '.'
    if (edge.access === null) return 'Допуск на B–E потребує уточнення. Ділянку пропущено.'
    if (!edge.complete) return 'Проїзд B–E дозволено, але даних для оцінки ділянки бракує.'
  }
  return 'Проїзд ділянкою B–E дозволено для класу ' + hazardClass + '.'
}
