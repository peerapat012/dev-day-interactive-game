"use client";

import { motion } from "framer-motion";
import { HeartIcon } from "@/features/votely/components/HeartIcon";
import {
  buildScoreboard,
  formatDuration,
  presentingDurationMs,
  type Presenter,
  type VoteLike,
} from "@/lib/votelyWorkflow";

export function VotelyScoreboard({
  presenters,
  votes,
  nowMs,
}: {
  presenters: Presenter[];
  votes: VoteLike[];
  nowMs: number;
}) {
  const rows = buildScoreboard(presenters, votes);
  const top = Math.max(1, ...rows.map((r) => r.hearts));

  return (
    <ol className="flex flex-col gap-3" aria-label="Heart scoreboard">
      {rows.map((row, index) => {
        const presented = row.presenter.startedAtMs !== null;
        const leader = row.rank === 1 && row.hearts > 0;
        return (
          <motion.li
            key={row.presenter.id}
            layout
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: index * 0.05 }}
            className={`flex items-center gap-4 rounded-2xl border px-4 py-3 ${
              leader ? "border-rose-400/60 bg-rose-500/10" : "border-line bg-surface"
            }`}
          >
            <span
              className={`flex size-10 shrink-0 items-center justify-center rounded-full text-lg font-bold tabular-nums ${
                leader ? "bg-rose-500 text-white" : "bg-surface-hover text-fg-secondary"
              }`}
            >
              {row.rank}
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex items-baseline gap-2">
                <p className="truncate text-base font-semibold text-fg">{row.presenter.name}</p>
                <p className="shrink-0 text-xs tabular-nums text-fg-muted">
                  {presented
                    ? formatDuration(presentingDurationMs(row.presenter, nowMs))
                    : "Not presented"}
                </p>
              </div>
              {row.presenter.idea ? (
                <p className="truncate text-sm text-fg-muted">{row.presenter.idea}</p>
              ) : null}
              <div className="mt-2 h-2 overflow-hidden rounded-full bg-surface-hover">
                <motion.div
                  className="h-full rounded-full bg-rose-500"
                  initial={{ width: 0 }}
                  animate={{ width: `${(row.hearts / top) * 100}%` }}
                  transition={{ type: "spring", bounce: 0, duration: 0.6 }}
                />
              </div>
            </div>
            <span className="flex shrink-0 items-center gap-1.5 text-xl font-bold tabular-nums text-rose-500">
              <HeartIcon className="size-6" />
              {row.hearts}
            </span>
          </motion.li>
        );
      })}
    </ol>
  );
}
