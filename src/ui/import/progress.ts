/** Import progress, shared between the import flow and the progress indicator. */
import { create } from 'zustand';

export interface ImportProgress {
  active: boolean;
  done: number;
  total: number;
}

export const useImportProgress = create<ImportProgress>()(() => ({ active: false, done: 0, total: 0 }));
