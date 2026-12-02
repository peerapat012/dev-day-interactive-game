"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  EMPTY_VOTELY_STATE,
  cancelCurrentPresenter,
  endCurrentPresenter,
  endRoundEarly,
  nextAutoPresenter,
  parseVotelyState,
  pauseCurrentPresenter,
  resetVotelyData,
  resumeCurrentPresenter,
  savePresenters,
  startNewRound,
  startPresenter,
  updateWaitingPresenters,
  votesInRound,
  type PresenterDraft,
  type VotelyOrderMode,
  type VotelyState,
} from "@/lib/votelyWorkflow";
import { ensureGuestSession } from "@/services/appwrite/auth";
import { listGuestsByRoom } from "@/services/appwrite/guests";
import { closeRoomSession } from "@/services/appwrite/rooms";
import {
  clearVotes,
  createVotelyRoom,
  deleteVotesForPresenter,
  getVotelyRoomByCode,
  listVotes,
  persistVotelyState,
  subscribeToVotes,
  type HeartVote,
} from "@/services/appwrite/votely";
import { toast } from "@/shared/feedback/toastStore";
import { useVotelyHostStore } from "@/store/votelyHostStore";

const POLL_MS = 4000;
const MAX_BURSTS = 60;
/** Each vote floats a random number of hearts, so the screen does not reveal vote counts. */
const MIN_HEARTS_PER_VOTE = 1;
const MAX_HEARTS_PER_VOTE = 5;

function burstForVote(voteId: string): HeartBurstItem[] {
  const span = MAX_HEARTS_PER_VOTE - MIN_HEARTS_PER_VOTE + 1;
  const count = MIN_HEARTS_PER_VOTE + Math.floor(Math.random() * span);
  return Array.from({ length: count }, (_, i) => ({ id: `${voteId}-${i}` }));
}

export interface HeartBurstItem {
  id: string;
}

