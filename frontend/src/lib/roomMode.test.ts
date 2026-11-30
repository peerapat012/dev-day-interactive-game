import { describe, expect, it } from "vitest";
import { hostPathForMode, modeLabel, otherMode, parseRoomMode } from "@/lib/roomMode";

describe("roomMode", () => {
  it("flips between modes", () => {
    expect(otherMode("wordcloud")).toBe("quiz");
    expect(otherMode("quiz")).toBe("wordcloud");
  });

  it("maps a mode to its host path", () => {
    expect(hostPathForMode("wordcloud")).toBe("/host");
    expect(hostPathForMode("quiz")).toBe("/quiz/host");
    expect(hostPathForMode("votely")).toBe("/votely/host");
  });

  it("labels modes", () => {
    expect(modeLabel("quiz")).toBe("Quiz");
    expect(modeLabel("wordcloud")).toBe("Word Cloud");
    expect(modeLabel("votely")).toBe("Votely");
  });

  it("parses unknown values as word cloud", () => {
    expect(parseRoomMode("votely")).toBe("votely");
    expect(parseRoomMode("quiz")).toBe("quiz");
    expect(parseRoomMode(undefined)).toBe("wordcloud");
    expect(parseRoomMode("other")).toBe("wordcloud");
  });
});
