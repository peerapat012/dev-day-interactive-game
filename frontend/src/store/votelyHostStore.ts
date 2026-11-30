import { create } from "zustand";
import { persist } from "zustand/middleware";

const STORAGE_KEY = "word-cloud-votely-host";

interface VotelyHostState {
  roomId: string;
  roomRowId: string;
  setRoom: (roomId: string, roomRowId: string) => void;
  clearRoom: () => void;
}

export const useVotelyHostStore = create<VotelyHostState>()(
  persist(
    (set) => ({
      roomId: "",
      roomRowId: "",
      setRoom: (roomId, roomRowId) => set({ roomId, roomRowId }),
      clearRoom: () => set({ roomId: "", roomRowId: "" }),
    }),
    { name: STORAGE_KEY },
  ),
);
