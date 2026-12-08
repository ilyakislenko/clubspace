import { categoryHeads, techniqueLabel } from "./plan-tree-label"

describe("categoryHeads", () => {
  it("takes one-word heads used by three titles or more", () => {
    const heads = categoryHeads([
      "Вход: байт в Z-гард",
      "Вход: из полугарда",
      "Вход: низкий найшилд",
      "Контроль: колено высоко",
      "Контроль: крюк не сразу",
      "Чой-бар: стопа перед бедром",
      "Против кроссфейса: хват высоко",
      "Против кроссфейса: рамка",
      "Против кроссфейса: колено",
      "Если он давит → бабочка",
    ])
    expect([...heads]).toEqual(["Вход"])
  })
})

describe("techniqueLabel", () => {
  const categories = new Set(["Вход", "Контроль"])

  it("keeps the answer of «Если … → …», capitalised", () => {
    expect(techniqueLabel("Если он поднимает колено → сингл-лег-икс, спроулит → сэддл", categories)).toBe(
      "Сингл-лег-икс, спроулит → сэддл",
    )
    expect(techniqueLabel("Когда он встаёт → лодыжка", categories)).toBe("Лодыжка")
  })

  it("drops a category head", () => {
    expect(techniqueLabel("Вход: байт в Z-гард на слабой стороне", categories)).toBe(
      "Байт в Z-гард на слабой стороне",
    )
    expect(techniqueLabel("Контроль: если он давит → бабочка", categories)).toBe("Бабочка")
  })

  it("keeps a sequence that isn't a condition, and a head that names the technique", () => {
    expect(techniqueLabel("Вход: шин-ту-шин → обхват колена → SLX", categories)).toBe(
      "Шин-ту-шин → обхват колена → SLX",
    )
    expect(techniqueLabel("Чой-бар: стопа перед его бедром", categories)).toBe(
      "Чой-бар: стопа перед его бедром",
    )
  })

  it("keeps the whole title when nothing follows the head or the arrow", () => {
    expect(techniqueLabel("Вход:", categories)).toBe("Вход:")
    expect(techniqueLabel("Если он встаёт →", categories)).toBe("Если он встаёт →")
  })
})
