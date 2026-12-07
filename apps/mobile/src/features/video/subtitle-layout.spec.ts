import {
  choiceFromTrack,
  parseSubtitleChoice,
  pickSubtitleTrack,
  subtitleMenuOptions,
} from "./subtitle-choice"
import {
  nextSubtitleFontStep,
  SUBTITLE_FONT_STEPS,
  subtitleLineHeight,
  subtitleLinesFromHeight,
  subtitleLift,
  subtitleMaxWidth,
} from "./subtitle-layout"

describe("nextSubtitleFontStep", () => {
  it("keeps a cue of up to three lines as it is", () => {
    expect(nextSubtitleFontStep(3, 0)).toBeNull()
    expect(nextSubtitleFontStep(1, 1)).toBeNull()
  })

  it("shrinks a longer cue one step at a time", () => {
    expect(nextSubtitleFontStep(4, 0)).toBe(1)
    expect(nextSubtitleFontStep(4, 1)).toBe(2)
  })

  it("stops at the smallest readable size", () => {
    expect(nextSubtitleFontStep(5, SUBTITLE_FONT_STEPS.length - 1)).toBeNull()
  })
})

it("caps a cue's width to part of the picture", () => {
  expect(subtitleMaxWidth(1000)).toBe(860)
  expect(subtitleMaxWidth(-5)).toBe(0)
})

describe("subtitleLinesFromHeight", () => {
  const lh = subtitleLineHeight(16) // 21
  it("counts lines in a padded cue box", () => {
    expect(subtitleLinesFromHeight(lh + 8, lh, 8)).toBe(1)
    expect(subtitleLinesFromHeight(lh * 3 + 8, lh, 8)).toBe(3)
    // A fourth line is what makes the cue shrink a step.
    expect(nextSubtitleFontStep(subtitleLinesFromHeight(lh * 4 + 8, lh, 8), 0)).toBe(1)
  })

  it("tolerates sub-pixel heights and never reports zero lines", () => {
    expect(subtitleLinesFromHeight(lh * 2 + 8.6, lh, 8)).toBe(2)
    expect(subtitleLinesFromHeight(0, lh, 8)).toBe(1)
  })
})

describe("pickSubtitleTrack", () => {
  const en = { id: "en", language: "en", label: "English", isDefault: true }
  const ruAuto = { id: "ru-auto", language: "ru", label: "Русский (авто)", isDefault: false }
  const ru = { id: "ru", language: "ru", label: "Русский", isDefault: false }

  it("opens on the default track until the member chooses", () => {
    expect(pickSubtitleTrack([ruAuto, en], null)?.id).toBe("en")
    expect(pickSubtitleTrack([ruAuto], null)?.id).toBe("ru-auto")
    expect(pickSubtitleTrack([], null)).toBeNull()
  })

  it("keeps Off off", () => {
    expect(pickSubtitleTrack([en, ruAuto], { kind: "off" })).toBeNull()
  })

  it("picks the chosen track by label, else by language", () => {
    const choice = choiceFromTrack(ruAuto)
    expect(pickSubtitleTrack([en, ru, ruAuto], choice)?.id).toBe("ru-auto")
    expect(pickSubtitleTrack([en, ru], choice)?.id).toBe("ru")
  })

  it("falls back to the default in a lesson without that language", () => {
    expect(pickSubtitleTrack([en], choiceFromTrack(ruAuto))?.id).toBe("en")
  })
})

describe("parseSubtitleChoice", () => {
  it("reads back stored choices", () => {
    expect(parseSubtitleChoice(choiceFromTrack(null))).toEqual({ kind: "off" })
    expect(
      parseSubtitleChoice({ kind: "track", language: "ru", label: "Русский (авто)" }),
    ).toEqual({ kind: "track", language: "ru", label: "Русский (авто)" })
  })

  it("treats anything else as no choice", () => {
    expect(parseSubtitleChoice(null)).toBeNull()
    expect(parseSubtitleChoice({ kind: "track", language: 1 })).toBeNull()
    expect(parseSubtitleChoice("ru")).toBeNull()
  })
})

describe("subtitleMenuOptions", () => {
  it("offers Off first and names automatic tracks by their language", () => {
    expect(
      subtitleMenuOptions([
        { id: "ru", label: "Русский (авто)" },
        { id: "en", label: "English (авто)" },
      ]),
    ).toEqual([
      { id: null, label: "Выкл" },
      { id: "ru", label: "Русский" },
      { id: "en", label: "English" },
    ])
  })

  it("keeps the suffix where two tracks would read the same", () => {
    expect(
      subtitleMenuOptions([
        { id: "ru", label: "Русский" },
        { id: "ru-auto", label: "Русский (авто)" },
      ]).map((o) => o.label),
    ).toEqual(["Выкл", "Русский", "Русский (авто)"])
  })
})

describe("subtitleLift", () => {
  it("puts the cue on the bottom edge of a letterboxed picture", () => {
    // A phone held upright, fullscreen: 16:9 picture centred on an 800 pt screen.
    expect(subtitleLift(800, { y: 290, height: 220 }, 0)).toBe(290)
  })

  it("keeps the cue there when the controls end below the picture", () => {
    expect(subtitleLift(800, { y: 290, height: 220 }, 240)).toBe(290)
  })

  it("lifts the cue over controls that cover the picture", () => {
    // Inline: the picture fills the player, the control bar covers its foot.
    expect(subtitleLift(220, { y: 0, height: 220 }, 96)).toBe(96)
  })

  it("keeps the cue clear of the system bars when nothing else covers it", () => {
    // Landscape fullscreen: no bars under the picture, the navigation bar is.
    expect(subtitleLift(400, { y: 0, height: 400 }, 48)).toBe(48)
  })

  it("sits at the bottom edge when the picture fills an uncovered player", () => {
    expect(subtitleLift(220, { y: 0, height: 220 }, 0)).toBe(0)
  })
})
