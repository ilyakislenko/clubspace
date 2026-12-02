import { groupPlanItems, todayItems } from "./plan-tree"

const it_ = (branch: string | null, practicedAt: string | null = null, accessible = true) => ({
  branch,
  practicedAt,
  accessible,
})

describe("groupPlanItems", () => {
  it("keeps a plan without situations a plain list", () => {
    expect(groupPlanItems([it_(null), it_(null)])).toBeNull()
  })

  it("groups by situation in order of first appearance, keeping play order and indexes", () => {
    const groups = groupPlanItems([
      it_("Основа"),
      it_("Колено стоит"),
      it_("Основа"),
      it_(null),
      it_("Колено стоит"),
    ])!
    expect(groups.map((g) => [g.branch, g.items.map((x) => x.index)])).toEqual([
      ["Основа", [0, 2]],
      ["Колено стоит", [1, 4]],
      [null, [3]],
    ])
  })

  it("treats an empty situation as none", () => {
    expect(groupPlanItems([it_(""), it_("A")])!.map((g) => g.branch)).toEqual([null, "A"])
  })
})

describe("todayItems", () => {
  it("offers the first items not yet marked, skipping locked lessons", () => {
    expect(todayItems([it_("a", "2026-12-01"), it_("b", null, false), it_("c"), it_("d"), it_("e"), it_("f")])).toEqual([2, 3, 4])
  })

  it("tops up with the items marked longest ago once few are left", () => {
    expect(
      todayItems([it_("a", "2026-12-02"), it_("b"), it_("c", "2026-11-20"), it_("d", "2026-11-25")]),
    ).toEqual([1, 2, 3])
  })

  it("offers nothing when no lesson can be played", () => {
    expect(todayItems([it_("a", null, false)])).toEqual([])
  })
})
