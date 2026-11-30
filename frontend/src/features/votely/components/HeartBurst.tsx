"use client";

import { AnimatePresence, motion } from "framer-motion";
import { memo, useMemo } from "react";
import { HeartIcon } from "@/features/votely/components/HeartIcon";
import type { HeartBurstItem } from "@/features/votely/hooks/useVotelyHost";

const RISE_SECONDS = 3.2;
/** Hearts from one vote leave at slightly different times instead of as a block. */
const MAX_START_DELAY_SECONDS = 0.6;
const HEART_COLORS = ["text-rose-500", "text-pink-500", "text-red-500", "text-fuchsia-500"];

/** Stable pseudo-random numbers from the vote id, so re-renders do not move a heart. */
function seeded(id: string, salt: number): number {
  let h = 2166136261 ^ salt;
  for (let i = 0; i < id.length; i += 1) {
    h = Math.imul(h ^ id.charCodeAt(i), 16777619);
  }
  return ((h >>> 0) % 1000) / 1000;
}

const FloatingHeart = memo(function FloatingHeart({
  id,
  onDone,
}: {
  id: string;
  onDone: (id: string) => void;
}) {
  const look = useMemo(
    () => ({
      left: 8 + seeded(id, 1) * 84,
      size: 36 + seeded(id, 2) * 44,
      drift: (seeded(id, 3) - 0.5) * 140,
      tilt: (seeded(id, 4) - 0.5) * 40,
      delay: seeded(id, 6) * MAX_START_DELAY_SECONDS,
      color: HEART_COLORS[Math.floor(seeded(id, 5) * HEART_COLORS.length)],
    }),
    [id],
  );

  return (
    <motion.div
      className={`absolute bottom-0 ${look.color} drop-shadow-[0_6px_16px_rgb(244_63_94/0.35)]`}
      style={{ left: `${look.left}%`, width: look.size, height: look.size }}
      initial={{ y: 40, x: 0, opacity: 0, scale: 0.4, rotate: 0 }}
      animate={{
        y: "-75vh",
        x: look.drift,
        opacity: [0, 1, 1, 0],
        scale: [0.4, 1.15, 1, 0.9],
        rotate: look.tilt,
      }}
      transition={{
        duration: RISE_SECONDS,
        delay: look.delay,
        ease: "easeOut",
        times: [0, 0.15, 0.7, 1],
      }}
      onAnimationComplete={() => onDone(id)}
    >
      <HeartIcon className="h-full w-full" />
    </motion.div>
  );
});

/** Full-screen layer of hearts that float up and fade; each vote sends a random few. */
export function HeartBurst({
  items,
  onDone,
}: {
  items: HeartBurstItem[];
  onDone: (id: string) => void;
}) {
  return (
    <div className="pointer-events-none fixed inset-0 z-30 overflow-hidden" aria-hidden>
      <AnimatePresence>
        {items.map((item) => (
          <FloatingHeart key={item.id} id={item.id} onDone={onDone} />
        ))}
      </AnimatePresence>
    </div>
  );
}
