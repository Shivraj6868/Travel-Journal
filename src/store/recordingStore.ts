import { create } from 'zustand';

interface RecordingState {
  tripId: string | null;
  pointsThisSession: number;
  error: string | null;
  patch: (p: Partial<RecordingState>) => void;
}

export const useRecordingStore = create<RecordingState>((set) => ({
  tripId: null,
  pointsThisSession: 0,
  error: null,
  patch: (p) => set(p),
}));
