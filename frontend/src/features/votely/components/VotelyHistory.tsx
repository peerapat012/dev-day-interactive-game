"use client";

import { HeartIcon } from "@/features/votely/components/HeartIcon";
import { formatDuration, type VotelyRound } from "@/lib/votelyWorkflow";

/** Past rounds, newest first. Renders nothing before the first round ends. */
export function VotelyHistory({ history }: { history: VotelyRound[] }) {
  if (history.length === 0) return null;
  const rounds = [...history].reverse();

  return (
    <section aria-label="Round history" className="flex flex-col gap-4">
      <h2 className="text-xl font-bold text-fg">History</h2>
      {rounds.map((round) => (
        <div key={round.round} className="rounded-2xl border border-line bg-surface p-4">
          <p className="mb-3 text-sm font-semibold uppercase tracking-wide text-fg-muted">
            Round {round.round}
          </p>
          <ol className="flex flex-col gap-2">
            {round.results.map((row) => (
              <li key={`${row.order}-${row.name}`} className="flex items-center gap-3">
                <span className="w-6 shrink-0 text-center font-semibold tabular-nums text-fg-secondary">
                  {row.rank}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium text-fg">{row.name}</p>
                  {row.idea ? <p className="truncate text-xs text-fg-muted">{row.idea}</p> : null}
                </div>
                <span className="shrink-0 text-xs tabular-nums text-fg-muted">
                  {row.durationMs === null ? "Not presented" : formatDuration(row.durationMs)}
                </span>
                <span className="flex w-14 shrink-0 items-center justify-end gap-1 font-bold tabular-nums text-rose-500">
                  <HeartIcon className="size-4" />
                  {row.hearts}
                </span>
              </li>
            ))}
          </ol>
        </div>
      ))}
    </section>
  );
}
