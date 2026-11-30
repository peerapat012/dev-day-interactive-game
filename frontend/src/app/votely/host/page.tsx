import type { Metadata } from "next";
import { VotelyHostScreen } from "@/features/votely/components/VotelyHostScreen";

export const metadata: Metadata = {
  title: "Votely Host — Word Cloud Game",
  description: "Run presentations with live heart votes, a timer, and a score dashboard",
};

export default function VotelyHostPage() {
  return <VotelyHostScreen />;
}
