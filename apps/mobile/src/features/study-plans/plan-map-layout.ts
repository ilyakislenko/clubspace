// «Карта планов»: a deterministic layered layout of the member's plans and the
// «Дальше → …» links between them, left to right.
//
// 1. Plans without any link are set aside (`isolated`), in input order.
// 2. Two plans linking both ways (A ↔ B, common) make one line with an
//    arrowhead at each end.
// 3. Columns by steps from the start: plans nobody links to are column 0, a
//    breadth-first walk puts every plan one column past the first plan that
//    reaches it. A cycle nobody enters starts at its first plan, in the column
//    just left of the plans it leads to. So a link goes one column right
//    («forward»), stays in its column («lateral», an arc on the column's
//    right) or goes back (a «back» arc under the nodes) — the map stays a few
//    columns wide even when everything links to everything.
// 4. Within a column, a few barycenter sweeps (down, then up) order the plans
//    by the average row of their neighbours, to cut crossings.
// Same input, same picture: every tie falls back to input order.

export const NODE_W = 152
export const NODE_H = 52
const COL_GAP = 96
const ROW_GAP = 24
const PAD = 20
// Width of an edge label, centred on the edge's midpoint.
export const EDGE_LABEL_W = 128
// Room under the lowest node for back arcs.
const BACK_ROOM = 56
const SWEEPS = 4

export type MapLink = { from: string; to: string }

export type PlacedNode = {
  id: string
  // Column, from 0 (left).
  layer: number
  // Top-left corner.
  x: number
  y: number
}

export type EdgeKind = "forward" | "lateral" | "back"

export type RoutedEdge = {
  from: string
  to: string
  // The plans link both ways: one line, an arrowhead at each end.
  both: boolean
  kind: EdgeKind
  // SVG path data of the curve, from `from` to `to`.
  path: string
  // SVG polygon points of the arrowhead at `to`…
  arrow: string
  // …and at `from` when the plans link both ways.
  arrowStart: string | null
  // Midpoint of the curve, for its label.
  labelX: number
  labelY: number
}

export type MapLayout = {
  nodes: PlacedNode[]
  // One per pair of linked plans, in the order the pair first appears in the
  // links (links to unknown plans and to themselves dropped).
  edges: RoutedEdge[]
  // Plans with no link at all, in input order.
  isolated: string[]
  width: number
  height: number
}

type Point = { x: number; y: number }

const round = (n: number) => Math.round(n * 10) / 10

