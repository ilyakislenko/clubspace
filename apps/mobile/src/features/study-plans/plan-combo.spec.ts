import { comboLine, comboOf } from "./plan-combo"

const step = (id: string, over: Record<string, unknown> = {}) => ({ id, title: `Шаг ${id}`, ...over })

describe("comboOf", () => {
  const categories = new Set(["Вход"])

  it("finds the follow-up in the plan, with its short label and the answer", () => {
    const items = [
      step("a", { comboItemId: "c", comboReaction: "  Встаёт " }),
      step("b"),
      step("c", { title: "Вход: подсечка под опорную ногу" }),
    ]
    expect(comboOf(items, 0, categories)).toEqual({
      index: 2,
      label: "Подсечка под опорную ногу",
      reaction: "Встаёт",
    })
  })

  it("falls back to the video's title for an untitled follow-up, and an empty answer is none", () => {
    const items = [
      step("a", { comboItemId: "b", comboReaction: " " }),
      step("b", { title: "", video: { title: "Урок 3" } }),
    ]
    expect(comboOf(items, 0, categories)).toEqual({ index: 1, label: "Урок 3", reaction: null })
  })

  it("is null without a follow-up, for one gone from the plan and for the step itself", () => {
    expect(comboOf([step("a")], 0, categories)).toBeNull()
    expect(comboOf([step("a", { comboItemId: "gone" })], 0, categories)).toBeNull()
    expect(comboOf([step("a", { comboItemId: "a" })], 0, categories)).toBeNull()
  })
})

describe("comboLine", () => {
  it("says the answer in lower case, keeping an acronym", () => {
    expect(comboLine({ index: 1, label: "Подсечка", reaction: "Встаёт" })).toBe(
      "если встаёт → Подсечка",
    )
    expect(comboLine({ index: 1, label: "Свип", reaction: "SLX-хват" })).toBe(
      "если SLX-хват → Свип",
    )
  })

  it("names the link when the answer isn't said", () => {
    expect(comboLine({ index: 1, label: "Подсечка", reaction: null })).toBe("связка → Подсечка")
  })
})
