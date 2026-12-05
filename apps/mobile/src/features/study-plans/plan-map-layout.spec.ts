import { layoutPlanMap, type MapLayout, NODE_H, NODE_W } from "./plan-map-layout"

const layerOf = (layout: MapLayout) =>
  Object.fromEntries(layout.nodes.map((n) => [n.id, n.layer]))
const node = (layout: MapLayout, id: string) => layout.nodes.find((n) => n.id === id)!
const shape = (layout: MapLayout) => layout.edges.map((e) => [e.from, e.to, e.kind, e.both])

describe("layoutPlanMap", () => {
  it("lays a chain out left to right from the plan nobody links to", () => {
    const layout = layoutPlanMap(["c", "b", "a"], [
      { from: "b", to: "c" },
      { from: "a", to: "b" },
    ])
    expect(layerOf(layout)).toEqual({ a: 0, b: 1, c: 2 })
    expect(node(layout, "a").x).toBeLessThan(node(layout, "b").x)
    expect(shape(layout)).toEqual([
      ["b", "c", "forward", false],
      ["a", "b", "forward", false],
    ])
  })

  it("puts a plan one column past the first plan reaching it; a shortcut stays in the column", () => {
    const layout = layoutPlanMap(["a", "b", "c"], [
      { from: "a", to: "b" },
      { from: "b", to: "c" },
      { from: "a", to: "c" },
    ])
    expect(layerOf(layout)).toEqual({ a: 0, b: 1, c: 1 })
    expect(shape(layout)).toEqual([
      ["a", "b", "forward", false],
      ["b", "c", "lateral", false],
      ["a", "c", "forward", false],
    ])
  })

  it("draws plans linking both ways as one two-headed line, left to right", () => {
    const layout = layoutPlanMap(["a", "b"], [
      { from: "b", to: "a" },
      { from: "a", to: "b" },
    ])
    expect(layerOf(layout)).toEqual({ a: 0, b: 1 })
    expect(shape(layout)).toEqual([["a", "b", "forward", true]])
    expect(layout.edges[0].arrowStart).not.toBeNull()
  })

  it("draws a two-way link inside one column as a single arc", () => {
    const layout = layoutPlanMap(["root", "a", "b"], [
      { from: "root", to: "a" },
      { from: "root", to: "b" },
      { from: "b", to: "a" },
      { from: "a", to: "b" },
    ])
    expect(layerOf(layout)).toEqual({ root: 0, a: 1, b: 1 })
    expect(shape(layout)).toContainEqual(["a", "b", "lateral", true])
  })

  it("keeps a two-way link forward when one plan is reached first", () => {
    const layout = layoutPlanMap(["b", "a", "root"], [
      { from: "root", to: "a" },
      { from: "a", to: "b" },
      { from: "b", to: "a" },
    ])
    expect(layerOf(layout)).toEqual({ root: 0, a: 1, b: 2 })
    expect(shape(layout)).toEqual([
      ["root", "a", "forward", false],
      ["a", "b", "forward", true],
    ])
  })

  it("starts a cycle nobody enters at its first plan; the closing link goes back", () => {
    const layout = layoutPlanMap(["a", "b", "c"], [
      { from: "a", to: "b" },
      { from: "b", to: "c" },
      { from: "c", to: "a" },
    ])
    expect(layerOf(layout)).toEqual({ a: 0, b: 1, c: 2 })
    const back = layout.edges.find((e) => e.kind === "back")!
    expect([back.from, back.to]).toEqual(["c", "a"])
    // The back arc dips under the nodes and stays inside the canvas.
    expect(back.labelY).toBeGreaterThan(node(layout, "a").y + NODE_H)
    expect(back.labelY).toBeLessThan(layout.height)
  })

  it("sets unlinked plans aside in input order", () => {
    const layout = layoutPlanMap(["lone2", "a", "lone1", "b"], [{ from: "a", to: "b" }])
    expect(layout.isolated).toEqual(["lone2", "lone1"])
    expect(layout.nodes.map((n) => n.id)).toEqual(["a", "b"])
  })

  it("ignores links to itself, to unknown plans and repeats", () => {
    const layout = layoutPlanMap(["a", "b"], [
      { from: "a", to: "a" },
      { from: "a", to: "gone" },
      { from: "a", to: "b" },
      { from: "a", to: "b" },
    ])
    expect(shape(layout)).toEqual([["a", "b", "forward", false]])
  })

  it("is empty with no links", () => {
    expect(layoutPlanMap(["a", "b"], [])).toEqual({
      nodes: [],
      edges: [],
      isolated: ["a", "b"],
      width: 0,
      height: 0,
    })
  })

  it("orders a column by its neighbours to avoid crossings", () => {
    // Input order alone would draw a→d and b→c crossing.
    const layout = layoutPlanMap(["a", "b", "c", "d"], [
      { from: "a", to: "d" },
      { from: "b", to: "c" },
    ])
    expect(node(layout, "a").y).toBeLessThan(node(layout, "b").y)
    expect(node(layout, "d").y).toBeLessThan(node(layout, "c").y)
  })

  it("is deterministic and keeps every node and arrow inside the canvas", () => {
    const ids = Array.from({ length: 30 }, (_, i) => `p${i}`)
    const links = ids.flatMap((id, i) => [
      { from: id, to: ids[(i * 7 + 3) % 30] },
      { from: ids[(i * 7 + 3) % 30], to: id },
      { from: id, to: ids[(i + 1) % 30] },
    ])
    const first = layoutPlanMap(ids, links)
    expect(layoutPlanMap(ids, links)).toEqual(first)
    expect(first.nodes).toHaveLength(30)
    for (const n of first.nodes) {
      expect(n.x).toBeGreaterThanOrEqual(0)
      expect(n.y).toBeGreaterThanOrEqual(0)
      expect(n.x + NODE_W).toBeLessThanOrEqual(first.width)
      expect(n.y + NODE_H).toBeLessThanOrEqual(first.height)
    }
    // No two nodes overlap.
    expect(new Set(first.nodes.map((n) => `${n.x},${n.y}`)).size).toBe(30)
    for (const e of first.edges) {
      expect(e.labelX).toBeLessThanOrEqual(first.width)
      expect(e.labelY).toBeLessThanOrEqual(first.height)
      expect(e.path.startsWith("M")).toBe(true)
      expect(e.arrow.split(" ")).toHaveLength(3)
    }
  })

  it("does not depend on the order the links come in", () => {
    const ids = ["a", "b", "c", "d"]
    const links = [
      { from: "a", to: "b" },
      { from: "a", to: "c" },
      { from: "c", to: "d" },
      { from: "d", to: "a" },
    ]
    expect(layoutPlanMap(ids, [...links].reverse()).nodes).toEqual(
      layoutPlanMap(ids, links).nodes,
    )
  })
})
