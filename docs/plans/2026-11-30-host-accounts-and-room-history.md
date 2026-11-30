# Host accounts and room history Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Hosts must sign in before opening a room. Each room has an owner, and closing a room saves an owner-only result that the host can view later on "My rooms".

**Architecture:** A sign-in gate wraps every host page, so room-creating hooks only run once a host account exists. New rooms carry `ownerId` and owner-only update/delete permissions. On close, a pure builder per mode turns live state into a versioned `RoomResult`, a shared close helper writes it to a new `room_results` table, and only then deletes the room as today.

**Tech Stack:** Next.js (App Router), React, TypeScript, Appwrite TablesDB (web SDK), Vitest, Tailwind v4.

**Spec:** `docs/specs/2026-11-30-host-accounts-and-room-history-design.md`

## Global Constraints

- Email and password auth only. Anyone can register.
- Guests stay anonymous. No change to guest join, play or kick flows.
- `room_results` rows: `read(user:<ownerId>)`, `delete(user:<ownerId>)`, no update.
- New `rooms` rows: `read(any)`, `update(user:<ownerId>)`, `delete(user:<ownerId>)`.
- `resultJson` always has `version: 1` and `mode`.
- "Create new room" saves the old room's result and closes it first. "Clear room data" saves nothing.
- Row security on `rooms` is switched on only after the code ships (Task 9).
- Pure logic lives in `src/lib/*` with no React and no Appwrite (ADR 0027).
- Do not run Prettier on existing files. The repo does not use it.
- Run tests from PowerShell with an uppercase drive: `Set-Location "C:\Users\peersris\code\full-game\frontend"` first, or every suite fails.
- Appwrite writes (Tasks 1 and 9) change a shared backend. Confirm with Jack before running them.

## Review Focus

1. **Result write fails (offline, expired session):** the host sees "Results were not saved" with "Try again" and "Close without saving". The room is not deleted until one is chosen. Test in Task 6.
2. **Votely closed mid-turn (phase `presenting`):** the live round is included, with the live presenter's time measured up to the close. Test in Task 2.
3. **Room closed with nothing in it (host opened it to test):** no result row is written, so "My rooms" is not filled with empty rooms. Test in Task 2 (`isEmptyResult`) and Task 6.
4. **Word cloud closed right after "Save round":** the current groups equal the last saved round and must not appear twice. Test in Task 2.
5. **Room opened before this change (no `ownerId`) and resumed from local storage:** it still closes, and the result gets the signed-in host as owner. Manual check in Task 7.

---

### Task 1: Appwrite schema and README

**Files:**
- Modify: `frontend/README.md` (rooms table section and table list)
- Modify: `frontend/src/lib/constants.ts` (add `roomResultsTableId`)
- Modify: `frontend/.env.example` if present (add `NEXT_PUBLIC_APPWRITE_ROOM_RESULTS_TABLE_ID=room_results`)

**Interfaces:**
- Produces: `APPWRITE.roomResultsTableId` (default `"room_results"`); `rooms.ownerId` column; `room_results` table.

- [ ] **Step 1: Confirm with Jack, then add `ownerId` to `rooms`** via the Appwrite MCP (`project_id 6a06c2ed000de9a0d878`, `database_id word-cloud-wall`): varchar, size 36, not required, plus key index `owner_id_idx` on `ownerId`. Leave row security and table permissions as they are.
- [ ] **Step 2: Create table `room_results`** with row security on and table permission `create("users")` only. Columns: `ownerId` varchar 36 required, `mode` enum `wordcloud|quiz|votely` required, `roomCode` varchar 16 required, `title` varchar 200 optional default `""`, `openedAt` datetime required, `closedAt` datetime required, `resultJson` longtext required. Index `owner_closed_idx` on (`ownerId` asc, `closedAt` desc).
- [ ] **Step 3: Verify** with `tables_db_get_table` for both tables. Expected: every new column `status: "available"`, both indexes available.
- [ ] **Step 4: Add `roomResultsTableId`** to `APPWRITE` in `constants.ts`, reading `NEXT_PUBLIC_APPWRITE_ROOM_RESULTS_TABLE_ID` with default `"room_results"`, and document both tables in the README next to the existing rooms table.
- [ ] **Step 5: Commit**

```bash
git add frontend/README.md frontend/src/lib/constants.ts
git commit -m "chore: add room owner column and room_results table"
```

---

### Task 2: Result builders (pure)

