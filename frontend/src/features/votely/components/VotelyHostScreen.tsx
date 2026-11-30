"use client";

import { AnimatePresence, motion } from "framer-motion";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { HeartBurst } from "@/features/votely/components/HeartBurst";
import { HeartIcon } from "@/features/votely/components/HeartIcon";
import { PresenterSetupForm } from "@/features/votely/components/PresenterSetupForm";
import { VotelyScoreboard } from "@/features/votely/components/VotelyScoreboard";
import { useVotelyHost, type VotelyHost } from "@/features/votely/hooks/useVotelyHost";
import {
  HEART_QUOTA,
  countHeartsByPresenter,
  currentPresenter,
  formatDuration,
  nextAutoPresenter,
  presentingDurationMs,
  sortPresenters,
  waitingPresenters,
  type Presenter,
} from "@/lib/votelyWorkflow";
import { confirmDialog } from "@/shared/feedback/dialogStore";
import { Button } from "@/shared/ui/Button";
import { RoomJoinPanel } from "@/shared/ui/RoomJoinPanel";
import { ArrowLeftIcon } from "@/shared/ui/icons";

const TICK_MS = 500;

function useNow(active: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    const id = window.setInterval(() => setNow(Date.now()), TICK_MS);
    return () => window.clearInterval(id);
  }, [active]);
  return now;
}

export function VotelyHostScreen() {
  const router = useRouter();
  const host = useVotelyHost();
  const [showDashboard, setShowDashboard] = useState(false);
  const { phase } = host.state;
  const now = useNow(phase === "presenting" || showDashboard || phase === "finished");

  if (!host.ready) {
    return (
      <div className="flex min-h-dvh items-center justify-center text-sm text-fg-muted">
        Preparing Votely host…
      </div>
    );
  }

  if (host.error || !host.roomId) {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center gap-4 px-4 text-center">
        <p className="text-sm text-danger">{host.error ?? "Could not open Votely host."}</p>
        <Button type="button" onClick={() => router.replace("/")}>
          Back to home
        </Button>
      </div>
    );
  }

  function handleClose() {
    void confirmDialog({
      title: "Close this room?",
      message: "Guests will be removed and the room link will stop working.",
      confirmLabel: "Close room",
      tone: "danger",
    }).then((ok) => {
      if (ok) void host.closeRoom().then(() => router.replace("/"));
    });
  }

  function handleStartOver() {
    void confirmDialog({
      title: "Start a new session?",
      message: "This room closes and a fresh room code is created. Scores from this room are cleared from the screen.",
      confirmLabel: "Start new session",
      tone: "danger",
    }).then((ok) => {
      if (ok) {
        setShowDashboard(false);
        void host.startOver();
      }
    });
  }

  return (
    <div className="relative mx-auto flex min-h-dvh w-full max-w-6xl flex-col gap-6 px-4 pb-10 pt-[max(1rem,env(safe-area-inset-top))] sm:px-6 sm:pt-6">
      <header className="flex flex-wrap items-center gap-3 pr-14">
        <Button
          type="button"
          variant="ghost"
          onClick={() => router.push("/")}
          className="min-h-10 px-3"
          aria-label="Back to home"
        >
          <ArrowLeftIcon />
        </Button>
        <div className="flex items-center gap-2">
          <HeartIcon className="size-6 text-rose-500" />
          <p className="text-lg font-bold tracking-tight text-fg">Votely</p>
        </div>
        <p className="rounded-full border border-line bg-surface px-3 py-1 font-mono text-sm font-semibold tracking-[0.15em] text-primary-text">
          {host.roomId}
        </p>
        <p className="text-sm text-fg-muted tabular-nums">
          {host.guestCount} guest{host.guestCount === 1 ? "" : "s"}
        </p>
        <div className="ml-auto flex gap-2">
          {phase === "presenting" || phase === "between" ? (
            <Button
              type="button"
              variant="ghost"
              className="min-h-10"
              onClick={() => setShowDashboard((v) => !v)}
            >
              Dashboard
            </Button>
          ) : null}
          <Button type="button" variant="ghost" className="min-h-10" onClick={handleStartOver}>
            New session
          </Button>
          <Button
            type="button"
            variant="ghost"
            className="min-h-10 border-danger/30 text-danger"
            onClick={handleClose}
            disabled={host.busy}
          >
            Close room
          </Button>
        </div>
      </header>

      <AnimatePresence mode="wait" initial={false}>
        <motion.main
          key={phase}
          className="flex flex-1 flex-col"
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -6 }}
          transition={{ duration: 0.25 }}
        >
          {phase === "setup" ? <SetupPhase host={host} /> : null}
          {phase === "lobby" ? <LobbyPhase host={host} /> : null}
          {phase === "presenting" ? <StagePhase host={host} now={now} /> : null}
          {phase === "between" ? <BetweenPhase host={host} now={now} /> : null}
          {phase === "finished" ? <FinishedPhase host={host} now={now} /> : null}
        </motion.main>
      </AnimatePresence>

      <AnimatePresence>
        {showDashboard && phase !== "finished" ? (
          <motion.div
            className="fixed inset-0 z-40 flex items-start justify-center overflow-y-auto bg-black/50 p-4 backdrop-blur-sm sm:items-center"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setShowDashboard(false)}
          >
            <motion.section
              role="dialog"
              aria-label="Vote dashboard"
              className="w-full max-w-2xl rounded-3xl border border-line bg-background p-6"
              initial={{ y: 16, scale: 0.98 }}
              animate={{ y: 0, scale: 1 }}
              exit={{ y: 8, opacity: 0 }}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="mb-4 flex items-center justify-between">
                <h2 className="text-xl font-bold text-fg">Scores so far</h2>
                <Button type="button" variant="ghost" className="min-h-10" onClick={() => setShowDashboard(false)}>
                  Close
                </Button>
              </div>
              <VotelyScoreboard presenters={host.state.presenters} votes={host.votes} nowMs={now} />
            </motion.section>
          </motion.div>
        ) : null}
      </AnimatePresence>

      {phase === "presenting" ? (
        <HeartBurst items={host.bursts} onDone={host.removeBurst} />
      ) : null}
    </div>
  );
}

