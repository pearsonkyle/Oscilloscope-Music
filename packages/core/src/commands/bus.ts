import type { Project } from '../project/schema.js';

/** Where project state lives. The web app backs this with Zustand; Node uses memoryStore. */
export interface StateStore {
  get(): Project;
  set(next: Project): void;
}

export const memoryStore = (initial: Project): StateStore => {
  let state = initial;
  return { get: () => state, set: (next) => void (state = next) };
};

export interface HistoryEntry {
  readonly id: number;
  readonly label: string;
  readonly before: Project;
  readonly after: Project;
}

export interface Mutation<R> {
  readonly label: string;
  readonly state: Project;
  readonly result: R;
}

/**
 * Single choke point for every state change. Each mutation records before/after snapshots
 * (state is immutable), which gives global undo/redo for UI, assistant and MCP alike.
 */
export class CommandBus {
  private readonly undoStack: HistoryEntry[] = [];
  private readonly redoStack: HistoryEntry[] = [];
  private readonly listeners = new Set<() => void>();
  private seq = 0;
  /** Open gesture (a drag): its changes merge into one history entry. 0 = none. */
  private gesture = 0;
  private gestureEntry: number | null = null;
  private gestureSeq = 0;

  constructor(
    private readonly store: StateStore,
    private readonly limit = 200,
  ) {}

  get state(): Project {
    return this.store.get();
  }
  get canUndo(): boolean {
    return this.undoStack.length > 0;
  }
  get canRedo(): boolean {
    return this.redoStack.length > 0;
  }
  get history(): readonly HistoryEntry[] {
    return this.undoStack;
  }

  /** Apply a pure state transition and record it. Returns the history id for targeted undo cards. */
  execute<R>(fn: (state: Project) => Mutation<R>): { result: R; historyId: number } {
    const before = this.store.get();
    const { label, state, result } = fn(before);
    const last = this.undoStack.at(-1);
    if (this.gesture && this.gestureEntry !== null && last?.id === this.gestureEntry) {
      // Same drag: keep the state from before it started, move the end point.
      this.store.set(state);
      this.undoStack[this.undoStack.length - 1] = { ...last, after: state };
      this.redoStack.length = 0;
      this.emit();
      return { result, historyId: last.id };
    }
    const id = ++this.seq;
    if (this.gesture) this.gestureEntry = id;
    this.store.set(state);
    this.undoStack.push({ id, label, before, after: state });
    if (this.undoStack.length > this.limit) this.undoStack.shift();
    this.redoStack.length = 0;
    this.emit();
    return { result, historyId: id };
  }

  /**
   * Start a gesture (a slider or handle drag): every change until endGesture() is one undo
   * step. Calling it again starts a new gesture.
   */
  beginGesture(): void {
    this.gesture = ++this.gestureSeq;
    this.gestureEntry = null;
  }

  endGesture(): void {
    this.gesture = 0;
    this.gestureEntry = null;
  }

  undo(): HistoryEntry | null {
    const entry = this.undoStack.pop();
    if (!entry) return null;
    this.store.set(entry.before);
    this.redoStack.push(entry);
    this.emit();
    return entry;
  }

  redo(): HistoryEntry | null {
    const entry = this.redoStack.pop();
    if (!entry) return null;
    this.store.set(entry.after);
    this.undoStack.push(entry);
    this.emit();
    return entry;
  }

  /** Undo everything back to and including history entry `id` (ToolCallCard "Undo"). */
  undoTo(id: number): boolean {
    if (!this.undoStack.some((e) => e.id === id)) return false;
    while (this.undoStack.length && this.undoStack.at(-1)!.id >= id) this.undo();
    return true;
  }

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => void this.listeners.delete(fn);
  }

  private emit(): void {
    for (const fn of this.listeners) fn();
  }
}
