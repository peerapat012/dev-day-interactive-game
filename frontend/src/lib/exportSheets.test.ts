import { describe, expect, it } from "vitest";
import {
  exportFileName,
  quizExportSheets,
  votelyExportSheets,
  wordCloudExportSheets,
} from "@/lib/exportSheets";
import {
  EMPTY_VOTELY_STATE,
  allRounds,
  endCurrentPresenter,
  savePresenters,
  startNewRound,
  startPresenter,
} from "@/lib/votelyWorkflow";

function idMaker() {
  let n = 0;
  return () => `p${++n}`;
}

describe("votelyExportSheets", () => {
  it("lists every round, including the live one with time running to now", () => {
    const makeId = idMaker();
    let state = savePresenters(
      EMPTY_VOTELY_STATE,
      [
        { order: 1, name: "Ann", idea: "A" },
        { order: 2, name: "Bee", idea: "B" },
      ],
      makeId,
    );
    state = startPresenter(state, state.presenters[0]!.id, 0);
    state = endCurrentPresenter(state, 65_000);
    const round1Votes = [{ presenterId: state.presenters[0]!.id }];
    state = startNewRound(state, round1Votes, 70_000, makeId);
    state = startPresenter(state, state.presenters[1]!.id, 100_000);
    const liveVotes = [
      { presenterId: state.presenters[1]!.id },
      { presenterId: state.presenters[1]!.id },
    ];

    const [sheet] = votelyExportSheets(allRounds(state, liveVotes, 130_000));

    expect(sheet!.header).toEqual(["Round", "Rank", "Order", "Presenter", "Idea topic", "Hearts", "Time"]);
    expect(sheet!.rows).toEqual([
      [1, 1, 1, "Ann", "A", 1, "01:05"],
      [1, 2, 2, "Bee", "B", 0, "Not presented"],
      [2, 1, 2, "Bee", "B", 2, "00:30"],
      [2, 2, 1, "Ann", "A", 0, "Not presented"],
    ]);
  });

  it("leaves out a round nobody has started", () => {
    const state = savePresenters(EMPTY_VOTELY_STATE, [{ order: 1, name: "Ann", idea: "" }], idMaker());
    expect(votelyExportSheets(allRounds(state, [], 0))[0]!.rows).toEqual([]);
  });
});

describe("quizExportSheets", () => {
  it("keeps rank order and the question count", () => {
    const deck = { id: "d", name: "Deck", questions: [{}, {}, {}] } as never;
    const [sheet] = quizExportSheets(deck, [
      { rank: 1, guestUuid: "g1", displayName: "Ann", score: 1800, correct: 2 },
      { rank: 2, guestUuid: "g2", displayName: "Bee", score: 900, correct: 1 },
    ]);
    expect(sheet!.rows).toEqual([
      [1, "Ann", 1800, 2, 3],
      [2, "Bee", 900, 1, 3],
    ]);
  });
});

describe("wordCloudExportSheets", () => {
  const entry = (name: string, input: string, group: string, createdAt: string) => ({
    $id: name,
    name,
    input,
    group,
    roomId: "R",
    guestId: name,
    createdAt,
  });

  it("labels inputs with their topic, oldest first, and adds saved rounds", () => {
    const sheets = wordCloudExportSheets({
      question: "What slows you down?",
      entries: [
        entry("Bee", "meetings", "g1", "2026-11-30T02:00:00.000Z"),
        entry("Ann", "slow laptop", "", "2026-11-30T01:00:00.000Z"),
      ],
      groups: [{ group: "g1", count: 1, inputs: ["meetings"] }],
      summaries: [{ group: "g1", topic: "Meetings", summary: "Too many meetings" }],
      savedRounds: [
        {
          savedAt: "2026-11-29T10:00:00.000Z",
          question: "Old question",
          groups: [{ group: "x", count: 4, inputs: [] }],
          summaries: [{ group: "x", topic: "Tools", summary: "Need better tools" }],
        },
      ],
    });

    expect(sheets.map((s) => s.name)).toEqual(["Inputs", "Summary", "Saved rounds"]);
    expect(sheets[0]!.rows.map((r) => r.slice(1, 4))).toEqual([
      ["Ann", "slow laptop", ""],
      ["Bee", "meetings", "Meetings"],
    ]);
    expect(sheets[1]!.rows).toEqual([[1, "Meetings", 1, "Too many meetings"]]);
    expect(sheets[2]!.rows[0]!.slice(1)).toEqual(["Old question", 1, "Tools", 4, "Need better tools"]);
  });

  it("has no Saved rounds sheet when nothing was saved", () => {
    const sheets = wordCloudExportSheets({
      question: "",
      entries: [],
      groups: [],
      summaries: [],
      savedRounds: [],
    });
    expect(sheets.map((s) => s.name)).toEqual(["Inputs", "Summary"]);
  });
});

describe("exportFileName", () => {
  it("builds a safe, sortable file name", () => {
    expect(exportFileName("votely", "77KXK5", new Date(2026, 10, 30, 14, 5))).toBe(
      "votely-77KXK5-2026-11-30-1405.xlsx",
    );
    expect(exportFileName("quiz", "", new Date(2026, 0, 2, 3, 4))).toBe("quiz-room-2026-01-02-0304.xlsx");
  });
});