function newPresenterId(): string {
  return `p${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}

export function useVotelyHost() {
  const roomId = useVotelyHostStore((s) => s.roomId);
  const roomRowId = useVotelyHostStore((s) => s.roomRowId);

  const [hydrated, setHydrated] = useState(false);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [state, setState] = useState<VotelyState>(EMPTY_VOTELY_STATE);
  const [votes, setVotes] = useState<HeartVote[]>([]);
  const [bursts, setBursts] = useState<HeartBurstItem[]>([]);
  const [guestCount, setGuestCount] = useState(0);
  const seenVoteIds = useRef(new Set<string>());

  useEffect(() => {
    const done = () => setHydrated(true);
    const unsub = useVotelyHostStore.persist.onFinishHydration(done);
    if (useVotelyHostStore.persist.hasHydrated()) done();
    return unsub;
  }, []);

  /** Add votes we have not seen; each new one also floats a heart. */
  const absorbVotes = useCallback((incoming: HeartVote[], animate: boolean) => {
    const fresh = incoming.filter((v) => !seenVoteIds.current.has(v.$id));
    if (fresh.length === 0) return;
    for (const v of fresh) seenVoteIds.current.add(v.$id);
    setVotes((prev) => [...prev, ...fresh]);
    if (animate) {
      setBursts((prev) => [...prev, ...fresh.flatMap((v) => burstForVote(v.$id))].slice(-MAX_BURSTS));
    }
  }, []);

  const removeBurst = useCallback((id: string) => {
    setBursts((prev) => prev.filter((b) => b.id !== id));
  }, []);

  const openRoom = useCallback(async () => {
    const store = useVotelyHostStore.getState();
    let code = store.roomId;
    let rowId = store.roomRowId;
    let loaded = EMPTY_VOTELY_STATE;

    if (code && rowId) {
      const existing = await getVotelyRoomByCode(code);
      if (existing && existing.$id === rowId) {
        loaded = parseVotelyState(existing.gameStateJson);
      } else {
        code = "";
        rowId = "";
      }
    }
    if (!code || !rowId) {
      const room = await createVotelyRoom();
      code = room.roomId;
      rowId = room.$id;
      store.setRoom(code, rowId);
    }

    seenVoteIds.current = new Set();
    setVotes([]);
    setBursts([]);
    setState(loaded);
    absorbVotes(await listVotes(rowId), false);
  }, [absorbVotes]);

  useEffect(() => {
    if (!hydrated) return;
    let cancelled = false;
    void (async () => {
      try {
        await ensureGuestSession();
        await openRoom();
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : "Could not open Votely host");
      } finally {
        if (!cancelled) setReady(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [hydrated, openRoom]);

  /** Realtime for instant hearts; polling catches anything the socket missed. */
  useEffect(() => {
    if (!ready || !roomRowId || !roomId) return;
    let cancelled = false;
    let unsubscribe: (() => void) | undefined;

    void subscribeToVotes(roomRowId, (vote) => absorbVotes([vote], true)).then((r) => {
      if (cancelled) r.unsubscribe();
      else unsubscribe = r.unsubscribe;
    });

    async function poll() {
      try {
        const [allVotes, guests] = await Promise.all([
          listVotes(roomRowId),
          listGuestsByRoom(roomId),
        ]);
        if (cancelled) return;
        absorbVotes(allVotes, true);
        setGuestCount(guests.length);
      } catch {
        /* transient network; retry next tick */
      }
    }
    void poll();
    const timer = window.setInterval(() => void poll(), POLL_MS);

    return () => {
      cancelled = true;
      unsubscribe?.();
      window.clearInterval(timer);
    };
  }, [absorbVotes, ready, roomId, roomRowId]);

  const commit = useCallback(
    async (next: VotelyState) => {
      const rowId = useVotelyHostStore.getState().roomRowId;
      if (!rowId) return false;
      const previous = state;
      setState(next);
      setBusy(true);
      try {
        await persistVotelyState(rowId, next);
        return true;
      } catch (err) {
        setState(previous);
        toast.error(err instanceof Error ? err.message : "Could not save. Try again.");
        return false;
      } finally {
        setBusy(false);
      }
    },
    [state],
  );

  const run = useCallback(
    (build: () => VotelyState) => {
      try {
        void commit(build());
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Something went wrong.");
      }
    },
    [commit],
  );

  const actions = {
    savePresenters: (drafts: PresenterDraft[]) =>
      run(() => savePresenters(state, drafts, newPresenterId)),
    editPresenters: () => run(() => ({ ...state, phase: "setup" })),
    updateWaiting: (drafts: PresenterDraft[]) =>
      run(() => updateWaitingPresenters(state, drafts, newPresenterId)),
    setOrderMode: (orderMode: VotelyOrderMode) => run(() => ({ ...state, orderMode })),
    start: (presenterId: string) => run(() => startPresenter(state, presenterId, Date.now())),
    startNext: () =>
      run(() => {
        const next = nextAutoPresenter(state);
        if (!next) throw new Error("Everyone has presented.");
        return startPresenter(state, next.id, Date.now());
      }),
    endCurrent: () => run(() => endCurrentPresenter(state, Date.now())),
    endRound: () => run(() => endRoundEarly(state)),
    pause: () => run(() => pauseCurrentPresenter(state, Date.now())),
    resume: () => run(() => resumeCurrentPresenter(state, Date.now())),
  };

  /** Save the new state first, then free the cancelled turn's hearts so guests can vote again. */
  const cancelCurrent = useCallback(async () => {
    const rowId = useVotelyHostStore.getState().roomRowId;
    const cancelledId = state.currentPresenterId;
    if (!rowId || !cancelledId) return;
    let next: VotelyState;
    try {
      next = cancelCurrentPresenter(state, newPresenterId);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not cancel this turn.");
      return;
    }
    if (!(await commit(next))) return;
    await deleteVotesForPresenter(rowId, cancelledId).catch((err) => {
      console.warn("[votely] delete cancelled hearts failed:", err);
      toast.error("Turn cancelled, but some hearts were not removed. Guests may not be able to vote.");
    });
  }, [commit, state]);

  /**
   * Save the new state first so history survives a failed cleanup. Old vote rows do
   * not count afterwards (new presenter ids), so deleting them is best effort.
   */
  const replaceRound = useCallback(async (build: () => VotelyState, failMessage: string) => {
    const rowId = useVotelyHostStore.getState().roomRowId;
    if (!rowId) return;
    let next: VotelyState;
    try {
      next = build();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : failMessage);
      return;
    }
    setBusy(true);
    try {
      await persistVotelyState(rowId, next);
      setState(next);
      setVotes([]);
      setBursts([]);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : `${failMessage} Try again.`);
      return;
    } finally {
      setBusy(false);
    }
    await clearVotes(rowId).catch((err) => console.warn("[votely] clear old hearts failed:", err));
  }, []);

  const newRound = useCallback(
    () =>
      replaceRound(
        () => startNewRound(state, votes, Date.now(), newPresenterId),
        "Could not start a new round.",
      ),
    [replaceRound, state, votes],
  );

  const clearData = useCallback(
    () => replaceRound(() => resetVotelyData(state, newPresenterId), "Could not clear room data."),
    [replaceRound, state],
  );

  const closeRoom = useCallback(async () => {
    setBusy(true);
    try {
      const rowId = useVotelyHostStore.getState().roomRowId;
      if (rowId) {
        await clearVotes(rowId).catch((err) => console.warn("[votely] clear votes failed:", err));
        await closeRoomSession(rowId);
      }
    } finally {
      useVotelyHostStore.getState().clearRoom();
      setBusy(false);
    }
  }, []);

  return {
    ready,
    error,
    busy,
    roomId,
    roomRowId,
    state,
    votes: votesInRound(votes, state),
    bursts,
    removeBurst,
    guestCount,
    actions: { ...actions, cancelCurrent },
    newRound,
    clearData,
    closeRoom,
  };
}

export type VotelyHost = ReturnType<typeof useVotelyHost>;
