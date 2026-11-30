/**
 * Votely rules with no React and no Appwrite (ADR 0027). Host and guest hooks
 * call these; the heart quota is checked on the guest's device (ADR 0037).
 */

export const HEART_QUOTA = 10;

export type VotelyPhase = "setup" | "lobby" | "presenting" | "between" | "finished";
export type VotelyOrderMode = "auto" | "manual";

export interface Presenter {
  id: string;
  order: number;
  name: string;
  idea: string;
  startedAtMs: number | null;
  endedAtMs: number | null;
}

export interface VotelyState {
  phase: VotelyPhase;
  orderMode: VotelyOrderMode;
  presenters: Presenter[];
  currentPresenterId: string | null;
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
    };
  } catch {
    return EMPTY_VOTELY_STATE;
  }
}

export function sortPresenters(presenters: Presenter[]): Presenter[] {
  return [...presenters].sort((a, b) => a.order - b.order);
}

/** Drafts with an empty name are dropped; ids are stable per save. */
export function savePresenters(
  state: VotelyState,
  drafts: PresenterDraft[],
  makeId: () => string,
): VotelyState {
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
