/**
 * Votely rules with no React and no Appwrite (ADR 0027). Host and guest hooks
 * call these; the heart quota is checked on the guest's device (ADR 0037).
 */

export const HEART_QUOTA = 10;

export type VotelyPhase = "setup" | "lobby" | "presenting" | "paused" | "between" | "finished";
export type VotelyOrderMode = "auto" | "manual";

export interface Presenter {
  id: string;
  order: number;
  name: string;
  idea: string;
  startedAtMs: number | null;
  endedAtMs: number | null;
}

export interface RoundResult {
  name: string;
  idea: string;
  order: number;
  hearts: number;
  rank: number;
  /** Null when the presenter never went on stage that round. */
  durationMs: number | null;
}

export interface VotelyRound {
  round: number;
  endedAtMs: number;
  results: RoundResult[];
}

export interface VotelyState {
  phase: VotelyPhase;
  orderMode: VotelyOrderMode;
  presenters: Presenter[];
  currentPresenterId: string | null;
  /** Time the current presenter had used when the host paused. Null unless paused. */
  pausedElapsedMs: number | null;
  /** Starts at 1. Vote row ids include it, so seq numbers restart each round. */
  round: number;
  history: VotelyRound[];
}

export interface PresenterDraft {
  order: number;
  name: string;
  idea: string;
}

export interface VoteLike {
  presenterId: string;
}

export interface ScoreRow {
  presenter: Presenter;
  hearts: number;
  rank: number;
}

export type VoteCheck =
  | { ok: true; seq: number }
  | { ok: false; reason: "not_presenting" | "wrong_presenter" | "quota_used" };

export const VOTE_REJECT_MESSAGES = {
  not_presenting: "Nobody is presenting right now.",
  wrong_presenter: "This presenter is no longer on stage.",
  quota_used: "You have used all your hearts.",
} as const;

export const EMPTY_VOTELY_STATE: VotelyState = {
  phase: "setup",
  orderMode: "auto",
  presenters: [],
  currentPresenterId: null,
  pausedElapsedMs: null,
  round: 1,
  history: [],
};

export function parseVotelyState(raw: string | null | undefined): VotelyState {
  if (!raw) return EMPTY_VOTELY_STATE;
  try {
    const parsed = JSON.parse(raw) as Partial<VotelyState>;
    if (!parsed || !Array.isArray(parsed.presenters) || typeof parsed.phase !== "string") {
      return EMPTY_VOTELY_STATE;
    }
    return {
      phase: parsed.phase,
      orderMode: parsed.orderMode === "manual" ? "manual" : "auto",
      presenters: parsed.presenters,
      currentPresenterId: parsed.currentPresenterId ?? null,
      pausedElapsedMs: typeof parsed.pausedElapsedMs === "number" ? parsed.pausedElapsedMs : null,
      round: typeof parsed.round === "number" && parsed.round >= 1 ? parsed.round : 1,
      history: Array.isArray(parsed.history) ? parsed.history : [],
    };
  } catch {
    return EMPTY_VOTELY_STATE;
  }
}

export function sortPresenters(presenters: Presenter[]): Presenter[] {
  return [...presenters].sort((a, b) => a.order - b.order);
}

/** Order numbers used by more than one named draft. Unnamed rows are ignored, since save drops them. */
export function duplicateOrders(drafts: PresenterDraft[]): Set<number> {
  const seen = new Set<number>();
  const dupes = new Set<number>();
  for (const d of drafts) {
    if (!d.name.trim()) continue;
    if (seen.has(d.order)) dupes.add(d.order);
    seen.add(d.order);
  }
  return dupes;
}

/** Drafts with an empty name are dropped; ids are stable per save. */
export function savePresenters(
  state: VotelyState,
  drafts: PresenterDraft[],
  makeId: () => string,
): VotelyState {
  const dupes = duplicateOrders(drafts);
  if (dupes.size > 0) {
    throw new Error(`Each presenter needs a different order. Used more than once: ${[...dupes].join(", ")}.`);
  }
  const presenters = drafts
    .map((d) => ({ ...d, name: d.name.trim(), idea: d.idea.trim() }))
    .filter((d) => d.name.length > 0)
    .map<Presenter>((d) => ({
      id: makeId(),
      order: d.order,
      name: d.name,
      idea: d.idea,
      startedAtMs: null,
      endedAtMs: null,
    }));
  if (presenters.length === 0) {
    throw new Error("Add at least one presenter with a name.");
  }
  return {
    ...state,
    phase: "lobby",
    presenters: sortPresenters(presenters),
    currentPresenterId: null,
  };
}

/**
 * Between turns: replace only the presenters who have not gone on stage.
 * Finished presenters keep their ids, times and hearts. An empty list ends the round.
 */
