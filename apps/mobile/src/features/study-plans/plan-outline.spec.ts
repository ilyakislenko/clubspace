import {
  buildPlanTree,
  flattenPlanTree,
  subtreeEnd,
  toggleOpen,
  type TreeItemInput,
  type TreeNode,
  type TreePlanInput,
} from "./plan-outline"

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

  it("starts with the plan and its situations folded, with their counts", () => {
    const tree = buildPlanTree("k", plans(kimura, guard), new Set())!
    expect(outline(tree)).toEqual(["Кимура (root)", ["#Рука прямая", "Без ситуации [1]", "#Сгибает"]])
    expect(tree.children).toMatchObject([
      { kind: "branch", count: 2, open: false },
      { kind: "item" },
      { kind: "branch", count: 1, open: false },
    ])
  })

  it("opens a situation by its key: techniques in play order, a linked plan folded", () => {
    expect(outline(buildPlanTree("k", plans(kimura, guard), new Set(["k#Рука прямая"]))!)).toEqual([
      "Кимура (root)",
      [
        ["#Рука прямая", ["Рычаг [0]", ["Переход [2]", ["Гард (collapsed)"]]]],
        "Без ситуации [1]",
        "#Сгибает",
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

  it("opens a linked plan by its key; a plan already on the way is a repeat leaf", () => {
    const opened = new Set(["k#Рука прямая", "k/k3>", "k/k3>#Встаёт"])
    const tree = buildPlanTree("k", plans(kimura, guard), opened)!
    expect(outline(tree.children[0].children[1])).toEqual([
      "Переход [2]",
      [["Гард (open)", [["#Встаёт", [["Свип [0]", ["Кимура (repeat)"]]]]]]],
    ])
  })

  it("shows an opened plan as loading until its items arrive", () => {
    const tree = buildPlanTree("k", plans(kimura), new Set(["k#Рука прямая", "k/k3>"]))!
    expect(tree.children[0].children[1].children[0]).toMatchObject({
      kind: "plan",
      planId: "g",
      title: "Plan g",
      state: "loading",
    })
  })

  it("doesn't open a plan linked from an opened plan, even by its key", () => {
    const onward: TreePlanInput = {
      id: "g",
      title: "Гард",
      items: [item("g1", { branch: "Встаёт", title: "Свип", ...link("x") })],
    }
    const x: TreePlanInput = { id: "x", title: "X", items: [item("x1")] }
    const opened = new Set(["k#Рука прямая", "k/k3>", "k/k3>#Встаёт", "k/k3>/g1>"])
    const tree = buildPlanTree("k", plans(kimura, onward, x), opened)!
    expect(outline(tree.children[0].children[1])).toEqual([
      "Переход [2]",
      [["Гард (open)", [["#Встаёт", [["Свип [0]", ["X (far)"]]]]]]],
    ])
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
})

describe("flattenPlanTree", () => {
  // Rows as «depth rails elbow label» for compact assertions: a rail is «│»
  // or «.», the elbow «├» or «└»; «+» marks a row with rows under it.
  const draw = (open: string[]) =>
    flattenPlanTree(buildPlanTree("k", plans(kimura, guard), new Set(open))!).map((r) => {
      const title = r.node.kind === "branch" ? `#${r.node.title}` : r.node.title
      const rails = r.rails.map((on) => (on ? "│" : ".")).join("")
      const elbow = r.depth === 0 ? "" : r.last ? "└" : "├"
      return `${r.depth} ${rails}${elbow}${title}${r.expanded ? "+" : ""}`
    })

  it("draws the folded tree: the plan, then its children with elbows", () => {
    expect(draw([])).toEqual(["0 Кимура+", "1 ├#Рука прямая", "1 ├Без ситуации", "1 └#Сгибает"])
  })

  it("runs an ancestor's line through the rows under a sibling that isn't last", () => {
    expect(draw(["k#Рука прямая", "k#Сгибает"])).toEqual([
      "0 Кимура+",
      "1 ├#Рука прямая+",
      "2 │├Рычаг",
      "2 │└Переход",
      "1 ├Без ситуации",
      "1 └#Сгибает+",
      "2 .└Узел",
    ])
  })

  it("gives a technique's linked plan a row only once opened; folded it's the row's link", () => {
    const folded = flattenPlanTree(buildPlanTree("k", plans(kimura, guard), new Set(["k#Рука прямая"]))!)
    expect(folded.find((r) => r.node.key === "k/k3")).toMatchObject({
      expanded: false,
      link: { key: "k/k3>", planId: "g", title: "Гард", state: "collapsed" },
    })
    expect(draw(["k#Рука прямая", "k/k3>", "k/k3>#Встаёт"])).toEqual([
      "0 Кимура+",
      "1 ├#Рука прямая+",
      "2 │├Рычаг",
      "2 │└Переход+",
      "3 │.└Гард+",
      "4 │..└#Встаёт+",
      "5 │...└Свип",
      "1 ├Без ситуации",
      "1 └#Сгибает",
    ])
  })

  it("keeps a plan already on the way as the technique's «↩» link, without a row", () => {
    const rows = flattenPlanTree(
      buildPlanTree("k", plans(kimura, guard), new Set(["k#Рука прямая", "k/k3>", "k/k3>#Встаёт"]))!,
    )
    const swap = rows.find((r) => r.node.key === "k/k3>/g1")!
    expect(swap).toMatchObject({ expanded: false, link: { planId: "k", state: "repeat" } })
    expect(rows.filter((r) => r.node.kind === "plan" && r.node.state === "repeat")).toEqual([])
  })

  it("names each row's parent, so siblings share it", () => {
    const rows = flattenPlanTree(buildPlanTree("k", plans(kimura, guard), new Set(["k#Рука прямая"]))!)
    expect(rows.map((r) => r.parentKey)).toEqual([null, "k", "k#Рука прямая", "k#Рука прямая", "k", "k"])
  })
})

describe("toggleOpen", () => {
  it("opens a key and folds its siblings, so one situation is open at a time", () => {
    const open = new Set(["k#A", "k/x>"])
    expect([...toggleOpen(open, "k#B", ["k#A", "k#C"])]).toEqual(["k/x>", "k#B"])
    expect([...open]).toEqual(["k#A", "k/x>"])
  })

  it("folds an open key and leaves the rest", () => {
    expect([...toggleOpen(new Set(["k#A", "k/x>"]), "k#A", ["k#B"])]).toEqual(["k/x>"])
  })
})

describe("subtreeEnd", () => {
  it("ends a row's subtree at the next row no deeper than it", () => {
    const rows = flattenPlanTree(buildPlanTree("k", plans(kimura, guard), new Set(["k#Рука прямая"]))!)
    expect(subtreeEnd(rows, 1)).toBe(4)
    expect(subtreeEnd(rows, 4)).toBe(5)
    expect(subtreeEnd(rows, 0)).toBe(rows.length)
  })
})
