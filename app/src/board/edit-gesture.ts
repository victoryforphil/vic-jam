// One continuous edit (a slider drag, a color-plane drag, typed digits) previews live and commits once.
// Escape discards it. After a cancel the rest of the drag is ignored until the pointer is released,
// so a still-held slider cannot quietly start a new edit.

export interface GestureSink<T> {
  /** An undefined value restores the committed state. */
  preview: (value?: T) => void;
  commit: (value: T) => void;
}

export function editGesture<T>(sink: GestureSink<T>) {
  let live: T | undefined;
  let ignoring = false;
  return {
    get active() { return live !== undefined; },
    get value() { return live; },
    update(value: T) {
      if (ignoring) return;
      live = value;
      sink.preview(value);
    },
    /** Release, blur or Enter. Returns whether a history entry was written. */
    commit() {
      ignoring = false;
      if (live === undefined) return false;
      const value = live;
      live = undefined;
      sink.preview(undefined);
      sink.commit(value);
      return true;
    },
    /**
     * Escape, or closing without a release. Returns whether there was anything to discard.
     * Pass `false` when the user is still typing and the next valid value should start a new edit.
     */
    cancel(ignoreRest = true) {
      const was = live !== undefined;
      ignoring = ignoreRest && (was || ignoring);
      live = undefined;
      if (was) sink.preview(undefined);
      return was;
    },
  };
}

export type EditGesture<T> = ReturnType<typeof editGesture<T>>;

/** The number a typed field commits, or undefined when the text must be rejected without a write. */
export function typedNumber(text: string, min: number, max: number, integer = true): number | undefined {
  if (!text.trim()) return;
  const value = Number(text);
  if (!Number.isFinite(value) || value < min || value > max) return;
  return integer && !Number.isInteger(value) ? undefined : value;
}
