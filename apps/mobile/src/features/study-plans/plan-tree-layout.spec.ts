import {
  buildPlanTree,
  FOLD_SITUATIONS_OVER,
  layoutPlanTree,
  TREE_NODE_H,
  TREE_NODE_W,
  type TreeItemInput,
  type TreeNode,
  type TreePlanInput,
} from "./plan-tree-layout"

const item = (id: string, over: Partial<TreeItemInput> = {}): TreeItemInput => ({
  id,
  title: `Item ${id}`,
  branch: null,
  practicedAt: null,
  accessible: true,
  nextPlan: null,
  ...over,
})
const plans = (...list: TreePlanInput[]) => new Map(list.map((p) => [p.id, p]))
const link = (id: string) => ({ nextPlan: { id, title: `Plan ${id}` } })

// The tree as nested [label, children] for compact assertions.
const outline = (node: TreeNode): unknown => {
  const label =
    node.kind === "plan"
      ? `${node.title} (${node.state})`
      : node.kind === "branch"
        ? `#${node.title}`
        : `${node.title} [${node.index}]`
  return node.children.length ? [label, node.children.map(outline)] : label
}

const kimura: TreePlanInput = {
  id: "k",
  title: "Кимура",
  items: [
    item("k1", { branch: "Рука прямая", title: "Рычаг" }),
    item("k2", { title: "Без ситуации" }),
    item("k3", { branch: "Рука прямая", title: "Переход", ...link("g") }),
    item("k4", { branch: "Сгибает", title: "Узел", accessible: false }),
  ],
}
const guard: TreePlanInput = {
  id: "g",
  title: "Гард",
  items: [item("g1", { branch: "Встаёт", title: "Свип", ...link("k") })],
}

describe("buildPlanTree", () => {
  it("is null until the root plan is loaded", () => {
    expect(buildPlanTree("k", new Map(), new Set())).toBeNull()
  })

  it("lays out situations → techniques in play order, unfiled ones under the plan", () => {
    expect(outline(buildPlanTree("k", plans(kimura, guard), new Set())!)).toEqual([
      "Кимура (root)",
      [
        ["#Рука прямая", ["Рычаг [0]", ["Переход [2]", ["Гард (collapsed)"]]]],
        "Без ситуации [1]",
        ["#Сгибает", ["Узел [3]"]],
      ],
    ])
  })

  it("puts every technique straight under a plan without situations", () => {
    const plain = { id: "p", title: "P", items: [item("a"), item("b")] }
    expect(outline(buildPlanTree("p", plans(plain), new Set())!)).toEqual([
      "P (root)",
      ["Item a [0]", "Item b [1]"],
    ])
  })

  it("opens a linked plan by its node key; a plan already on the way is a repeat leaf", () => {
    const opened = new Set(["k/k3>"])
    expect(outline(buildPlanTree("k", plans(kimura, guard), opened)!)).toEqual([
      "Кимура (root)",
      [
        [
          "#Рука прямая",
          [
            "Рычаг [0]",
            [
              "Переход [2]",
              [["Гард (open)", [["#Встаёт", [["Свип [0]", ["Кимура (repeat)"]]]]]]],
            ],
          ],
        ],
        "Без ситуации [1]",
        ["#Сгибает", ["Узел [3]"]],
      ],
    ])
  })

  it("shows an opened plan as loading until its items arrive", () => {
    const tree = buildPlanTree("k", plans(kimura), new Set(["k/k3>"]))!
    const linked = tree.children[0].children[1].children[0]
    expect(linked).toMatchObject({ kind: "plan", planId: "g", title: "Plan g", state: "loading" })
  })

  it("keys nodes by path, so the same plan opens separately in two places", () => {
    const two: TreePlanInput = {
      id: "r",
      title: "R",
      items: [item("a", link("g")), item("b", link("g"))],
    }
    const tree = buildPlanTree("r", plans(two, guard), new Set(["r/b>"]))!
    expect(tree.children.map((c) => c.children[0])).toMatchObject([
      { kind: "plan", state: "collapsed" },
      { kind: "plan", state: "open" },
    ])
  })

  describe("situations", () => {
    // One more item than shows unfolded: 7 in «Толкает», the rest in «Тянет».
    const big: TreePlanInput = {
      id: "big",
      title: "Закрытый гард",
      items: Array.from({ length: FOLD_SITUATIONS_OVER + 1 }, (_, i) =>
        item(`b${i}`, { branch: i < 7 ? "Толкает" : "Тянет", ...(i === 0 ? link("k") : {}) }),
      ),
    }

    it("start folded, with their counts, in a plan of many items", () => {
      expect(outline(buildPlanTree("big", plans(big), new Set())!)).toEqual([
        "Закрытый гард (root)",
        ["#Толкает", "#Тянет"],
      ])
      const tree = buildPlanTree("big", plans(big), new Set())!
      expect(tree.children).toMatchObject([
        { kind: "branch", count: 7, open: false },
        { kind: "branch", count: FOLD_SITUATIONS_OVER + 1 - 7, open: false },
      ])
    })

    it("unfold by their path key", () => {
      const tree = buildPlanTree("big", plans(big), new Set(["big#Толкает"]))!
      expect(tree.children[0]).toMatchObject({ open: true })
      expect(tree.children[0].children).toHaveLength(7)
      expect(tree.children[1]).toMatchObject({ open: false, children: [] })
    })

    it("start open in a small plan and fold by their key", () => {
      const tree = buildPlanTree("k", plans(kimura), new Set(["k#Сгибает"]))!
      expect(tree.children).toMatchObject([
        { kind: "branch", title: "Рука прямая", open: true },
        { kind: "item" },
        { kind: "branch", title: "Сгибает", open: false, children: [] },
      ])
    })

    it("follow the same rule in an opened child plan", () => {
      const toBig: TreePlanInput = { id: "r", title: "R", items: [item("x", link("big"))] }
      const opened = buildPlanTree("r", plans(toBig, big, kimura), new Set(["r/x>"]))!
      expect(opened.children[0].children[0].children).toMatchObject([
        { kind: "branch", open: false },
        { kind: "branch", open: false },
      ])
    })

    it("keep a large plan's first view to the plan and its situations", () => {
      const layout = layoutPlanTree(buildPlanTree("big", plans(big), new Set())!)
      expect(layout.nodes).toHaveLength(3)
      expect(Math.max(...layout.nodes.map((n) => n.depth))).toBe(1)
    })
  })
})