**Files:**
- Create: `frontend/src/lib/roomResults.ts`
- Create: `frontend/src/lib/roomResults.test.ts`
- Modify: `frontend/src/lib/votelyWorkflow.ts` (extract `currentRoundResult`)
- Modify: `frontend/src/services/appwrite/rooms.ts:103` (export `parseSavedSnapshots`, move it to `lib/roomResults.ts` and re-import)

**Interfaces:**
- Produces:

```ts
// lib/votelyWorkflow.ts
export function currentRoundResult(state: VotelyState, votes: VoteLike[], nowMs: number): VotelyRound | null;
// null when nobody started this round; startNewRound now calls it.

// lib/roomResults.ts
export type QuizResultRow = Omit<QuizLeaderboardEntry, "guestUuid">;
export type RoomResult =
  | { version: 1; mode: "wordcloud"; rounds: SavedRoundSnapshot[] }
  | { version: 1; mode: "quiz"; deckName: string; questionCount: number; leaderboard: QuizResultRow[] }
  | { version: 1; mode: "votely"; rounds: VotelyRound[] };

export function parseSavedSnapshots(raw: string): SavedRoundSnapshot[];
export function buildWordCloudResult(room: Room): RoomResult;
export function buildQuizResult(deck: QuestionDeck | null, leaderboard: QuizLeaderboardEntry[]): RoomResult;
export function buildVotelyResult(state: VotelyState, votes: VoteLike[], nowMs: number): RoomResult;
export function isEmptyResult(result: RoomResult): boolean;
export function resultHeadline(result: RoomResult): { label: "phrases" | "players" | "hearts"; value: number };
export function parseRoomResult(json: string): RoomResult | null; // null on bad JSON or unknown version
```

- [ ] **Step 1: Write the failing tests** in `roomResults.test.ts`:
  - `buildWordCloudResult` returns saved rounds plus the current groups as a final round with `question: room.roundQuestion`.
  - `buildWordCloudResult` does not add the current groups when they deep-equal the last saved round's groups (Review Focus 4).
  - `buildWordCloudResult` on a room with `"[]"` everywhere gives `rounds: []`, and `isEmptyResult` is true (Review Focus 3).
  - `buildQuizResult` drops `guestUuid`, keeps rank order, uses `deck.name` and `deck.questions.length`; with `deck = null` gives `deckName: ""`, `questionCount: 0`.
  - `buildVotelyResult` on a state in phase `presenting` with one live presenter started at 1_000, `nowMs` 6_000 and 2 votes gives the history rounds plus a last round whose live presenter has `durationMs: 5_000` and `hearts: 2` (Review Focus 2).
  - `buildVotelyResult` in phase `lobby` with no history gives `rounds: []`.
  - `resultHeadline`: word cloud sums `count` over every round's groups; quiz gives `leaderboard.length`; votely sums `hearts` over every round.
  - `parseRoomResult('{"version":2,"mode":"quiz"}')` and `parseRoomResult("{oops")` return `null`.
  - Existing `startNewRound` tests in `votelyWorkflow.test.ts` still pass after the extraction.
- [ ] **Step 2: Run and see them fail**

Run: `npx vitest run src/lib/roomResults.test.ts`
Expected: FAIL, cannot import `@/lib/roomResults`.

- [ ] **Step 3: Implement.** `currentRoundResult` is the result-building half of today's `startNewRound` (rank via `buildScoreboard`, `durationMs` null when never started); `startNewRound` calls it and keeps its phase guard. `buildVotelyResult` = `[...state.history, current]` with `current` numbered `state.round`, skipped when null.
- [ ] **Step 4: Run the tests**

Run: `npx vitest run src/lib`
Expected: PASS, including `votelyWorkflow.test.ts`.

- [ ] **Step 5: Commit**

```bash
git add frontend/src/lib/roomResults.ts frontend/src/lib/roomResults.test.ts frontend/src/lib/votelyWorkflow.ts frontend/src/services/appwrite/rooms.ts
git commit -m "feat: build room results per mode"
```

---

### Task 3: Host auth service

**Files:**
- Rename: `frontend/src/services/appwrite/quizAuth.ts` to `frontend/src/services/appwrite/hostAuth.ts`
- Modify: every importer (`useQuizHost.ts` and any other `grep -rn quizAuth src` hit)

**Interfaces:**
- Produces:

```ts
export interface HostUser { id: string; email: string; name: string }
export function getHostUser(): Promise<HostUser | null>;        // was getQuizAuthUser
export function requireHostUser(): Promise<HostUser>;           // throws Error("Sign in to open a room.")
export function loginWithEmail(email: string, password: string): Promise<HostUser>;
export function registerWithEmail(name: string, email: string, password: string): Promise<HostUser>;
export function logoutHost(): Promise<void>;                    // was logoutQuizAuth
```

