type Arc = { from: string; to: string }
export type SearchStep = {
  vertex: string
  distance: number
  labelsAfter: Partial<Record<string, number>>
  updates: { edge: string; old: number | null; value: number }[]
}
type Entry = { node: string; cost: number; rank: number }

// One entry per pending vertex. The original edge order breaks equal-cost ties.
class MinQueue {
  private entries: Entry[] = []
  private position = new Map<string, number>()

  private before(i: number, j: number) {
    const a = this.entries[i], b = this.entries[j]
    return a.cost < b.cost || (a.cost === b.cost && a.rank < b.rank)
  }

  private swap(i: number, j: number) {
    const data = this.entries
    ;[data[i], data[j]] = [data[j], data[i]]
    this.position.set(data[i].node, i)
    this.position.set(data[j].node, j)
  }

  // Called on first discovery or a strict improvement, so only ancestors can be out of order.
  improve(item: Entry) {
    let i = this.position.get(item.node) ?? this.entries.length
    this.entries[i] = item
    this.position.set(item.node, i)
    while (i > 0) {
      const parent = Math.floor((i - 1) / 2)
      if (!this.before(i, parent)) break
      this.swap(parent, i)
      i = parent
    }
  }

  pop(): Entry | undefined {
    const head = this.entries[0]
    if (!head) return
    this.position.delete(head.node)
    const last = this.entries.pop()!
    if (!this.entries.length) return head
    this.entries[0] = last
    this.position.set(last.node, 0)
    let i = 0
    while (i * 2 + 1 < this.entries.length) {
      let child = i * 2 + 1
      if (child + 1 < this.entries.length && this.before(child + 1, child)) child++
      if (!this.before(child, i)) break
      this.swap(i, child)
      i = child
    }
    return head
  }
}

// Nonnegative costs only. Count visits inside relaxation, excluding adjacency setup.
export function shortestPath<T extends Arc>(edges: readonly T[], costOf: (edge: T) => number, trace?: SearchStep[]) {
  const adjacency = new Map<string, T[]>()
  const rank = new Map<string, number>()
  for (const edge of edges) {
    for (const node of [edge.from, edge.to]) if (!rank.has(node)) rank.set(node, rank.size)
    const row = adjacency.get(edge.from) ?? []
    row.push(edge)
    adjacency.set(edge.from, row)
  }
  const best = new Map([['A', 0]])
  const previous = new Map<string, T>()
  const pending = new MinQueue()
  pending.improve({ node: 'A', cost: 0, rank: rank.get('A') ?? 0 })
  let inspections = 0
  for (let item = pending.pop(); item; item = pending.pop()) {
    // Allocate snapshots only when the caller requests a walkthrough.
    const updates: SearchStep['updates'] | undefined = trace ? [] : undefined
    if (item.node === 'E') {
      trace?.push({ vertex: item.node, distance: item.cost, labelsAfter: Object.fromEntries(best), updates: [] })
      const path: T[] = []
      for (let at = 'E'; at !== 'A';) {
        const edge = previous.get(at)!
        path.push(edge)
        at = edge.from
      }
      return { path: path.reverse(), inspections }
    }
    for (const edge of adjacency.get(item.node) ?? []) {
      inspections++
      const cost = item.cost + costOf(edge)
      const old = best.get(edge.to)
      if (cost >= (old ?? Infinity)) continue
      updates?.push({ edge: edge.from + edge.to, old: old ?? null, value: cost })
      best.set(edge.to, cost)
      previous.set(edge.to, edge)
      pending.improve({ node: edge.to, cost, rank: rank.get(edge.to)! })
    }
    if (updates) trace?.push({ vertex: item.node, distance: item.cost, labelsAfter: Object.fromEntries(best), updates })
  }
  return { path: null, inspections }
}
