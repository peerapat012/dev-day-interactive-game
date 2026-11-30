# Host accounts and room history

Date: 2026-11-30
Status: Approved approach, design pending approval

## Intent

Hosts sign in before they open any room, so every room belongs to an account.
When a host closes a room, its results are kept and the host can look at them
later from any device. Results are read only. A closed room cannot be reopened.

The second reason is safety. Today any guest can edit or delete any room (see
Current state), and an owner on every room lets us lock that down.

## Goals

- A host must sign in (email and password) before opening a Word Cloud, Quiz
  or Votely room.
- Every new room records its owner.
- Only the owner can update or delete a room. Guests can still read rooms and
  join by code.
- Closing a room saves one result record that only the owner can read.
- A "My rooms" page lists the host's closed rooms, newest first, and opens a
  read-only result view for each.

## Non-goals

- Reopening or continuing a closed room.
- Listing or resuming rooms that are still open from "My rooms".
- Guest accounts. Guests stay anonymous.
- Saving results for rooms that were never closed, or for rooms created before
  this change.
- Sharing results with other people, or exporting them.
- Password reset, email verification, OAuth. Email and password only, as today.

## Anti-goals

- A guest must never be able to read another host's results.
- A failed result save must not leave the room half closed. The host must know
  the save failed and be able to retry or close without saving.
- No change to how guests join, play or get kicked.

## Current state

- `closeRoomSession` in `services/appwrite/rooms.ts` deletes the room row.
  Everything stored on it is lost.
- The `rooms` table has `rowSecurity: false` and table permissions
  `read(any), create(users), update(users), delete(users)`. Anonymous guests
  count as `users`, so any guest can update or delete any room. The row
  permissions passed in `createRoomRow` are ignored while row security is off.
- Only host screens write to the room row (word cloud host, quiz host, Votely
  host, mode switch). No server code writes to Appwrite.
- Email and password auth exists for Quiz only (`services/appwrite/quizAuth.ts`,
  `features/quiz/components/AuthForm.tsx`, ADR 0023 and 0028). Quiz offers
  "Continue as guest".
- Where each mode keeps its results:
  - Word Cloud: `savedSnapshotsJson` (saved rounds) plus the current
    `groupsJson` and `summarizeJson` on the room row.
  - Quiz: computed from `answers` rows and the guest list with
    `buildQuizLeaderboard` in `lib/quizWorkflow.ts`. The quiz host hook holds
    both in memory.
  - Votely: `history` plus the current round in `gameStateJson`, scored with
    `buildScoreboard` and the vote rows the host holds in memory.

## Approaches

1. **Separate `room_results` table (picked).** On close, write one summary row,
   readable only by the owner, then delete the room as today. Results stay
   private even though rooms must be `read(any)` for joining. Close, kick and
   code reuse stay unchanged. Costs a new table and one summary builder per
   mode.
2. **Keep the room row and mark it closed.** No new table, but old results stay
   readable by anyone with the row id, and every lookup by code needs a
   "still open" filter. Missing that filter once lets guests into a closed room.
3. **Snapshot in the host's browser.** Rejected: no history across devices,
   which is the reason for signing in.

Jack picked 1.

## Decisions made with Jack

- Sign in is required for every host mode. "Continue as guest" goes away.
- Closed rooms are view only.
- Results live in a separate, owner-only table.
- Anyone can register as a host, as today. Accepted risk: anyone who finds the
  URL can create an account and open rooms on this Appwrite project. Revisit
  with a domain allowlist if that becomes a problem.

## Design

### Data

`rooms` table changes:

- New column `ownerId` (string, size 36, optional so old rows stay valid) with
  a key index.
- Turn on row security. Table permissions become `read(any), create(users)`.
- New rows get `read(any), update(user:<ownerId>), delete(user:<ownerId>)`.
- Rows created before this change keep their `update(users)` row permissions.
  That is accepted: they are short lived and stop mattering once closed.