/** The layout of `nodeIds` (in a stable order) linked by `links`. */
export const layoutPlanMap = (
  nodeIds: readonly string[],
  links: readonly MapLink[],
): MapLayout => {
  const rank = new Map(nodeIds.map((id, i) => [id, i]))
  const byRank = (a: string, b: string) => rank.get(a)! - rank.get(b)!

  // Pairs, keyed by the earlier plan first; which directions are linked.
  const pairs = new Map<string, { a: string; b: string; ab: boolean; ba: boolean }>()
  for (const l of links) {
    if (l.from === l.to || !rank.has(l.from) || !rank.has(l.to)) continue
    const [a, b] = byRank(l.from, l.to) < 0 ? [l.from, l.to] : [l.to, l.from]
    const pair = pairs.get(`${a}|${b}`) ?? { a, b, ab: false, ba: false }
    if (l.from === a) pair.ab = true
    else pair.ba = true
    pairs.set(`${a}|${b}`, pair)
  }
  const linkedSet = new Set([...pairs.values()].flatMap((p) => [p.a, p.b]))
  const linked = nodeIds.filter((id) => linkedSet.has(id))
  const isolated = nodeIds.filter((id) => !linkedSet.has(id))
  if (linked.length === 0) {
    return { nodes: [], edges: [], isolated, width: 0, height: 0 }
  }

  // 3. Columns: breadth-first from the plans nobody links to.
  const out = new Map<string, string[]>(linked.map((id) => [id, []]))
  const hasIncoming = new Set<string>()
  const near = new Map<string, string[]>(linked.map((id) => [id, []]))
  for (const { a, b, ab, ba } of pairs.values()) {
    if (ab) out.get(a)!.push(b)
    if (ba) out.get(b)!.push(a)
    if (ab) hasIncoming.add(b)
    if (ba) hasIncoming.add(a)
    near.get(a)!.push(b)
    near.get(b)!.push(a)
  }
  for (const targets of out.values()) targets.sort(byRank)
  const layer = new Map<string, number>()
  const walk = (starts: string[]) => {
    const found = new Map(starts.map((id) => [id, 0]))
    const queue = [...starts]
    for (let i = 0; i < queue.length; i++) {
      for (const next of out.get(queue[i])!) {
        if (layer.has(next) || found.has(next)) continue
        found.set(next, found.get(queue[i])! + 1)
        queue.push(next)
      }
    }
    // Nothing placed links into what this walk found (it would have been
    // found then), but it may link out to placed plans: shift it right so
    // the nearest of those links spans one column, none goes back.
    const room = [...found].flatMap(([id, col]) =>
      out
        .get(id)!
        .filter((next) => layer.has(next))
        .map((next) => layer.get(next)! - 1 - col),
    )
    const shift = room.length > 0 ? Math.max(0, Math.min(...room)) : 0
    for (const [id, col] of found) layer.set(id, col + shift)
  }
  walk(linked.filter((id) => !hasIncoming.has(id)))
  for (const id of linked) if (!layer.has(id)) walk([id])
  const layerCount = Math.max(...layer.values()) + 1
  const columns: string[][] = Array.from({ length: layerCount }, () => [])
  for (const id of linked) columns[layer.get(id)!].push(id)

  // 4. Barycenter ordering on rows centred per column.
  const centred = new Map<string, number>()
  const place = (column: string[]) =>
    column.forEach((id, i) => centred.set(id, i - (column.length - 1) / 2))
  columns.forEach(place)
  const reorder = (column: string[], side: (other: number, own: number) => boolean) => {
    const key = new Map(
      column.map((id) => {
        const own = layer.get(id)!
        const ns = near.get(id)!.filter((n) => side(layer.get(n)!, own))
        return [
          id,
          ns.length === 0
            ? centred.get(id)!
            : ns.reduce((sum, n) => sum + centred.get(n)!, 0) / ns.length,
        ]
      }),
    )
    const current = new Map(column.map((id, i) => [id, i]))
    column.sort((a, b) => key.get(a)! - key.get(b)! || current.get(a)! - current.get(b)!)
    place(column)
  }
  for (let sweep = 0; sweep < SWEEPS; sweep++) {
    for (let l = 1; l < layerCount; l++) reorder(columns[l], (other, own) => other < own)
    for (let l = layerCount - 2; l >= 0; l--) reorder(columns[l], (other, own) => other > own)
  }

  // Coordinates.
  const rowStep = NODE_H + ROW_GAP
  const tallest = Math.max(...columns.map((c) => c.length))
  const pos = new Map<string, Point>()
  const nodes: PlacedNode[] = []
  columns.forEach((column, l) => {
    const top = PAD + ((tallest - column.length) * rowStep) / 2
    column.forEach((id, i) => {
      const point = { x: PAD + l * (NODE_W + COL_GAP), y: top + i * rowStep }
      pos.set(id, point)
      nodes.push({ id, layer: l, ...point })
    })
  })
  nodes.sort((a, b) => byRank(a.id, b.id))

  // Each pair as one edge: a two-way pair runs left to right (or top-down
  // within a column).
  const edges = [...pairs.values()].map(({ a, b, ab, ba }) => {
    const both = ab && ba
    const forwards = both ? layer.get(a)! <= layer.get(b)! : ab
    const [from, to] = forwards ? [a, b] : [b, a]
    const delta = layer.get(to)! - layer.get(from)!
    const kind: EdgeKind = delta > 0 ? "forward" : delta === 0 ? "lateral" : "back"
    return { from, to, both, kind, key: `${from}>${to}` }
  })

  // Ports: links on one side of a plan spread along it, ordered by where the
  // other end is, so arrows into one plan don't pile up.
  const ports = new Map<string, number>()
  const spread = (side: string, members: { key: string; other: number }[], length: number) => {
    members.sort((m, n) => m.other - n.other || m.key.localeCompare(n.key))
    const gap = members.length > 1 ? Math.min(10, (length - 16) / (members.length - 1)) : 0
    members.forEach((m, i) => ports.set(`${side}|${m.key}`, (i - (members.length - 1) / 2) * gap))
  }
  const otherEnd = (e: { from: string; to: string }, id: string) =>
    pos.get(e.from === id ? e.to : e.from)!
  for (const id of linked) {
    const touching = edges.filter((e) => e.from === id || e.to === id)
    spread(
      `right:${id}`,
      touching
        .filter((e) => e.kind === "lateral" || (e.kind === "forward" && e.from === id))
        .map((e) => ({ key: e.key, other: otherEnd(e, id).y })),
      NODE_H,
    )
    spread(
      `left:${id}`,
      touching
        .filter((e) => e.kind === "forward" && e.to === id)
        .map((e) => ({ key: e.key, other: otherEnd(e, id).y })),
      NODE_H,
    )
    spread(
      `bottom:${id}`,
      touching
        .filter((e) => e.kind === "back")
        .map((e) => ({ key: e.key, other: otherEnd(e, id).x })),
      NODE_W,
    )
  }
  const port = (side: string, id: string, key: string) => ports.get(`${side}:${id}|${key}`)!

  const routed = edges.map(({ from, to, both, kind, key }): RoutedEdge => {
    const a = pos.get(from)!
    const b = pos.get(to)!
    let p0: Point, p1: Point, p2: Point, p3: Point
    if (kind === "back") {
      p0 = { x: a.x + NODE_W / 2 + port("bottom", from, key), y: a.y + NODE_H }
      p3 = { x: b.x + NODE_W / 2 + port("bottom", to, key), y: b.y + NODE_H }
      const dip = Math.max(p0.y, p3.y) + Math.min(BACK_ROOM - 8, 24 + Math.abs(p0.x - p3.x) * 0.1)
      p1 = { x: p0.x, y: dip }
      p2 = { x: p3.x, y: dip }
    } else if (kind === "lateral") {
      p0 = { x: a.x + NODE_W, y: a.y + NODE_H / 2 + port("right", from, key) }
      p3 = { x: b.x + NODE_W, y: b.y + NODE_H / 2 + port("right", to, key) }
      // Nested like brackets: the more rows apart, the further out.
      const rows = Math.abs(a.y - b.y) / rowStep
      const bulge = p0.x + Math.min(COL_GAP / 2 - 4, 6 + rows * 8)
      p1 = { x: bulge, y: p0.y }
      p2 = { x: bulge, y: p3.y }
    } else {
      p0 = { x: a.x + NODE_W, y: a.y + NODE_H / 2 + port("right", from, key) }
      p3 = { x: b.x, y: b.y + NODE_H / 2 + port("left", to, key) }
      const mid = (p0.x + p3.x) / 2
      p1 = { x: mid, y: p0.y }
      p2 = { x: mid, y: p3.y }
    }
    return {
      from,
      to,
      both,
      kind,
      path: `M${round(p0.x)},${round(p0.y)} C${round(p1.x)},${round(p1.y)} ${round(p2.x)},${round(p2.y)} ${round(p3.x)},${round(p3.y)}`,
      arrow: arrowHead(p2, p3),
      arrowStart: both ? arrowHead(p1, p0) : null,
      labelX: round((p0.x + 3 * p1.x + 3 * p2.x + p3.x) / 8),
      labelY: round((p0.y + 3 * p1.y + 3 * p2.y + p3.y) / 8),
    }
  })

  return {
    nodes,
    edges: routed,
    isolated,
    // A lateral arc in the last column bulges past its nodes, its label
    // centred on the bulge.
    width:
      PAD * 2 +
      layerCount * NODE_W +
      (layerCount - 1) * COL_GAP +
      (edges.some((e) => e.kind === "lateral" && layer.get(e.from) === layerCount - 1)
        ? COL_GAP / 2 + EDGE_LABEL_W / 2
        : 0),
    height:
      PAD * 2 +
      tallest * rowStep -
      ROW_GAP +
      (edges.some((e) => e.kind === "back") ? BACK_ROOM : 0),
  }
}

