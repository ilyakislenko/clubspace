import { groupTemplatesByCategory, NO_CATEGORY } from "./template-groups"

describe("groupTemplatesByCategory", () => {
  it("keeps the club's order and puts templates without a category last", () => {
    const items = [
      { id: "a", category: null },
      { id: "b", category: "Защита" },
      { id: "c", category: "Атака" },
      { id: "d", category: " Защита " },
      { id: "e", category: "" },
    ]
    expect(
      groupTemplatesByCategory(items).map((g) => [g.category, g.items.map((i) => i.id)]),
    ).toEqual([
      ["Защита", ["b", "d"]],
      ["Атака", ["c"]],
      [NO_CATEGORY, ["a", "e"]],
    ])
  })

  it("returns nothing for no templates", () => {
    expect(groupTemplatesByCategory([])).toEqual([])
  })
})