New `room_results` table:

| Column | Type | Notes |
| --- | --- | --- |
| `ownerId` | string 36, required | indexed with `closedAt` desc for the list |
| `mode` | enum `wordcloud`, `quiz`, `votely` | |
| `roomCode` | string 16 | shown in the list |
| `title` | string 200, optional | round question, deck title, or empty |
| `openedAt` | datetime | room `createdAt` |
| `closedAt` | datetime | |
| `resultJson` | long text | versioned, see below |

Table: row security on, table permission `create(users)` only. Each row gets
`read(user:<ownerId>)` and `delete(user:<ownerId>)`. No update: a result is
written once.

`resultJson` is `{ "version": 1, "mode": ..., ... }`:

- Word Cloud: saved rounds (question, groups, summaries) plus the unsaved
  current groups and summaries if any.
- Quiz: deck title, question count, final leaderboard (rank, name, score,
  correct).
- Votely: every round in `history` plus the current round, built with
  `startNewRound` logic so the shape matches `VotelyRound`.

Summary builders are pure functions next to each mode's workflow
(`lib/*Workflow.ts` style, ADR 0027) with unit tests.

### Sign in

- A shared host gate wraps the three host pages. Signed out: show the existing
  `AuthForm` (log in or register). Signed in: render the host screen.
- `quizAuth.ts` becomes the general host auth service (rename to `hostAuth.ts`).
  Quiz drops its "Continue as guest" path.
- The header of each host screen shows the signed-in email with a "Log out"
  action. Logging out while a room is open asks for confirmation and leaves the
  room open.
- `createRoomWithMode` takes the owner id and refuses to create a room without
  one.

### Closing a room

Order: build the summary, write the `room_results` row, then run the existing
close steps (clear child rows where the mode does today, delete the room).

If the result write fails, show an error dialog with "Try again" and "Close
without saving". The room stays open until the host picks one.

### My rooms

- New route `/rooms`, behind the same sign-in gate. Linked from the home screen
  and from each host header.
- List: mode icon, title or room code, closed date, one headline number
  (Word Cloud: phrases, Quiz: players, Votely: hearts). Newest first, 25 per
  page with "Load more".
- Detail `/rooms/[id]`: read-only view per mode. Reuse existing components
  where they take plain data (`VotelyHistory`, `VotelyScoreboard`, the quiz
  podium or leaderboard, the word cloud summary view).
- Delete a result from the detail view, with confirmation.

### Docs

- New ADR: host accounts required, owner-only rooms, results table. It
  supersedes ADR 0028 and updates ADR 0037's note that the host deletes votes
  on close.
- Update `frontend/README.md` table setup for `ownerId` and `room_results`.

## Rollout

1. Add the columns, indexes and new table in Appwrite.
2. Ship the code.
3. Then switch `rooms` to row security with the new table permissions. Doing
   this before the code ships would block hosts whose rooms have no owner.

## Calls made while writing this (Claude's, check these)

- "Create new room" (word cloud and quiz) saves the old room's result and
  closes it before opening the new one, so starting over never loses results.
- "Clear room data" does not save a result. Clearing is a deliberate discard.
- A host who logs out keeps the room open, but cannot change it until they log
  back in as the same account, because only the owner can update it.
- A host with an open room from before this change (no `ownerId`) can still
  close it after signing in. The result gets the signed-in host as owner.

## Left to the builder

- Exact page layout of `/rooms` and the detail views, following the existing
  design system.
- Text column type for `resultJson` (Appwrite `longtext` or the largest string
  the project supports).
- Whether the sign-in gate is a layout component or a wrapper per page.

## Scale check

Tens of hosts and tens of rooms a month. A result row is a few KB to a few
hundred KB for a long word cloud session. One index on `(ownerId, closedAt)`
covers the only query. No caching or pagination beyond "Load more" is needed.
