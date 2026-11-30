# Votely hearts are checked on the client

Votely is a third room mode (ADR 0021). The presenter list and the live turn live in `rooms.gameStateJson`, like the quiz game state, and the host drives every change (ADR 0024).

Each heart is one row in a `votes` table. Guests write rows straight from the browser, like quiz answers and word cloud entries. Before writing, the guest's device counts its own hearts and checks the live turn with `checkVote` in `lib/votelyWorkflow.ts`.

We first enforced the quota in a Next.js API route with an Appwrite API key. We dropped it because Votely runs at internal events, where the cost of someone cheating is low, and the route added a server secret that no other mode needs. A guest who calls the Appwrite SDK by hand can still give more than 10 hearts. If hearts ever decide a real prize, move the check to an Appwrite Function or an API route.

The row id is a hash of (room row id, guest user id, sequence number), where the sequence is 1 to 10. Two tabs from the same guest that tap at the same moment pick the same sequence, so the second create fails with a 409 and retries with the next number. This keeps honest clients inside the quota without a lock.

Votes are keyed by the room row id, not the room code. A code can be reused after a room is closed, and the new room must not inherit old hearts. The host deletes the room's votes when closing or restarting it.

One row per heart is fine at this size: 200 guests produce at most 2,000 rows per session. The host subscribes to row creates for the floating hearts, with polling as a fallback.

Votely does not take part in a Mode switch (ADR 0035). A Votely room is created from the home screen.

Related: ADR 0021, 0024, 0027, 0035.
