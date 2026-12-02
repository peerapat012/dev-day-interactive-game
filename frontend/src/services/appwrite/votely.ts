import {
  AppwriteException,
  Channel,
  Query,
  Realtime,
  TablesDB,
  type RealtimeSubscription,
} from "appwrite";
import { APPWRITE } from "@/lib/constants";
import {
  VOTE_REJECT_MESSAGES,
  checkVote,
  parseVotelyState,
  remainingHearts,
  votesInRound,
  type VotelyState,
} from "@/lib/votelyWorkflow";
import { getAppwriteClient } from "@/services/appwrite/client";
import { ensureGuestSession, getAccount } from "@/services/appwrite/auth";
import { createRoomWithMode, getRoomByCode } from "@/services/appwrite/rooms";
import type { Room } from "@/types/room";

export interface HeartVote {
  $id: string;
  roomRowId: string;
  presenterId: string;
  guestId: string;
  createdAt: string;
}

export type SubscribeResult = { connected: boolean; unsubscribe: () => void };

const NOT_CONNECTED: SubscribeResult = { connected: false, unsubscribe: () => undefined };
const VOTES_PAGE = 1000;

let realtimeService: Realtime | null = null;

function getRealtime(): Realtime {
  if (!realtimeService) realtimeService = new Realtime(getAppwriteClient());
  return realtimeService;
}

function getTablesDB(): TablesDB {
  return new TablesDB(getAppwriteClient());
}

function mapVote(row: Record<string, unknown>): HeartVote | null {
  if (typeof row.$id !== "string") return null;
  return {
    $id: row.$id,
    roomRowId: (row.roomId as string) ?? "",
    presenterId: (row.presenterId as string) ?? "",
    guestId: (row.guestId as string) ?? "",
    createdAt: (row.createdAt as string) ?? "",
  };
}

export async function createVotelyRoom(): Promise<Room> {
  return createRoomWithMode("votely");
}

export async function getVotelyRoomByCode(roomCode: string): Promise<Room | null> {
  const room = await getRoomByCode(roomCode);
  return room && room.mode === "votely" ? room : null;
}

export async function persistVotelyState(roomRowId: string, state: VotelyState): Promise<void> {
  await ensureGuestSession();
  await getTablesDB().updateRow({
    databaseId: APPWRITE.databaseId,
    tableId: APPWRITE.roomsTableId,
    rowId: roomRowId,
    data: {
      gameStateJson: JSON.stringify(state),
      updatedAt: new Date().toISOString(),
    },
  });
}

/** Votes are keyed by the room row id, so a reused room code never inherits old hearts. */
export async function listVotes(roomRowId: string, guestId?: string): Promise<HeartVote[]> {
  await ensureGuestSession();
  const votes: HeartVote[] = [];
  let cursor: string | undefined;
  for (;;) {
    const page = await getTablesDB().listRows({
      databaseId: APPWRITE.databaseId,
      tableId: APPWRITE.votesTableId,
      queries: [
        Query.equal("roomId", roomRowId),
        ...(guestId ? [Query.equal("guestId", guestId)] : []),
        Query.limit(VOTES_PAGE),
        ...(cursor ? [Query.cursorAfter(cursor)] : []),
      ],
      ttl: 0,
    });
    for (const row of page.rows) {
      const vote = mapVote(row as unknown as Record<string, unknown>);
      if (vote) votes.push(vote);
    }
    if (page.rows.length < VOTES_PAGE) return votes;
    cursor = page.rows[page.rows.length - 1]?.$id;
  }
}

let cachedUserId: string | null = null;

export async function getMyUserId(): Promise<string> {
  if (cachedUserId) return cachedUserId;
  await ensureGuestSession();
  const me = await getAccount().get();
  cachedUserId = me.$id;
  return me.$id;
}

export type SendHeartResult =
  | { ok: true; remaining: number }
  | { ok: false; remaining: number | null; error: string };

const MAX_SEQ_RETRIES = 3;
const CONFLICT_STATUS = 409;

/**
 * Row id from (room, round, voter, seq) with seq in 1..HEART_QUOTA. Two taps from two
 * tabs that pick the same seq collide with a 409 instead of passing the quota.
 * This guards honest clients only; the rule is not enforced on a server.
 */
function fnv1a(text: string, seed: number): string {
  let h = 2166136261 ^ seed;
  for (let i = 0; i < text.length; i += 1) {
    h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  }
  return (h >>> 0).toString(16).padStart(8, "0");
}

