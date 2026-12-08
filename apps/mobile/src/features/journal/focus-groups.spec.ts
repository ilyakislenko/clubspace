import { groupFocuses, NO_POSITION } from "./focus-groups"

const f = (id: string, focusedAt: string, plan: [string, string] | null = null) => ({
  id,
  focusedAt,
  planId: plan?.[0] ?? null,
  planTitle: plan?.[1] ?? null,
})

const shape = (groups: ReturnType<typeof groupFocuses<ReturnType<typeof f>>>) =>
  groups.map((g) => [g.title, g.items.map((i) => i.id)])

describe("groupFocuses", () => {
  it("groups by plan, groups by their newest focus, newest first inside", () => {
    const half: [string, string] = ["p1", "Халф-гард"]
    const mount: [string, string] = ["p2", "Маунт"]
    expect(
      shape(
        groupFocuses([
          f("a", "2026-07-20T10:00:00Z", half),
          f("b", "2026-07-20T12:00:00Z", mount),
          f("c", "2026-07-20T09:00:00Z", mount),
          f("d", "2026-07-20T11:00:00Z", half),
        ]),
      ),
    ).toEqual([
      ["Маунт", ["b", "c"]],
      ["Халф-гард", ["d", "a"]],
    ])
  })

  it("puts the notes with no plan last, even when newest", () => {
    expect(
      shape(
        groupFocuses([
          f("free", "2026-07-20T23:00:00Z"),
          f("a", "2026-07-20T10:00:00Z", ["p1", "Гард"]),
          f("free2", "2026-07-20T08:00:00Z"),
        ]),
      ),
    ).toEqual([
      ["Гард", ["a"]],
      [NO_POSITION, ["free", "free2"]],
    ])
  })

  it("drops the prefix every plan title shares", () => {
    expect(
      shape(
        groupFocuses([
          f("a", "2026-07-20T10:00:00Z", ["p1", "Система · Халф"]),
          f("b", "2026-07-20T09:00:00Z", ["p2", "Система · Маунт"]),
        ]),
      ).map(([title]) => title),
    ).toEqual(["Халф", "Маунт"])
    // One plan: nothing to compare against, the title stays whole.
    expect(
      groupFocuses([f("a", "2026-07-20T10:00:00Z", ["p1", "Система · Халф"])])[0].title,
    ).toBe("Система · Халф")
  })

  it("keeps two plans with the same title apart", () => {
    expect(
      groupFocuses([
        f("a", "2026-07-20T10:00:00Z", ["p1", "Гард"]),
        f("b", "2026-07-20T09:00:00Z", ["p2", "Гард"]),
      ]).map((g) => g.planId),
    ).toEqual(["p1", "p2"])
  })

  it("is empty for no focuses and leaves the input untouched", () => {
    expect(groupFocuses([])).toEqual([])
    const input = [f("a", "2026-07-20T09:00:00Z"), f("b", "2026-07-20T10:00:00Z")]
    groupFocuses(input)
    expect(input.map((i) => i.id)).toEqual(["a", "b"])
  })
})
