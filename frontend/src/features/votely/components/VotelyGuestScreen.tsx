"use client";

import { AnimatePresence, motion } from "framer-motion";
import { useState } from "react";
import { HeartIcon } from "@/features/votely/components/HeartIcon";
import { useVotelyGuest } from "@/features/votely/hooks/useVotelyGuest";
import { HEART_QUOTA } from "@/lib/votelyWorkflow";
import { confirmDialog } from "@/shared/feedback/dialogStore";
import { Button } from "@/shared/ui/Button";
import { usePlayerStore } from "@/store/playerStore";

const POP_MS = 900;

export function VotelyGuestScreen({ onLeaveRoom }: { onLeaveRoom: () => void }) {
  const displayName = usePlayerStore((s) => s.displayName);
  const guest = useVotelyGuest();
  const [pops, setPops] = useState<number[]>([]);

  if (!guest.ready) {
    return (
      <div className="flex min-h-dvh items-center justify-center text-sm text-fg-muted">
        Joining Votely…
      </div>
    );
  }

  if (guest.error) {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center gap-4 px-4 text-center">
        <p className="text-sm text-danger">{guest.error}</p>
        <Button type="button" variant="ghost" onClick={onLeaveRoom}>
          Back to join
        </Button>
      </div>
    );
  }

  function handleTap() {
    if (!guest.tapHeart()) return;
    const id = Date.now() + Math.random();
    setPops((prev) => [...prev, id]);
    window.setTimeout(() => setPops((prev) => prev.filter((p) => p !== id)), POP_MS);
  }

  const { phase } = guest.state;
  const presenter = guest.presenter;
  const outOfHearts = guest.remaining === 0;

  return (
    <motion.div className="flex min-h-dvh flex-col" initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
      <header className="flex shrink-0 items-center gap-2 border-b border-line bg-background/90 pb-3 pl-4 pr-16 pt-[max(1rem,env(safe-area-inset-top))] backdrop-blur-md">
        <HeartIcon className="size-5 text-rose-500" />
        <p className="text-sm font-bold text-fg">Votely</p>
        <p className="ml-2 max-w-[40vw] truncate text-sm text-fg-muted">{displayName}</p>
        <Button
          type="button"
          variant="ghost"
          className="ml-auto min-h-9 px-3 py-1.5 text-xs text-fg-muted hover:text-danger"
          onClick={() => {
            void confirmDialog({
              title: "Leave this room?",
              message:
                "Your nickname and saved room on this device will be cleared. Hearts you already gave stay counted.",
              confirmLabel: "Leave",
              tone: "danger",
            }).then((ok) => {
              if (ok) onLeaveRoom();
            });
          }}
        >
          Leave room
        </Button>
      </header>

      <section aria-label="Your hearts" className="flex shrink-0 flex-col items-center gap-2 px-4 pt-5">
        <div className="flex flex-wrap justify-center gap-1.5">
          {Array.from({ length: HEART_QUOTA }, (_, i) => (
            <motion.span
              key={i}
              animate={{ scale: i < guest.remaining ? 1 : 0.8 }}
              className={i < guest.remaining ? "text-rose-500" : "text-fg-muted/40"}
            >
              <HeartIcon filled={i < guest.remaining} className="size-6" />
            </motion.span>
          ))}
        </div>
        <p className="text-sm text-fg-muted tabular-nums" aria-live="polite">
          {guest.remaining} of {HEART_QUOTA} hearts left
        </p>
      </section>

      <main className="flex flex-1 flex-col items-center justify-center gap-8 px-4 pb-[max(2rem,env(safe-area-inset-bottom))] text-center">
        {phase === "presenting" && presenter ? (
          <>
            <div className="flex flex-col gap-1">
              <p className="text-xs font-semibold uppercase tracking-[0.2em] text-fg-muted">On stage</p>
              <h1 className="text-balance text-3xl font-bold tracking-tight text-fg">{presenter.name}</h1>
              {presenter.idea ? <p className="text-balance text-fg-secondary">{presenter.idea}</p> : null}
            </div>

            <div className="relative">
              <AnimatePresence>
                {pops.map((id) => (
                  <motion.span
                    key={id}
                    className="pointer-events-none absolute left-1/2 top-1/2 -ml-6 -mt-6 text-rose-500"
                    initial={{ y: 0, opacity: 1, scale: 0.6 }}
                    animate={{ y: -160, opacity: 0, scale: 1.3 }}
                    transition={{ duration: POP_MS / 1000, ease: "easeOut" }}
                  >
                    <HeartIcon className="size-12" />
                  </motion.span>
                ))}
              </AnimatePresence>
              <motion.button
                type="button"
                onClick={handleTap}
                disabled={!guest.canVote}
                whileTap={{ scale: 0.88 }}
                aria-label={`Give a heart to ${presenter.name}`}
                className="flex size-44 items-center justify-center rounded-full bg-rose-500 text-white shadow-[0_20px_50px_-12px_rgb(244_63_94/0.6)] transition-opacity disabled:opacity-40 disabled:shadow-none"
              >
                <HeartIcon className="size-24" />
              </motion.button>
            </div>

            <p className="min-h-5 text-sm text-fg-muted">
              {outOfHearts
                ? "You have used all your hearts. Thanks for voting!"
                : "Tap the heart to cheer. You can give more than one."}
            </p>
          </>
        ) : (
          <WaitingMessage phase={phase} outOfHearts={outOfHearts} />
        )}
        {guest.sendError ? <p className="text-sm text-danger">{guest.sendError}</p> : null}
      </main>
    </motion.div>
  );
}

function WaitingMessage({ phase, outOfHearts }: { phase: string; outOfHearts: boolean }) {
  const copy =
    phase === "finished"
      ? { title: "That's a wrap!", body: "All presenters are done. Check the host screen for results." }
      : phase === "paused"
        ? { title: "Paused", body: "The host paused voting. Hearts are back when the presenter resumes." }
      : phase === "between"
        ? {
            title: "Next presenter coming up",
            body: outOfHearts ? "You have no hearts left, but stay for the show." : "Save your hearts for them.",
          }
        : { title: "Waiting for the first presenter", body: "Keep this tab open. The heart button appears when someone is on stage." };
  return (
    <div className="flex flex-col items-center gap-3">
      <div className="h-10 w-10 animate-spin rounded-full border-2 border-rose-400/40 border-t-rose-500" aria-hidden />
      <p className="text-lg font-semibold text-fg-secondary">{copy.title}</p>
      <p className="max-w-xs text-sm text-fg-muted">{copy.body}</p>
    </div>
  );
}
