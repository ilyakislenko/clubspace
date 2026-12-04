import {
  assignResultText,
  formatTimeRange,
  groupByCategory,
  moveWithinCategory,
  NO_CATEGORY_LABEL,
} from "./plan-template-view"

const t = (id: string, category: string | null, position: number) => ({ id, category, position })

// Positions out of array order on purpose: the club's order is `position`.
const list = [
  t("c", null, 2),
  t("a", "Партер", 0),
  t("b", "Стойка", 1),
  t("d", "Партер", 3),
  t("e", null, 4),
]

describe("groupByCategory", () => {
  it("orders categories by their first template, «Без категории» last", () => {
    expect(
      groupByCategory(list).map((g) => [g.label, g.items.map((i) => i.id)]),
    ).toEqual([
      ["Партер", ["a", "d"]],
      ["Стойка", ["b"]],
      [NO_CATEGORY_LABEL, ["c", "e"]],
    ])
  })
})

describe("moveWithinCategory", () => {
  it("swaps with the neighbour of the same category and answers the whole order", () => {
    expect(moveWithinCategory(list, "d", -1)).toEqual(["d", "b", "c", "a", "e"])
    expect(moveWithinCategory(list, "c", 1)).toEqual(["a", "b", "e", "d", "c"])
  })

  it("answers null at the edge of the category", () => {
    expect(moveWithinCategory(list, "a", -1)).toBeNull()
    expect(moveWithinCategory(list, "b", 1)).toBeNull()
    expect(moveWithinCategory(list, "e", 1)).toBeNull()
  })
})

describe("texts", () => {
  it("formats a piece of a video", () => {
    expect(formatTimeRange(30, 75)).toBe("0:30–1:15")
    expect(formatTimeRange(605, null)).toBe("с 10:05")
  })

  it("tells the hand-out result", () => {
    expect(assignResultText({ members: 21, created: 20, updated: 1 })).toBe(
      "Выдано 21 участнику: новых планов — 20, обновлено — 1",
    )
    expect(assignResultText({ members: 0, created: 0, updated: 0 })).toMatch(/Никому/)
  })
})
