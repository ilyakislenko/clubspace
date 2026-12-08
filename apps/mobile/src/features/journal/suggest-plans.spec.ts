import { suggestPlans, type SuggestablePlan } from "./suggest-plans"

const plan = (id: string, title: string, branches: string[] = []): SuggestablePlan => ({
  id,
  title,
  branches,
})

const ids = (text: string, plans: SuggestablePlan[]) => suggestPlans(text, plans).map((p) => p.id)

describe("suggestPlans", () => {
  const plans = [
    plan("half", "Халф-гард: свипы"),
    plan("rdlr", "Обратный де ла Рива", ["RDLR: колено стоит"]),
    plan("top", "Контроль сверху", ["Маунт", "Сайд"]),
    plan("legs", "Ашигарами", ["Внутренний хил-хук"]),
    plan("closed", "Закрытый гард"),
    plan("sankaku", "Санкаку"),
    plan("bfly", "Баттерфляй"),
    plan("berimbolo", "Беримболо"),
  ]

  it.each([
    ["сегодня рдлр получался, реверс держал", "rdlr"],
    ["из 4/11 не смог дожать", "sankaku"],
    ["4-11 опять", "sankaku"],
    ["в маунте потерял баланс", "top"],
    ["сайд контроль был лучше", "top"],
    ["ноги: аши не закрыл", "legs"],
    ["полугард — свип не вышел", "half"],
    ["халф снова", "half"],
    ["из закрытого гарда в кимуру", "closed"],
    ["баттерфляй свип", "bfly"],
    ["беримболо в спину", "berimbolo"],
  ])("«%s» → %s first", (text, expected) => {
    expect(ids(text, plans)[0]).toBe(expected)
  })

  it("ignores case and ё", () => {
    expect(ids("ЗАКРЫТЫЙ ГАРД", plans)[0]).toBe("closed")
    expect(ids("Ещё раз ёлка", [plan("e", "Елка")])).toEqual(["e"])
  })

  it("matches word forms by their start", () => {
    expect(ids("свипы не получались", [plan("a", "Мои свип")])).toEqual(["a"])
    expect(ids("треугольником", [plan("a", "Треугольник")])).toEqual(["a"])
  })

  it("reads situations, not only titles", () => {
    expect(ids("колено стоит — ушёл в сторону", plans)).toEqual(["rdlr"])
  })

  it("ranks by overlap, a position name over an ordinary word, ties in the given order", () => {
    const list = [
      plan("a", "Гард и свипы"),
      plan("b", "Свипы из халфа"),
      plan("c", "Свипы снизу"),
    ]
    expect(ids("свипы из халф-гарда", list)).toEqual(["b", "a", "c"])
  })

  it("leaves out plans with nothing in common, and stop words don't match", () => {
    expect(ids("что это было", [plan("a", "Что делать в гарде")])).toEqual([])
    expect(ids("кимура", plans)).toEqual([])
    expect(ids("", plans)).toEqual([])
  })

  it("is deterministic and keeps the input untouched", () => {
    const copy = [...plans]
    const first = ids("маунт сайд рдлр", plans)
    expect(ids("маунт сайд рдлр", plans)).toEqual(first)
    expect(plans).toEqual(copy)
  })
})