export function updateWaitingPresenters(
  state: VotelyState,
  drafts: PresenterDraft[],
  makeId: () => string,
): VotelyState {
  if (state.phase !== "between") {
    throw new Error("You can edit the waiting list between turns.");
  }
  const kept = state.presenters.filter((p) => p.startedAtMs !== null);
  const named = drafts
    .map((d) => ({ ...d, name: d.name.trim(), idea: d.idea.trim() }))
    .filter((d) => d.name.length > 0);
  const dupes = duplicateOrders([
    ...kept.map((p) => ({ order: p.order, name: p.name, idea: p.idea })),
    ...named,
  ]);
  if (dupes.size > 0) {
    throw new Error(`Each presenter needs a different order. Used more than once: ${[...dupes].join(", ")}.`);
  }
  const waiting = named.map<Presenter>((d) => ({
    id: makeId(),
    order: d.order,
    name: d.name,
    idea: d.idea,
    startedAtMs: null,
    endedAtMs: null,
  }));
  return {
    ...state,
    phase: waiting.length === 0 ? "finished" : "between",
    presenters: sortPresenters([...kept, ...waiting]),
  };
}

export function waitingPresenters(state: VotelyState): Presenter[] {
  return sortPresenters(state.presenters).filter((p) => p.startedAtMs === null);
}

export function nextAutoPresenter(state: VotelyState): Presenter | null {
  return waitingPresenters(state)[0] ?? null;
}

export function currentPresenter(state: VotelyState): Presenter | null {
  return state.presenters.find((p) => p.id === state.currentPresenterId) ?? null;
}

export function startPresenter(
  state: VotelyState,
  presenterId: string,
  nowMs: number,
): VotelyState {
  if (state.phase !== "lobby" && state.phase !== "between") {
    throw new Error("Finish the current presenter first.");
  }
  const target = state.presenters.find((p) => p.id === presenterId);
  if (!target || target.startedAtMs !== null) {
    throw new Error("This presenter has already presented.");
  }
  return {
    ...state,
    phase: "presenting",
    currentPresenterId: presenterId,
    presenters: state.presenters.map((p) =>
      p.id === presenterId ? { ...p, startedAtMs: nowMs, endedAtMs: null } : p,
    ),
  };
}

/** Freeze the live turn. Guests cannot vote and the host can open the lobby QR. */
export function pauseCurrentPresenter(state: VotelyState, nowMs: number): VotelyState {
  const current = currentPresenter(state);
  if (state.phase !== "presenting" || !current) {
    throw new Error("Nobody is presenting right now.");
  }
  return { ...state, phase: "paused", pausedElapsedMs: presentingDurationMs(current, nowMs) };
}

/** Continue the paused turn with the time it had already used. */
export function resumeCurrentPresenter(state: VotelyState, nowMs: number): VotelyState {
  const current = currentPresenter(state);
  if (state.phase !== "paused" || !current) {
    throw new Error("Nothing is paused.");
  }
  const elapsed = state.pausedElapsedMs ?? 0;
  return {
    ...state,
    phase: "presenting",
    pausedElapsedMs: null,
    presenters: state.presenters.map((p) =>
      p.id === current.id ? { ...p, startedAtMs: nowMs - elapsed, endedAtMs: null } : p,
    ),
  };
}

/**
 * Drop the live or paused turn as if it never happened. The presenter gets a new id,
 * so hearts already given stop counting and guests get them back.
 */
export function cancelCurrentPresenter(
  state: VotelyState,
  makeId: () => string,
): VotelyState {
  const current = currentPresenter(state);
  if ((state.phase !== "presenting" && state.phase !== "paused") || !current) {
    throw new Error("Nobody is presenting right now.");
  }
  const presenters = state.presenters.map((p) =>
    p.id === current.id ? { ...p, id: makeId(), startedAtMs: null, endedAtMs: null } : p,
  );
  const anyoneDone = presenters.some((p) => p.startedAtMs !== null);
  return {
    ...state,
    phase: anyoneDone ? "between" : "lobby",
    currentPresenterId: null,
    pausedElapsedMs: null,
    presenters,
  };
}

/** Between turns: close the round now. Anyone still waiting stays unpresented in the results. */
export function endRoundEarly(state: VotelyState): VotelyState {
  if (state.phase !== "between") {
    throw new Error("You can end the round between turns.");
  }
  return { ...state, phase: "finished" };
}

export function endCurrentPresenter(state: VotelyState, nowMs: number): VotelyState {
  if (state.phase !== "presenting" || !state.currentPresenterId) return state;
  const presenters = state.presenters.map((p) =>
    p.id === state.currentPresenterId ? { ...p, endedAtMs: nowMs } : p,
  );
  const allDone = presenters.every((p) => p.endedAtMs !== null);
  return {
    ...state,
    presenters,
    phase: allDone ? "finished" : "between",
  };
}

