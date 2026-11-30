/**
 * Turns each mode's live data into plain tables for the xlsx export. No React,
 * no file library: `shared/export/downloadXlsx.ts` writes these to a file.
 */
import { getSummaryTopicLabel } from "@/lib/hostSummaryState";
import { formatDuration, type VotelyRound } from "@/lib/votelyWorkflow";
import type { SummarizeResultItem } from "@/types/api";
import type { Entry, GroupStat } from "@/types/entry";
import type { QuestionDeck, QuizLeaderboardEntry } from "@/types/quiz";
import type { SavedRoundSnapshot } from "@/types/room";

export type SheetCell = string | number | Date | null;

export interface ExportSheet {
  name: string;
  header: string[];
  rows: SheetCell[][];
}

const NOT_PRESENTED = "Not presented";

/** One sheet, one row per presenter per round, so Excel can filter by round. */
export function votelyExportSheets(rounds: VotelyRound[]): ExportSheet[] {
  return [
    {
      name: "Results",
      header: ["Round", "Rank", "Order", "Presenter", "Idea topic", "Hearts", "Time"],
      rows: rounds.flatMap((round) =>
        round.results.map((r) => [
          round.round,
          r.rank,
          r.order,
          r.name,
          r.idea,
          r.hearts,
          r.durationMs === null ? NOT_PRESENTED : formatDuration(r.durationMs),
        ]),
      ),
    },
  ];
}

export function quizExportSheets(
  deck: QuestionDeck | null,
  leaderboard: QuizLeaderboardEntry[],
): ExportSheet[] {
  const total = deck?.questions.length ?? 0;
  return [
    {
      name: "Leaderboard",
      header: ["Rank", "Player", "Score", "Correct answers", "Questions"],
      rows: leaderboard.map((e) => [e.rank, e.displayName, e.score, e.correct, total]),
    },
  ];
}

export interface WordCloudExportInput {
  question: string;
  entries: Entry[];
  groups: GroupStat[];
  summaries: SummarizeResultItem[];
  savedRounds: SavedRoundSnapshot[];
}

function topicByGroup(summaries: SummarizeResultItem[]): Map<string, string> {
  return new Map(summaries.map((s) => [s.group, getSummaryTopicLabel(s)]));
}

function summaryRows(groups: GroupStat[], summaries: SummarizeResultItem[]): SheetCell[][] {
  const counts = new Map(groups.map((g) => [g.group, g.count]));
  return summaries.map((s, index) => [
    index + 1,
    getSummaryTopicLabel(s),
    counts.get(s.group) ?? 0,
    s.summary,
  ]);
}

/** Inputs and summary of the current round, plus every saved round. */
export function wordCloudExportSheets(input: WordCloudExportInput): ExportSheet[] {
  const topics = topicByGroup(input.summaries);
  const sheets: ExportSheet[] = [
    {
      name: "Inputs",
      header: ["Question", "Guest", "Phrase", "Topic", "Submitted at"],
      rows: [...input.entries]
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
        .map((e) => [
          input.question,
          e.name,
          e.input,
          // Groups outside the summarized top topics keep their classification label.
          topics.get(e.group) ?? e.group,
          e.createdAt ? new Date(e.createdAt) : null,
        ]),
    },
    {
      name: "Summary",
      header: ["Rank", "Topic", "Contributions", "Summary"],
      rows: summaryRows(input.groups, input.summaries),
    },
  ];

  if (input.savedRounds.length > 0) {
    sheets.push({
      name: "Saved rounds",
      header: ["Saved at", "Question", "Rank", "Topic", "Contributions", "Summary"],
      rows: input.savedRounds.flatMap((round) =>
        summaryRows(round.groups, round.summaries).map((row) => [
          new Date(round.savedAt),
          round.question ?? "",
          ...row,
        ]),
      ),
    });
  }
  return sheets;
}

/** e.g. `votely-77KXK5-2026-11-30-1415.xlsx`, in the host's local time. */
export function exportFileName(mode: string, roomCode: string, now: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  const stamp = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}`;
  const code = roomCode.replace(/[^A-Za-z0-9]/g, "") || "room";
  return `${mode}-${code}-${stamp}.xlsx`;
}
