import { applyPatches, enablePatches, produceWithPatches, type Draft, type Patch } from 'immer';
import type { PostDocument } from './types';

enablePatches();

/** A reversible change to a document. */
export interface Command {
  readonly label: string;
  do(doc: PostDocument): PostDocument;
  undo(doc: PostDocument): PostDocument;
}

export interface SerializedCommand {
  label: string;
  patches: Patch[];
  inverse: Patch[];
  ts: number;
  mergeKey?: string;
}

/** Command backed by Immer patches. JSON serializable, so history survives reload. */
export class PatchCommand implements Command {
  readonly label: string;
  patches: Patch[];
  inverse: Patch[];
  ts: number;
  mergeKey?: string;
  /** Estimated memory in bytes (JSON length * 2). */
  size: number;

  constructor(label: string, patches: Patch[], inverse: Patch[], mergeKey?: string, ts = Date.now()) {
    this.label = label;
    this.patches = patches;
    this.inverse = inverse;
    this.mergeKey = mergeKey;
    this.ts = ts;
    this.size = estimateSize(patches) + estimateSize(inverse);
  }

  do(doc: PostDocument): PostDocument {
    return applyPatches(doc, this.patches);
  }

  undo(doc: PostDocument): PostDocument {
    return applyPatches(doc, this.inverse);
  }

  /** Fold a following command into this one (continuous gesture). */
  absorb(next: PatchCommand): void {
    this.patches = [...this.patches, ...next.patches];
    this.inverse = [...next.inverse, ...this.inverse];
    this.ts = next.ts;
    this.size = estimateSize(this.patches) + estimateSize(this.inverse);
  }

  toJSON(): SerializedCommand {
    return {
      label: this.label,
      patches: this.patches,
      inverse: this.inverse,
      ts: this.ts,
      mergeKey: this.mergeKey,
    };
  }

  static fromJSON(s: SerializedCommand): PatchCommand {
    return new PatchCommand(s.label, s.patches, s.inverse, s.mergeKey, s.ts);
  }
}

function estimateSize(p: Patch[]): number {
  try {
    return JSON.stringify(p).length * 2;
  } catch {
    return 1024;
  }
}

/** Build a command from a recipe that mutates a draft. Returns null when the recipe changed nothing. */
export function makeCommand(
  doc: PostDocument,
  label: string,
  recipe: (draft: Draft<PostDocument>) => void,
  mergeKey?: string,
): { next: PostDocument; command: PatchCommand } | null {
  const [next, patches, inverse] = produceWithPatches(doc, recipe);
  if (!patches.length) return null;
  return { next, command: new PatchCommand(label, patches, inverse, mergeKey) };
}

export interface HistoryOptions {
  /** Max total estimated bytes of all entries. */
  maxBytes: number;
  /** Max number of entries. */
  maxEntries: number;
  /** Commands with the same mergeKey within this window are merged. */
  mergeWindowMs: number;
}

export const DEFAULT_HISTORY_OPTIONS: HistoryOptions = {
  maxBytes: 32 * 1024 * 1024,
  maxEntries: 2000,
  mergeWindowMs: 800,
};

export interface SerializedHistory {
  past: SerializedCommand[];
  future: SerializedCommand[];
}

/** Undo / redo stacks. Pure data structure: callers pass the doc in and get the doc out. */
export class History {
  past: PatchCommand[] = [];
  future: PatchCommand[] = [];
  private bytes = 0;
  readonly opts: HistoryOptions;

  constructor(opts: Partial<HistoryOptions> = {}) {
    this.opts = { ...DEFAULT_HISTORY_OPTIONS, ...opts };
  }

  get canUndo(): boolean {
    return this.past.length > 0;
  }

  get canRedo(): boolean {
    return this.future.length > 0;
  }

  /** Label of the step undo would revert, for tooltips. */
  get undoLabel(): string | null {
    return this.past[this.past.length - 1]?.label ?? null;
  }

  get redoLabel(): string | null {
    return this.future[this.future.length - 1]?.label ?? null;
  }

  get totalBytes(): number {
    return this.bytes;
  }

  push(cmd: PatchCommand): void {
    this.future = [];
    const last = this.past[this.past.length - 1];
    if (
      last &&
      cmd.mergeKey &&
      last.mergeKey === cmd.mergeKey &&
      // Per-gesture keys ("gesture:...") are unique and sealed on pointer up, so they always merge,
      // even if the pointer pauses mid-drag. Reused keys (nudge, sliders) merge inside the time window.
      (cmd.mergeKey.startsWith('gesture:') || cmd.ts - last.ts <= this.opts.mergeWindowMs)
    ) {
      this.bytes -= last.size;
      last.absorb(cmd);
      this.bytes += last.size;
    } else {
      this.past.push(cmd);
      this.bytes += cmd.size;
    }
    this.trim();
  }

  /** Stop merging into the last entry (call on pointer up). */
  seal(): void {
    const last = this.past[this.past.length - 1];
    if (last) last.mergeKey = undefined;
  }

  undo(doc: PostDocument): PostDocument {
    const cmd = this.past.pop();
    if (!cmd) return doc;
    this.bytes -= cmd.size;
    this.future.push(cmd);
    return cmd.undo(doc);
  }

  redo(doc: PostDocument): PostDocument {
    const cmd = this.future.pop();
    if (!cmd) return doc;
    this.past.push(cmd);
    this.bytes += cmd.size;
    this.trim();
    return cmd.do(doc);
  }

  clear(): void {
    this.past = [];
    this.future = [];
    this.bytes = 0;
  }

  private trim(): void {
    while (
      this.past.length > 1 &&
      (this.bytes > this.opts.maxBytes || this.past.length > this.opts.maxEntries)
    ) {
      const dropped = this.past.shift()!;
      this.bytes -= dropped.size;
    }
  }

  toJSON(): SerializedHistory {
    return { past: this.past.map((c) => c.toJSON()), future: this.future.map((c) => c.toJSON()) };
  }

  static fromJSON(s: SerializedHistory | null | undefined, opts?: Partial<HistoryOptions>): History {
    const h = new History(opts);
    if (!s) return h;
    h.past = s.past.map(PatchCommand.fromJSON);
    h.future = s.future.map(PatchCommand.fromJSON);
    h.bytes = h.past.reduce((a, c) => a + c.size, 0);
    h.seal();
    return h;
  }
}
