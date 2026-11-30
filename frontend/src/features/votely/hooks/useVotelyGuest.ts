"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  EMPTY_VOTELY_STATE,
  HEART_QUOTA,
  currentPresenter,
  parseVotelyState,
  remainingHearts,
  votesInRound,
  type VotelyState,
} from "@/lib/votelyWorkflow";
import { getRoomByCode } from "@/services/appwrite/rooms";
import {
  getMyUserId,
  listVotes,
  sendHeart,
  subscribeToVotelyState,
} from "@/services/appwrite/votely";
import { useRoomStore } from "@/store/roomStore";

const POLL_MS = 4000;

export function useVotelyGuest() {
  const roomCode = useRoomStore((s) => s.roomId);
  const roomRowId = useRoomStore((s) => s.roomRowId);

  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [state, setState] = useState<VotelyState>(EMPTY_VOTELY_STATE);
  /** Server truth, plus taps still in flight, so the counter never jumps back. */
  const [confirmedRemaining, setConfirmedRemaining] = useState(HEART_QUOTA);
  const [pending, setPending] = useState(0);
  const remaining = Math.max(0, confirmedRemaining - pending);
  const [sendError, setSendError] = useState<string | null>(null);
  const queue = useRef<Promise<void>>(Promise.resolve());
  const stateRef = useRef(state);
  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  useEffect(() => {
    if (!roomCode || !roomRowId) return;
    let cancelled = false;
    let unsubscribe: (() => void) | undefined;

    async function refreshState() {
      const room = await getRoomByCode(roomCode);
      if (!cancelled && room) setState(parseVotelyState(room.gameStateJson));
    }

    void (async () => {
      try {
        await refreshState();
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : "Could not open Votely");
      } finally {
        if (!cancelled) setReady(true);
      }
    })();

    void subscribeToVotelyState(roomRowId, (next) => {
      if (!cancelled) setState(next);
    }).then((r) => {
      if (cancelled) r.unsubscribe();
      else unsubscribe = r.unsubscribe;
    });

    const timer = window.setInterval(() => {
      void refreshState().catch(() => undefined);
    }, POLL_MS);

    return () => {
      cancelled = true;
      unsubscribe?.();
      window.clearInterval(timer);
    };
  }, [roomCode, roomRowId]);

  /** Hearts reset each round, so recount whenever the round or its presenters change. */
  const presenterKey = state.presenters.map((p) => p.id).join(",");
  useEffect(() => {
    if (!roomRowId || !presenterKey) return;
    let cancelled = false;
    const roundState = stateRef.current;
    void (async () => {
      try {
        const mine = await listVotes(roomRowId, await getMyUserId());
        if (!cancelled) setConfirmedRemaining(remainingHearts(votesInRound(mine, roundState).length));
      } catch (err) {
        console.warn("[votely] could not load your hearts:", err);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [roomRowId, state.round, presenterKey]);

  const presenter = currentPresenter(state);
  const canVote = state.phase === "presenting" && Boolean(presenter) && remaining > 0;

  /** Optimistic: the heart leaves now; taps are sent one at a time to keep order. */
  const tapHeart = useCallback(() => {
    if (!canVote || !presenter) return false;
    setPending((n) => n + 1);
    setSendError(null);
    const presenterId = presenter.id;
    queue.current = queue.current.then(async () => {
      try {
        const result = await sendHeart(roomRowId, presenterId, stateRef.current);
        if (result.ok) setConfirmedRemaining(result.remaining);
        else {
          setSendError(result.error);
          if (result.remaining !== null) setConfirmedRemaining(result.remaining);
        }
      } catch (err) {
        console.error("[votely] send heart failed:", err);
        const detail = err instanceof Error && err.message ? err.message : "Unknown error";
        setSendError(`Your heart was not sent: ${detail}`);
      } finally {
        setPending((n) => Math.max(0, n - 1));
      }
    });
    return true;
  }, [canVote, presenter, roomRowId]);

  return { ready, error, state, presenter, remaining, canVote, tapHeart, sendError };
}