- [ ] **Step 1: Rename the file and symbols** with `git mv`, then update importers. Keep the bodies; add `requireHostUser`.
- [ ] **Step 2: Verify**

Run: `npx tsc --noEmit` then `npx vitest run src/lib`
Expected: no errors, all tests pass.

- [ ] **Step 3: Commit**

```bash
git add -A frontend/src/services/appwrite frontend/src/features/quiz
git commit -m "refactor: generalize quiz auth into host auth"
```

---

### Task 4: Rooms get an owner

**Files:**
- Modify: `frontend/src/services/appwrite/rooms.ts` (`createRoomRow`, `createRoomWithMode`, `mapRoom`)
- Modify: `frontend/src/types/room.ts` (`RoomDocument.ownerId?: string`)

**Interfaces:**
- Consumes: `requireHostUser()` from Task 3.
- Produces: `createRoomWithMode(mode)` keeps its signature; it now calls `requireHostUser()`, writes `ownerId`, and sets row permissions `read(Role.any())`, `update(Role.user(ownerId))`, `delete(Role.user(ownerId))`. `Room.ownerId` is `""` for old rows.

- [ ] **Step 1: Implement.** `ownerId` goes through `writeWithOptionalColumnFallback` like other optional columns, so a missing column does not break room creation. Add `"ownerId"` to the optional column list in `lib/roomOptionalColumns.ts` and extend `roomOptionalColumns.test.ts` with one case for it.
- [ ] **Step 2: Verify**

Run: `npx vitest run src/lib/roomOptionalColumns.test.ts` and `npx tsc --noEmit`
Expected: PASS, no errors.

- [ ] **Step 3: Commit**

```bash
git add frontend/src/services/appwrite/rooms.ts frontend/src/types/room.ts frontend/src/lib/roomOptionalColumns.ts frontend/src/lib/roomOptionalColumns.test.ts
git commit -m "feat: record room owner and restrict room writes to the owner"
```

---

### Task 5: Sign-in gate and account bar

**Files:**
- Move: `frontend/src/features/quiz/components/AuthForm.tsx` to `frontend/src/shared/auth/AuthForm.tsx`
- Create: `frontend/src/shared/auth/useHostUser.ts`
- Create: `frontend/src/shared/auth/HostAuthGate.tsx`
- Create: `frontend/src/shared/auth/HostAccountBar.tsx`
- Delete: `frontend/src/features/quiz/components/HostAuthChoice.tsx`
- Modify: `frontend/src/app/host/page.tsx`, `app/quiz/host/page.tsx`, `app/votely/host/page.tsx` (wrap in gate)
- Modify: `QuizHostScreen.tsx` (drop the guest choice), `useQuizHost.ts` (use `useHostUser` for `user`, keep deck loading)
- Modify: the three host headers (`HostScreen.tsx`, `QuizHostScreen.tsx`, `VotelyHostScreen.tsx`) to render `HostAccountBar`
- Create: `docs/adr/0038-hosts-sign-in-and-own-their-rooms.md`

**Interfaces:**
- Consumes: Task 3 auth functions.
- Produces:

```ts
export function useHostUser(): { user: HostUser | null; loaded: boolean; login(e: string, p: string): Promise<void>; register(n: string, e: string, p: string): Promise<void>; logout(): Promise<void> };
export function HostAuthGate(props: { children: ReactNode }): JSX.Element; // children mount only when signed in
export function HostAccountBar(props: { roomOpen: boolean }): JSX.Element;  // email, "My rooms" link, "Log out"
```

- [ ] **Step 1: Build the gate.** While `loaded` is false, show the existing "Preparing…" style loader. Signed out: centered `AuthForm` with the heading "Sign in to host" and one line saying rooms and results are saved to the account. Signed in: render children. Because children only mount after sign-in, `useHostRoom`, `useQuizHost` and `useVotelyHost` create rooms with an owner.
- [ ] **Step 2: Account bar.** "Log out" with `roomOpen` true asks `confirmDialog({ title: "Log out?", message: "The room stays open, but you cannot control it until you sign in again with this account.", confirmLabel: "Log out" })`.
- [ ] **Step 3: Quiz.** Remove the `HostAuthChoice` branch and its guest flag; "My saved decks" keeps working from the signed-in user.
- [ ] **Step 4: ADR 0038.** Hosts sign in, rooms are owner-only, results table, supersedes ADR 0028, and amends ADR 0037 (votes are still deleted on close, after the result is saved).
- [ ] **Step 5: Verify**

