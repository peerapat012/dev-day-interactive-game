import { describe, expect, it } from "vitest";
import {
  EMPTY_VOTELY_STATE,
  HEART_QUOTA,
  buildScoreboard,
  cancelCurrentPresenter,
  checkVote,
  pauseCurrentPresenter,
  resumeCurrentPresenter,
  duplicateOrders,
  endCurrentPresenter,
  endRoundEarly,
  formatDuration,
  nextAutoPresenter,
  parseVotelyState,
  presentingDurationMs,
  resetVotelyData,
  savePresenters,
  startNewRound,
  startPresenter,
  updateWaitingPresenters,
  voteKey,
  votesInRound,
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

  it("rejects two named presenters with the same order, ignoring empty rows", () => {
    const drafts = [
      { order: 1, name: "Ann", idea: "" },
      { order: 1, name: "Bee", idea: "" },
      { order: 2, name: "", idea: "" },
      { order: 2, name: "Cat", idea: "" },
    ];
    expect([...duplicateOrders(drafts)]).toEqual([1]);
    expect(() => savePresenters(EMPTY_VOTELY_STATE, drafts, idMaker())).toThrow(/different order/);
  });
});

describe("startNewRound", () => {
  it("saves results to history and resets the same presenters with new ids", () => {
    const makeId = idMaker();
    let state = savePresenters(
      EMPTY_VOTELY_STATE,
      [
        { order: 1, name: "Ann", idea: "A" },
        { order: 2, name: "Bee", idea: "B" },
      ],
      makeId,
    );
    const [ann, bee] = state.presenters;
    state = startPresenter(state, ann!.id, 0);
    state = endCurrentPresenter(state, 5_000);
    const votes = [{ presenterId: ann!.id }, { presenterId: ann!.id }];

    const next = startNewRound(state, votes, 9_000, makeId);

    expect(next.phase).toBe("lobby");
    expect(next.round).toBe(2);
    expect(next.history).toEqual([
      {
        round: 1,
        endedAtMs: 9_000,
        results: [
          { name: "Ann", idea: "A", order: 1, hearts: 2, rank: 1, durationMs: 5_000 },
          { name: "Bee", idea: "B", order: 2, hearts: 0, rank: 2, durationMs: null },
        ],
      },
    ]);
    expect(next.presenters.map((p) => p.name)).toEqual(["Ann", "Bee"]);
    expect(next.presenters.every((p) => p.startedAtMs === null)).toBe(true);
    expect(next.presenters.map((p) => p.id)).not.toContain(ann!.id);
    expect(votesInRound(votes, next)).toEqual([]);
    expect(votesInRound([{ presenterId: bee!.id }], state)).toHaveLength(1);
  });

  it("clear data drops history and goes back to round 1 with the same people", () => {
    let state = lobbyWithThree();
    for (const p of [...state.presenters]) {
      state = startPresenter(state, p.id, 0);
      state = endCurrentPresenter(state, 1);
    }
    state = startNewRound(state, [], 2, idMaker());
    const cleared = resetVotelyData(state, idMaker());
    expect(cleared.round).toBe(1);
    expect(cleared.history).toEqual([]);
    expect(cleared.phase).toBe("lobby");
    expect(cleared.presenters.map((p) => p.name)).toEqual(["Ann", "Bee", "Cat"]);
  });

  it("refuses while someone is presenting", () => {
    let state = lobbyWithThree();
    state = startPresenter(state, state.presenters[0]!.id, 0);
    expect(() => startNewRound(state, [], 1, idMaker())).toThrow();
  });
});