/**
 * Plain hash, not crypto: `crypto.subtle` is missing on plain-http LAN URLs,
 * which is how phones open the dev server. Only uniqueness matters here.
 */
function voteRowId(roomRowId: string, round: number, voterId: string, seq: number): string {
  const key = `${roomRowId}:${round}:${voterId}:${seq}`;
  return `v${[1, 2, 3, 4].map((seed) => fnv1a(key, seed)).join("")}`;
}

export async function sendHeart(
  roomRowId: string,
  presenterId: string,
  state: VotelyState,
): Promise<SendHeartResult> {
  const voterId = await getMyUserId();

  for (let attempt = 0; attempt < MAX_SEQ_RETRIES; attempt += 1) {
    const used = votesInRound(await listVotes(roomRowId, voterId), state).length;
    const check = checkVote(state, presenterId, used);
    if (!check.ok) {
      return { ok: false, remaining: remainingHearts(used), error: VOTE_REJECT_MESSAGES[check.reason] };
    }
    try {
      await getTablesDB().createRow({
        databaseId: APPWRITE.databaseId,
        tableId: APPWRITE.votesTableId,
        rowId: voteRowId(roomRowId, state.round, voterId, check.seq),
        data: {
          roomId: roomRowId,
          presenterId,
          guestId: voterId,
          seq: check.seq,
          createdAt: new Date().toISOString(),
        },
      });
      return { ok: true, remaining: remainingHearts(check.seq) };
    } catch (error) {
      if (error instanceof AppwriteException && error.code === CONFLICT_STATUS) continue;
      throw error;
    }
  }
  return { ok: false, remaining: null, error: "Too many taps at once. Try again." };
}

/**
 * Remove one presenter's hearts. A cancelled turn must free its rows: vote row ids
 * come from (round, voter, seq), so leftovers would collide with the guest's next heart.
 */
export async function deleteVotesForPresenter(
  roomRowId: string,
  presenterId: string,
): Promise<void> {
  const votes = (await listVotes(roomRowId)).filter((v) => v.presenterId === presenterId);
  await Promise.all(
    votes.map((vote) =>
      getTablesDB().deleteRow({
        databaseId: APPWRITE.databaseId,
        tableId: APPWRITE.votesTableId,
        rowId: vote.$id,
      }),
    ),
  );
}

/** Remove every heart for a room; called when the host closes or restarts it. */
export async function clearVotes(roomRowId: string): Promise<void> {
  const votes = await listVotes(roomRowId);
  await Promise.all(
    votes.map((vote) =>
      getTablesDB().deleteRow({
        databaseId: APPWRITE.databaseId,
        tableId: APPWRITE.votesTableId,
        rowId: vote.$id,
      }),
    ),
  );
}

export async function subscribeToVotelyState(
  roomRowId: string,
  onState: (state: VotelyState) => void,
): Promise<SubscribeResult> {
  if (!roomRowId) return NOT_CONNECTED;
  await ensureGuestSession();
  const channel = Channel.tablesdb(APPWRITE.databaseId)
    .table(APPWRITE.roomsTableId)
    .row(roomRowId);
  try {
    const sub: RealtimeSubscription = await getRealtime().subscribe([channel], (response) => {
      if (response.events.some((event) => event.endsWith(".delete"))) return;
      const payload = response.payload as Record<string, unknown> | undefined;
      if (!payload || payload.$id !== roomRowId) return;
      onState(parseVotelyState(payload.gameStateJson as string));
    });
    return { connected: true, unsubscribe: () => void sub.unsubscribe() };
  } catch (err) {
    console.warn("[votely-realtime] subscribe state failed:", err);
    return NOT_CONNECTED;
  }
}

export async function subscribeToVotes(
  roomRowId: string,
  onVote: (vote: HeartVote) => void,
): Promise<SubscribeResult> {
  if (!roomRowId) return NOT_CONNECTED;
  await ensureGuestSession();
  const channel = Channel.tablesdb(APPWRITE.databaseId).table(APPWRITE.votesTableId).row();
  try {
    const sub: RealtimeSubscription = await getRealtime().subscribe(
      [channel],
      (response) => {
        if (!response.events.some((event) => event.endsWith(".create"))) return;
        const vote = mapVote((response.payload ?? {}) as Record<string, unknown>);
        if (vote && vote.roomRowId === roomRowId) onVote(vote);
      },
      [Query.equal("roomId", roomRowId)],
    );
    return { connected: true, unsubscribe: () => void sub.unsubscribe() };
  } catch (err) {
    console.warn("[votely-realtime] subscribe votes failed:", err);
    return NOT_CONNECTED;
  }
}