Run: `npx tsc --noEmit`, `npx eslint src/shared src/features src/app`, `npx vitest run src/lib`
Expected: clean, all tests pass.
Manual: open `/votely/host` in a private window. The sign-in form shows and no room row is created until after sign-in (check the rooms table count before and after).

- [ ] **Step 6: Commit**

```bash
git add -A frontend/src docs/adr/0038-hosts-sign-in-and-own-their-rooms.md
git commit -m "feat: require host sign-in for every host page"
```

---

### Task 6: Results service and close helper

**Files:**
- Create: `frontend/src/services/appwrite/roomResults.ts`
- Create: `frontend/src/lib/closeRoomSavingResult.ts`
- Create: `frontend/src/lib/closeRoomSavingResult.test.ts`

**Interfaces:**
- Consumes: `RoomResult`, `isEmptyResult` (Task 2); `requireHostUser` (Task 3).
- Produces:

```ts
// services/appwrite/roomResults.ts
export interface RoomResultInput { mode: RoomMode; roomCode: string; title: string; openedAt: string; result: RoomResult }
export interface RoomResultRecord extends Omit<RoomResultInput, "result"> { $id: string; ownerId: string; closedAt: string; result: RoomResult | null }
export function saveRoomResult(input: RoomResultInput): Promise<void>;
export function listMyRoomResults(cursor?: string): Promise<{ items: RoomResultRecord[]; nextCursor: string | null }>; // 25 per page, closedAt desc
export function getRoomResult(id: string): Promise<RoomResultRecord | null>;
export function deleteRoomResult(id: string): Promise<void>;

// lib/closeRoomSavingResult.ts (no Appwrite import; ports injected)
export interface CloseRoomPorts {
  save(input: RoomResultInput): Promise<void>;
  close(): Promise<void>;
  askAfterSaveFailure(message: string): Promise<"retry" | "close-anyway" | "keep-open">;
}
export function closeRoomSavingResult(input: RoomResultInput, ports: CloseRoomPorts): Promise<"closed" | "kept-open">;
```

- [ ] **Step 1: Write the failing tests** with fake ports:
  - save succeeds: calls `save` once, then `close`, returns `"closed"`.
  - `isEmptyResult` true: skips `save`, calls `close`, returns `"closed"` (Review Focus 3).
  - save fails twice then succeeds with `"retry"` answers: `save` called 3 times, `close` once.
  - save fails, answer `"close-anyway"`: `close` called, returns `"closed"`.
  - save fails, answer `"keep-open"`: `close` never called, returns `"kept-open"` (Review Focus 1).
  - `close` throws after a successful save: the error propagates and `save` is not repeated.
- [ ] **Step 2: Run and see them fail**

Run: `npx vitest run src/lib/closeRoomSavingResult.test.ts`
Expected: FAIL, module not found.

- [ ] **Step 3: Implement both files.** `saveRoomResult` sets `ownerId` from `requireHostUser()`, `closedAt` now, permissions `read(Role.user(ownerId))` and `delete(Role.user(ownerId))`, and `resultJson: JSON.stringify(result)`. `listMyRoomResults` queries `equal("ownerId", me)`, `orderDesc("closedAt")`, `limit(25)`, `cursorAfter` when given.
- [ ] **Step 4: Add the UI port** `askAfterSaveFailure` in `frontend/src/shared/feedback/askAfterSaveFailure.ts`: first `confirmDialog({ title: "Results were not saved", message, confirmLabel: "Try again", cancelLabel: "More options" })`; on cancel, a second `confirmDialog({ title: "Close without saving?", message: "This room's results will be lost.", confirmLabel: "Close without saving", cancelLabel: "Keep room open", tone: "danger" })`.
- [ ] **Step 5: Run the tests**

