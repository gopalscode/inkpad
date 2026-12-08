type Runner = () => void;
let active: Runner | null = null;

export interface Signal<T> {
  value: T;
  peek(): T;
}

export function signal<T>(initial: T): Signal<T> {
  let v = initial;
  const subs = new Set<Runner>();
  return {
    get value() {
      if (active) subs.add(active);
      return v;
    },
    set value(next: T) {
      if (Object.is(next, v)) return;
      v = next;
      for (const s of [...subs]) s();
    },
    peek: () => v,
  };
}

/** Runs fn now and again whenever a signal it read changes. Returns a stop function. */
export function effect(fn: () => void): () => void {
  let stopped = false;
  const run: Runner = () => {
    if (stopped) return;
    const prev = active;
    active = run;
    try {
      fn();
    } finally {
      active = prev;
    }
  };
  run();
  return () => {
    stopped = true;
  };
}