// A triangle with its tip at `tip`, pointing along `from` → `tip`.
const arrowHead = (from: Point, tip: Point): string => {
  const dx = tip.x - from.x
  const dy = tip.y - from.y
  const len = Math.hypot(dx, dy) || 1
  const ux = dx / len
  const uy = dy / len
  const length = 8
  const half = 4.5
  const bx = tip.x - ux * length
  const by = tip.y - uy * length
  return [
    [tip.x, tip.y],
    [bx - uy * half, by + ux * half],
    [bx + uy * half, by - ux * half],
  ]
    .map(([x, y]) => `${round(x)},${round(y)}`)
    .join(" ")
}

const TITLE_SEPARATORS = [" · ", ": ", " — "]

/**
 * A prefix every title shares, ending at a separator («Система · »), to drop
 * on the map where every box would repeat it; "" when there is none, fewer
 * than two titles, or a title would be left empty.
 */
export const sharedTitlePrefix = (titles: readonly string[]): string => {
  if (titles.length < 2) return ""
  let common = titles[0]
  for (const title of titles) {
    let i = 0
    while (i < common.length && common[i] === title[i]) i++
    common = common.slice(0, i)
  }
  const end = Math.max(
    0,
    ...TITLE_SEPARATORS.map((sep) => {
      const at = common.lastIndexOf(sep)
      return at === -1 ? 0 : at + sep.length
    }),
  )
  if (end === 0 || titles.some((t) => t.slice(end).trim() === "")) return ""
  return common.slice(0, end)
}