Run: `npx vitest run src/lib`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add frontend/src/services/appwrite/roomResults.ts frontend/src/lib/closeRoomSavingResult.ts frontend/src/lib/closeRoomSavingResult.test.ts frontend/src/shared/feedback/askAfterSaveFailure.ts
git commit -m "feat: save a room result before closing"
```

---

### Task 7: Wire closing in all three modes

**Files:**
- Modify: `frontend/src/features/votely/hooks/useVotelyHost.ts` (`closeRoom`)
- Modify: `frontend/src/features/quiz/hooks/useQuizHost.ts` (`closeRoom`, `createNewRoom`, `clearSession`)
- Modify: `frontend/src/features/host/components/HostRoomTab.tsx` (close and "Create new room")
- Modify: `frontend/src/features/host/hooks/useHostRoom.ts` (`createNewRoom` closes the old room first)

**Interfaces:**
- Consumes: `closeRoomSavingResult`, `saveRoomResult`, `askAfterSaveFailure` (Task 6); builders (Task 2).
- Produces: each mode's close returns `"closed" | "kept-open"`; callers navigate home only on `"closed"`.

- [ ] **Step 1: Votely.** Input: `buildVotelyResult(state, votes, Date.now())`, `title: ""`, `roomCode: roomId`, `openedAt` from the room row `createdAt` (keep it in hook state when the room loads). The existing `clearVotes` and `closeRoomSession` become the `close` port.
- [ ] **Step 2: Quiz.** Input: `buildQuizResult(wfState.deck ?? deck, wfState.leaderboard)`, `title: deck name`. `createNewRoom` and `clearSession` run the same close first and stop if it returns `"kept-open"`.
- [ ] **Step 3: Word cloud.** Fetch the room row fresh at close time (`getRoomByCode`) and pass it to `buildWordCloudResult`; `title: room.roundQuestion ?? ""`. "Create new room" closes the old room through the helper, then creates the new one. Update its confirm text to: "This room's results are saved to My rooms and the room closes. Guests use the new QR and link."
- [ ] **Step 4: Verify**

Run: `npx tsc --noEmit`, `npx eslint src/features`, `npx vitest run src/lib`
Expected: clean, PASS.
Manual, one per mode: open a room, add some activity, close it, and see one new `room_results` row owned by you. Then turn off the network, close a room, and confirm the room stays open with the "Results were not saved" dialog. Also resume a room created before Task 4 (no `ownerId`) and close it (Review Focus 5).

- [ ] **Step 5: Commit**

```bash
git add frontend/src/features
git commit -m "feat: save results when closing or replacing a room"
```

---

### Task 8: My rooms pages

**Files:**
- Create: `frontend/src/app/rooms/page.tsx`, `frontend/src/app/rooms/[id]/page.tsx`
- Create: `frontend/src/features/rooms/components/MyRoomsScreen.tsx`
- Create: `frontend/src/features/rooms/components/RoomResultScreen.tsx`
- Create: `frontend/src/features/rooms/components/WordCloudResultView.tsx`, `QuizResultView.tsx` (Votely reuses `VotelyHistory`)
- Modify: `frontend/src/features/home/components/HomeScreen.tsx` (add "My rooms" link)

**Interfaces:**
- Consumes: `listMyRoomResults`, `getRoomResult`, `deleteRoomResult` (Task 6); `resultHeadline`, `parseRoomResult` (Task 2); `HostAuthGate`, `HostAccountBar` (Task 5).

- [ ] **Step 1: List page.** Inside `HostAuthGate`. Each row: mode label, `title || roomCode`, closed date (local format), and `resultHeadline` as "N phrases / players / hearts". "Load more" while `nextCursor` is not null. Empty state: "No closed rooms yet. Results appear here after you close a room."
- [ ] **Step 2: Detail page.** Header with mode, title, room code, opened and closed times. Body by mode: word cloud rounds (question, then groups with counts and summaries), quiz leaderboard table (rank, name, score, correct), Votely via `VotelyHistory`. `result === null` shows "This result could not be read." Delete button uses `confirmDialog` with `tone: "danger"` and returns to `/rooms`.
- [ ] **Step 3: Verify**

Run: `npx tsc --noEmit`, `npx eslint src/app src/features/rooms`
Expected: clean.
Manual: the results from Task 7 show up newest first and each detail view renders. Sign in as a second account, open the first account's `/rooms/<id>` URL, and see "not found" (owner-only read).

- [ ] **Step 4: Commit**

```bash
git add frontend/src/app/rooms frontend/src/features/rooms frontend/src/features/home
git commit -m "feat: add My rooms list and result view"
```

---

### Task 9: Lock rooms to their owner (after deploy)

**Files:**
- Modify: `docs/adr/0038-hosts-sign-in-and-own-their-rooms.md` (record the date it was switched on)

- [ ] **Step 1: Confirm with Jack that Tasks 1 to 8 are deployed.** Do not run this before deploy.
- [ ] **Step 2: Update table `rooms`:** `rowSecurity: true`, permissions `read("any")`, `create("users")` only.
- [ ] **Step 3: Verify.** `tables_db_get_table` shows the new settings. Manual: as host, change a room (start a Votely turn). As a guest in another browser, join and vote. Both work. A guest calling `updateRow` on the room from the browser console gets 401.
- [ ] **Step 4: Commit**

```bash
git add docs/adr/0038-hosts-sign-in-and-own-their-rooms.md
git commit -m "docs: record rooms row security switch-on"
```
