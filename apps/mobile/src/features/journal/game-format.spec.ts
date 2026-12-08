import {
  clampScore,
  deriveCheckResult,
  formatScore,
  formatWinRate,
  gameScoreLine,
  gameSetupLine,
  lastScore,
} from "./game-format"

describe("game score helpers", () => {
  it("formats a score and a win rate", () => {
    expect(formatScore({ wins: 3, rounds: 5 })).toBe("3/5")
    expect(formatWinRate(0.6)).toBe("60%")
    expect(formatWinRate(2 / 3)).toBe("67%")
    expect(formatWinRate(0)).toBe("0%")
  })

  it.each([
    [2, 3, "yes"],
    [5, 5, "yes"],
    [1, 3, "partly"],
    [3, 5, "partly"],
    [1, 4, "no"],
    [0, 1, "no"],
  ] as const)("%i of %i → %s, like the server", (wins, rounds, result) => {
    expect(deriveCheckResult(wins, rounds)).toBe(result)
  })

  it("takes the newest scored check, skipping plain answers", () => {
    expect(
      lastScore([
        { wins: null, rounds: null },
        { wins: 2, rounds: 4 },
        { wins: 4, rounds: 4 },
      ]),
    ).toEqual({ wins: 2, rounds: 4 })
    expect(lastScore([{ wins: null, rounds: null }])).toBeNull()
  })

  it("builds the score line only once there is a score", () => {
    expect(gameScoreLine([{ wins: 3, rounds: 5 }], 0.6)).toBe("Последний счёт 3/5 · 60%")
    expect(gameScoreLine([{ wins: 3, rounds: 5 }], null)).toBe("Последний счёт 3/5")
    expect(gameScoreLine([], null)).toBeNull()
  })

  it("lists the setup parts that are set", () => {
    expect(
      gameSetupLine({ gameStart: "Халф", gameMyGoal: "Свип", gameTheirGoal: null }),
    ).toBe("Старт: Халф · Моя цель: Свип")
    expect(gameSetupLine({ gameStart: null, gameMyGoal: null, gameTheirGoal: null })).toBeNull()
  })

  it("keeps a stepper within its bounds", () => {
    expect(clampScore(0, 1, 50)).toBe(1)
    expect(clampScore(51, 1, 50)).toBe(50)
    expect(clampScore(3, 0, 5)).toBe(3)
  })
})