function SetupPhase({ host }: { host: VotelyHost }) {
  return (
    <section className="mx-auto w-full max-w-3xl">
      <h1 className="text-3xl font-bold tracking-tight text-fg">Who is presenting?</h1>
      <p className="mt-2 text-fg-muted">
        Add each presenter with their order, name, and idea topic. Guests get {HEART_QUOTA} hearts
        each to give during the session.
      </p>
      <div className="mt-6">
        <PresenterSetupForm
          initial={host.state.presenters}
          saving={host.busy}
          onSave={host.actions.savePresenters}
        />
      </div>
    </section>
  );
}

function OrderModeToggle({ host }: { host: VotelyHost }) {
  const options = [
    { value: "auto", label: "Auto order" },
    { value: "manual", label: "Host picks" },
  ] as const;
  return (
    <div role="radiogroup" aria-label="Presentation order" className="flex rounded-full border border-line bg-surface p-1">
      {options.map((o) => {
        const active = host.state.orderMode === o.value;
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={active}
            disabled={host.busy}
            onClick={() => host.actions.setOrderMode(o.value)}
            className={`min-h-10 flex-1 rounded-full px-4 text-sm font-medium transition-colors ${
              active ? "bg-primary text-primary-fg" : "text-fg-muted hover:text-fg"
            }`}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

function PresenterQueue({
  host,
  presenters,
}: {
  host: VotelyHost;
  presenters: Presenter[];
}) {
  const manual = host.state.orderMode === "manual";
  const next = nextAutoPresenter(host.state);
  return (
    <ol className="flex flex-col gap-2">
      {presenters.map((p) => {
        const done = p.startedAtMs !== null;
        const isNext = !manual && next?.id === p.id;
        return (
          <li
            key={p.id}
            className={`flex items-center gap-3 rounded-2xl border px-4 py-3 ${
              isNext ? "border-primary/50 bg-primary-soft" : "border-line bg-surface"
            } ${done ? "opacity-50" : ""}`}
          >
            <span className="w-8 shrink-0 text-center font-mono text-sm font-semibold text-fg-muted tabular-nums">
              {p.order}
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate font-semibold text-fg">{p.name}</p>
              {p.idea ? <p className="truncate text-sm text-fg-muted">{p.idea}</p> : null}
            </div>
            {done ? (
              <span className="text-xs font-medium text-fg-muted">Done</span>
            ) : manual ? (
              <Button
                type="button"
                className="min-h-10 shrink-0 px-4"
                disabled={host.busy}
                onClick={() => host.actions.start(p.id)}
              >
                Start
              </Button>
            ) : isNext ? (
              <span className="text-xs font-semibold text-primary-text">Up next</span>
            ) : null}
          </li>
        );
      })}
    </ol>
  );
}

function StartNextButton({ host }: { host: VotelyHost }) {
  const next = nextAutoPresenter(host.state);
  if (host.state.orderMode !== "auto" || !next) return null;
  return (
    <Button type="button" className="w-full" disabled={host.busy} onClick={host.actions.startNext}>
      Start {next.name}
    </Button>
  );
}

function LobbyPhase({ host }: { host: VotelyHost }) {
  const presenters = sortPresenters(host.state.presenters);
  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,7fr)_minmax(0,3fr)]">
      <RoomJoinPanel roomId={host.roomId} />
      <section className="flex flex-col gap-4">
        <div className="flex items-end justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-fg">Lobby</h1>
            <p className="text-sm text-fg-muted">
              {presenters.length} presenter{presenters.length === 1 ? "" : "s"} ready. Guests get{" "}
              {HEART_QUOTA} hearts each.
            </p>
          </div>
          <Button type="button" variant="ghost" className="min-h-10" onClick={host.actions.editPresenters}>
            Edit list
          </Button>
        </div>
        <OrderModeToggle host={host} />
        <PresenterQueue host={host} presenters={presenters} />
        <StartNextButton host={host} />
      </section>
    </div>
  );
}

function StagePhase({ host, now }: { host: VotelyHost; now: number }) {
  const presenter = currentPresenter(host.state);
  if (!presenter) return null;
  const total = host.state.presenters.length;
  const position = sortPresenters(host.state.presenters).filter((p) => p.startedAtMs !== null).length;

  return (
    <section className="flex flex-1 flex-col items-center justify-center gap-8 py-6 text-center">
      <p className="text-sm font-semibold uppercase tracking-[0.2em] text-fg-muted">
        Now presenting · {position} of {total}
      </p>
      <div className="flex max-w-6xl flex-col gap-4">
        <h1 className="text-balance break-words text-6xl font-bold tracking-tight text-fg sm:text-8xl lg:text-9xl">
          {presenter.name}
        </h1>
        {presenter.idea ? (
          <p className="text-balance text-2xl text-fg-secondary sm:text-4xl lg:text-5xl">
            {presenter.idea}
          </p>
        ) : null}
      </div>

      <div className="min-w-44 rounded-3xl border border-line bg-surface px-8 py-5">
        <p className="text-xs font-semibold uppercase tracking-wide text-fg-muted">Time</p>
        <p className="mt-1 font-mono text-5xl font-bold tabular-nums text-fg" aria-live="off">
          {formatDuration(presentingDurationMs(presenter, now))}
        </p>
      </div>

      <Button
        type="button"
        variant="danger"
        className="min-w-56"
        disabled={host.busy}
        onClick={host.actions.endCurrent}
      >
        End {presenter.name}&rsquo;s turn
      </Button>
    </section>
  );
}

function BetweenPhase({ host, now }: { host: VotelyHost; now: number }) {
  const last = [...host.state.presenters]
    .filter((p) => p.endedAtMs !== null)
    .sort((a, b) => (b.endedAtMs ?? 0) - (a.endedAtMs ?? 0))[0];
  const hearts = last ? countHeartsByPresenter(host.votes).get(last.id) ?? 0 : 0;
  const waiting = waitingPresenters(host.state);

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <section className="flex flex-col justify-center gap-4 rounded-3xl border border-line bg-surface p-8 text-center">
        {last ? (
          <>
            <p className="text-sm font-semibold uppercase tracking-[0.2em] text-fg-muted">Turn ended</p>
            <h1 className="text-4xl font-bold tracking-tight text-fg">{last.name}</h1>
            <div className="flex justify-center gap-8">
              <div>
                <p className="text-xs uppercase tracking-wide text-fg-muted">Time</p>
                <p className="font-mono text-3xl font-bold tabular-nums text-fg">
                  {formatDuration(presentingDurationMs(last, now))}
                </p>
              </div>
              <div>
                <p className="text-xs uppercase tracking-wide text-rose-500">Hearts</p>
                <p className="flex items-center gap-1.5 text-3xl font-bold tabular-nums text-rose-500">
                  <HeartIcon className="size-7" />
                  {hearts}
                </p>
              </div>
            </div>
          </>
        ) : null}
      </section>
      <section className="flex flex-col gap-4">
        <div className="flex items-end justify-between gap-3">
          <h2 className="text-xl font-bold text-fg">
            {waiting.length} still to present
          </h2>
        </div>
        <OrderModeToggle host={host} />
        <PresenterQueue host={host} presenters={waiting} />
        <StartNextButton host={host} />
      </section>
    </div>
  );
}

function FinishedPhase({ host, now }: { host: VotelyHost; now: number }) {
  return (
    <section className="mx-auto w-full max-w-3xl">
      <div className="mb-6 text-center">
        <p className="text-sm font-semibold uppercase tracking-[0.2em] text-rose-500">Final results</p>
        <h1 className="mt-2 text-4xl font-bold tracking-tight text-fg">Heart dashboard</h1>
        <p className="mt-2 text-fg-muted tabular-nums">
          {host.votes.length} heart{host.votes.length === 1 ? "" : "s"} from {host.guestCount} guest
          {host.guestCount === 1 ? "" : "s"}
        </p>
      </div>
      <VotelyScoreboard presenters={host.state.presenters} votes={host.votes} nowMs={now} />
    </section>
  );
}