export function presentingDurationMs(presenter: Presenter, nowMs: number): number {
  if (presenter.startedAtMs === null) return 0;
  const end = presenter.endedAtMs ?? nowMs;
  return Math.max(0, end - presenter.startedAtMs);
}

export function formatDuration(ms: number): string {
  const totalSeconds = Math.floor(ms / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

export function countHeartsByPresenter(votes: VoteLike[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const vote of votes) {
    counts.set(vote.presenterId, (counts.get(vote.presenterId) ?? 0) + 1);
  }
  return counts;
}

/** Highest first; ties share a rank and keep presentation order. */
export function buildScoreboard(presenters: Presenter[], votes: VoteLike[]): ScoreRow[] {
  const counts = countHeartsByPresenter(votes);
  const rows = sortPresenters(presenters)
    .map((presenter) => ({ presenter, hearts: counts.get(presenter.id) ?? 0 }))
    .sort((a, b) => b.hearts - a.hearts);

  let rank = 0;
  let lastHearts = -1;
  return rows.map((row, index) => {
    if (row.hearts !== lastHearts) {
      rank = index + 1;
      lastHearts = row.hearts;
    }
    return { ...row, rank };
  });
}

/**
 * Identity of one heart for dedupe. The row id alone is not enough: it comes from
 * (round, voter, seq), so a heart given again after a cancelled turn reuses the same id.
 */
export function voteKey(vote: { $id: string; presenterId: string }): string {
  return `${vote.$id}:${vote.presenterId}`;
}

/** Votes cast for this round's presenters. Older rounds use other presenter ids. */
export function votesInRound<T extends VoteLike>(votes: T[], state: VotelyState): T[] {
  const ids = new Set(state.presenters.map((p) => p.id));
  return votes.filter((v) => ids.has(v.presenterId));
}

/** Same people, nobody has presented yet. New ids keep old hearts from counting. */
function freshPresenters(presenters: Presenter[], makeId: () => string): Presenter[] {
  return presenters.map((p) => ({ ...p, id: makeId(), startedAtMs: null, endedAtMs: null }));
}

/**
 * Save this round's results to history and reset the same presenters for a new
 * round. New presenter ids keep old hearts out of the new round's counts and quota.
 */
export function startNewRound(
  state: VotelyState,
  votes: VoteLike[],
  nowMs: number,
  makeId: () => string,
): VotelyState {
  if (state.phase !== "between" && state.phase !== "finished") {
    throw new Error("End the current turn before starting a new round.");
  }
  return {
    ...state,
    phase: "lobby",
    currentPresenterId: null,
    round: state.round + 1,
    history: [...state.history, roundSnapshot(state, votes, nowMs)],
    presenters: freshPresenters(state.presenters, makeId),
  };
}

/** The live round's results, ranked by hearts. A live presenter's time runs to `nowMs`. */
export function roundSnapshot(state: VotelyState, votes: VoteLike[], nowMs: number): VotelyRound {
  const results = buildScoreboard(state.presenters, votes).map<RoundResult>((row) => ({
    name: row.presenter.name,
    idea: row.presenter.idea,
    order: row.presenter.order,
    hearts: row.hearts,
    rank: row.rank,
    durationMs:
      row.presenter.startedAtMs === null ? null : presentingDurationMs(row.presenter, nowMs),
  }));
  return { round: state.round, endedAtMs: nowMs, results };
}

/** History plus the live round when anyone has presented in it. */
export function allRounds(state: VotelyState, votes: VoteLike[], nowMs: number): VotelyRound[] {
  const started = state.presenters.some((p) => p.startedAtMs !== null);
  return started ? [...state.history, roundSnapshot(state, votes, nowMs)] : state.history;
}

/** Drop every round's hearts and history but keep the presenter list, back at round 1. */
export function resetVotelyData(state: VotelyState, makeId: () => string): VotelyState {
  if (state.phase === "presenting" || state.phase === "paused") {
    throw new Error("End the current turn before clearing room data.");
  }
  return {
    ...state,
    phase: state.presenters.length > 0 ? "lobby" : "setup",
    currentPresenterId: null,
    round: 1,
    history: [],
    presenters: freshPresenters(state.presenters, makeId),
  };
}

export function remainingHearts(usedHearts: number): number {
  return Math.max(0, HEART_QUOTA - usedHearts);
}

export function checkVote(
  state: VotelyState,
  presenterId: string,
  usedHearts: number,
): VoteCheck {
  if (state.phase !== "presenting" || !state.currentPresenterId) {
    return { ok: false, reason: "not_presenting" };
  }
  if (state.currentPresenterId !== presenterId) {
    return { ok: false, reason: "wrong_presenter" };
  }
  if (usedHearts >= HEART_QUOTA) {
    return { ok: false, reason: "quota_used" };
  }
  return { ok: true, seq: usedHearts + 1 };
}
