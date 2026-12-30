import { Timestamp } from "firebase/firestore";

export interface FreightForwardCounts {
  inProcess: number;
  next7Days: number;
  movement: number;
  splitManifest: number;
  completedCount: number;
  incompleteCount: number;
  updatedAt?: Timestamp;
}

export type FreightForwardCountsKey = keyof Omit<
  FreightForwardCounts,
  "updatedAt"
>;