describe("updateWaitingPresenters", () => {
  function afterFirstTurn(): VotelyState {
    let state = lobbyWithThree();
    state = startPresenter(state, state.presenters[0]!.id, 1000);
    return endCurrentPresenter(state, 2000);
  }

  it("keeps finished presenters and replaces the waiting ones", () => {
    const state = afterFirstTurn();
    const ann = state.presenters[0]!;
    const next = updateWaitingPresenters(
      state,
      [
        { order: 2, name: "Bee2", idea: "edited" },
        { order: 4, name: "Dan", idea: "new" },
      ],
      idMaker(),
    );
    expect(next.phase).toBe("between");
    expect(next.presenters[0]).toEqual(ann);
    expect(next.presenters.map((p) => p.name)).toEqual(["Ann", "Bee2", "Dan"]);
  });

  it("goes to finished when nobody is left waiting", () => {
    const next = updateWaitingPresenters(afterFirstTurn(), [], idMaker());
    expect(next.phase).toBe("finished");
    expect(next.presenters).toHaveLength(1);
  });

  it("rejects an order already used by a finished presenter", () => {
    expect(() =>
      updateWaitingPresenters(afterFirstTurn(), [{ order: 1, name: "Eve", idea: "" }], idMaker()),
    ).toThrow(/different order/);
  });

  it("only works between turns", () => {
    expect(() => updateWaitingPresenters(lobbyWithThree(), [], idMaker())).toThrow();
  });
});

describe("voteKey", () => {
  it("differs when the same row id is reused for a new presenter id", () => {
    expect(voteKey({ $id: "v1", presenterId: "p1" })).not.toBe(voteKey({ $id: "v1", presenterId: "p2" }));
    expect(voteKey({ $id: "v1", presenterId: "p1" })).toBe(voteKey({ $id: "v1", presenterId: "p1" }));
  });
});

describe("endRoundEarly", () => {
  it("finishes the round with people still waiting, who stay unpresented", () => {
    let state = lobbyWithThree();
    state = startPresenter(state, state.presenters[0]!.id, 1000);
    state = endCurrentPresenter(state, 2000);
    const finished = endRoundEarly(state);
    expect(finished.phase).toBe("finished");
    const rows = buildScoreboard(finished.presenters, []);
    expect(rows).toHaveLength(3);
    const next = startNewRound(finished, [], 3000, idMaker());
    expect(next.phase).toBe("lobby");
    expect(next.history[0]?.results.filter((r) => r.durationMs === null)).toHaveLength(2);
  });

  it("only works between turns", () => {
    expect(() => endRoundEarly(lobbyWithThree())).toThrow();
  });
});

describe("pause, resume and cancel", () => {
  function live(): VotelyState {
    const state = lobbyWithThree();
    return startPresenter(state, state.presenters[0]!.id, 10_000);
  }

  it("pause freezes the time and resume continues from it", () => {
    const paused = pauseCurrentPresenter(live(), 40_000);
    expect(paused.phase).toBe("paused");
    expect(paused.pausedElapsedMs).toBe(30_000);
    const resumed = resumeCurrentPresenter(paused, 100_000);
    expect(resumed.phase).toBe("presenting");
    expect(resumed.pausedElapsedMs).toBeNull();
    expect(presentingDurationMs(resumed.presenters[0]!, 110_000)).toBe(40_000);
  });

  it("guests cannot vote while paused", () => {
    const paused = pauseCurrentPresenter(live(), 40_000);
    expect(checkVote(paused, paused.currentPresenterId!, 0)).toEqual({
      ok: false,
      reason: "not_presenting",
    });
  });

  it("cancel from the first turn returns to the lobby with a fresh id", () => {
    const state = live();
    const oldId = state.currentPresenterId!;
    const next = cancelCurrentPresenter(pauseCurrentPresenter(state, 20_000), idMaker());
    expect(next.phase).toBe("lobby");
    expect(next.currentPresenterId).toBeNull();
    const ann = next.presenters.find((p) => p.name === "Ann")!;
    expect(ann.id).not.toBe(oldId);
    expect(ann.startedAtMs).toBeNull();
  });

  it("cancel after an earlier turn returns to between", () => {
    let state = endCurrentPresenter(live(), 20_000);
    state = startPresenter(state, state.presenters[1]!.id, 30_000);
    expect(cancelCurrentPresenter(state, idMaker()).phase).toBe("between");
  });

  it("rejects pause, resume and cancel at the wrong time", () => {
    expect(() => pauseCurrentPresenter(lobbyWithThree(), 0)).toThrow();
    expect(() => resumeCurrentPresenter(live(), 0)).toThrow();
    expect(() => cancelCurrentPresenter(lobbyWithThree(), idMaker())).toThrow();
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
