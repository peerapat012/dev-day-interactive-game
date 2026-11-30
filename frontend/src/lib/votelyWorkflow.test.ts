import { describe, expect, it } from "vitest";
import {
  EMPTY_VOTELY_STATE,
  HEART_QUOTA,
  buildScoreboard,
  checkVote,
  endCurrentPresenter,
  formatDuration,
  nextAutoPresenter,
  parseVotelyState,
  presentingDurationMs,
  savePresenters,
  startPresenter,
  type VotelyState,
} from "@/lib/votelyWorkflow";

function idMaker() {
  let n = 0;
  return () => `p${++n}`;
}

function lobbyWithThree(): VotelyState {
  return savePresenters(
    EMPTY_VOTELY_STATE,
    [
      { order: 2, name: "Bee", idea: "B" },
      { order: 1, name: "Ann", idea: "A" },
      { order: 3, name: "Cat", idea: "C" },
    ],
    idMaker(),
  );
}

describe("savePresenters", () => {
  it("sorts by order, trims, drops empty names and opens the lobby", () => {
    const state = savePresenters(
      EMPTY_VOTELY_STATE,
      [
        { order: 2, name: "  Bee ", idea: " x " },
        { order: 1, name: "Ann", idea: "" },
        { order: 3, name: "   ", idea: "skip" },
      ],
      idMaker(),
    );
    expect(state.phase).toBe("lobby");
    expect(state.presenters.map((p) => p.name)).toEqual(["Ann", "Bee"]);
    expect(state.presenters[1]?.idea).toBe("x");
  });

  it("rejects an empty list", () => {
    expect(() => savePresenters(EMPTY_VOTELY_STATE, [], idMaker())).toThrow();
  });
});

describe("presenting turns", () => {
  it("auto order picks the lowest order not yet started", () => {
    let state = lobbyWithThree();
    expect(nextAutoPresenter(state)?.name).toBe("Ann");
    state = startPresenter(state, nextAutoPresenter(state)!.id, 1000);
    state = endCurrentPresenter(state, 2000);
    expect(nextAutoPresenter(state)?.name).toBe("Bee");
  });

  it("manual order can start anyone who has not presented", () => {
    let state = lobbyWithThree();
    const cat = state.presenters.find((p) => p.name === "Cat")!;
    state = startPresenter(state, cat.id, 1000);
    expect(state.phase).toBe("presenting");
    expect(state.currentPresenterId).toBe(cat.id);
  });

  it("cannot start while someone is presenting or start someone twice", () => {
    let state = lobbyWithThree();
    const [ann, bee] = state.presenters;
    state = startPresenter(state, ann!.id, 1000);
    expect(() => startPresenter(state, bee!.id, 1500)).toThrow();
    state = endCurrentPresenter(state, 2000);
    expect(() => startPresenter(state, ann!.id, 2500)).toThrow();
  });

  it("finishes after the last presenter ends", () => {
    let state = lobbyWithThree();
    for (const p of [...state.presenters]) {
      state = startPresenter(state, p.id, 0);
      state = endCurrentPresenter(state, 1);
    }
    expect(state.phase).toBe("finished");
  });

  it("measures time from start to end, or to now while live", () => {
    let state = lobbyWithThree();
    const id = state.presenters[0]!.id;
    state = startPresenter(state, id, 10_000);
    expect(presentingDurationMs(state.presenters[0]!, 75_000)).toBe(65_000);
    state = endCurrentPresenter(state, 40_000);
    expect(presentingDurationMs(state.presenters[0]!, 99_000)).toBe(30_000);
    expect(formatDuration(65_000)).toBe("01:05");
  });
});

describe("checkVote", () => {
  it("allows votes only for the live presenter, within the quota", () => {
    let state = lobbyWithThree();
    const [ann, bee] = state.presenters;
    expect(checkVote(state, ann!.id, 0)).toEqual({ ok: false, reason: "not_presenting" });
    state = startPresenter(state, ann!.id, 0);
    expect(checkVote(state, bee!.id, 0)).toEqual({ ok: false, reason: "wrong_presenter" });
    expect(checkVote(state, ann!.id, 3)).toEqual({ ok: true, seq: 4 });
    expect(checkVote(state, ann!.id, HEART_QUOTA)).toEqual({ ok: false, reason: "quota_used" });
  });
});

describe("buildScoreboard", () => {
  it("ranks by hearts with shared ranks for ties", () => {
    const state = lobbyWithThree();
    const [ann, bee, cat] = state.presenters;
    const votes = [
      { presenterId: bee!.id },
      { presenterId: bee!.id },
      { presenterId: ann!.id },
      { presenterId: cat!.id },
    ];
    const board = buildScoreboard(state.presenters, votes);
    expect(board.map((r) => [r.presenter.name, r.hearts, r.rank])).toEqual([
      ["Bee", 2, 1],
      ["Ann", 1, 2],
      ["Cat", 1, 2],
    ]);
  });
});

describe("parseVotelyState", () => {
  it("falls back to the empty state on bad input", () => {
    expect(parseVotelyState("")).toEqual(EMPTY_VOTELY_STATE);
    expect(parseVotelyState("{oops")).toEqual(EMPTY_VOTELY_STATE);
  });
});