describe("layoutPlanTree", () => {
  const tree = buildPlanTree("k", plans(kimura, guard), new Set(["k/k3>"]))!
  const layout = layoutPlanTree(tree)

  it("is deterministic", () => {
    expect(layoutPlanTree(buildPlanTree("k", plans(kimura, guard), new Set(["k/k3>"]))!)).toEqual(
      layout,
    )
  })

  it("puts each depth in its own column, the root at the left", () => {
    const root = layout.nodes[0]
    expect(root).toMatchObject({ kind: "plan", state: "root", depth: 0 })
    for (const n of layout.nodes) {
      expect(n.x).toBe(layout.nodes.find((m) => m.depth === n.depth)!.x)
    }
    expect(Math.max(...layout.nodes.map((n) => n.depth))).toBe(6)
  })

  it("never overlaps nodes and keeps them inside the canvas", () => {
    const spots = new Set(layout.nodes.map((n) => `${n.x},${n.y}`))
    expect(spots.size).toBe(layout.nodes.length)
    for (const n of layout.nodes) {
      expect(n.x + TREE_NODE_W).toBeLessThanOrEqual(layout.width)
      expect(n.y + TREE_NODE_H).toBeLessThanOrEqual(layout.height)
    }
  })

  it("centres a parent on its children and links each child once", () => {
    const branch = layout.nodes.find((n) => n.kind === "branch" && n.title === "Рука прямая")!
    const kids = layout.nodes.filter((n) => n.key === "k/k1" || n.key === "k/k3")
    expect(branch.y).toBe((kids[0].y + kids[1].y) / 2)
    expect(layout.links).toHaveLength(layout.nodes.length - 1)
  })

  it("grows by the opened plan's rows only", () => {
    const folded = layoutPlanTree(buildPlanTree("k", plans(kimura, guard), new Set())!)
    // Opening «Гард» adds one row of its own (its single leaf replaces the fold).
    expect(layout.height).toBe(folded.height)
    expect(layout.width).toBeGreaterThan(folded.width)
  })
})
