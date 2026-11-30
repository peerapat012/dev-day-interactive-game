import { HOST_PATH, QUIZ_HOST_PATH, VOTELY_HOST_PATH } from "@/lib/hostPaths";
import type { RoomMode } from "@/types/quiz";

const HOST_PATHS: Record<RoomMode, string> = {
  wordcloud: HOST_PATH,
  quiz: QUIZ_HOST_PATH,
  votely: VOTELY_HOST_PATH,
};

const LABELS: Record<RoomMode, string> = {
  wordcloud: "Word Cloud",
  quiz: "Quiz",
  votely: "Votely",
};

/** In-place switching only runs between word cloud and quiz (ADR 0035). */
export function otherMode(mode: RoomMode): RoomMode {
  return mode === "quiz" ? "wordcloud" : "quiz";
}

export function hostPathForMode(mode: RoomMode): string {
  return HOST_PATHS[mode];
}

export function modeLabel(mode: RoomMode): string {
  return LABELS[mode];
}

export function parseRoomMode(value: unknown): RoomMode {
  return value === "quiz" || value === "votely" ? value : "wordcloud";
}
