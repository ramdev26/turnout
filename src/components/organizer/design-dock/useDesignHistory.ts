import { useCallback, useReducer, useRef } from 'react';
import type { LandingDesignValue } from '../../../themes/landingDesign.types';

export const MAX_DESIGN_HISTORY = 50;
const COALESCE_WINDOW_MS = 800;

type DesignUpdate = LandingDesignValue | ((current: LandingDesignValue) => LandingDesignValue);

export type DesignCommitOptions = {
  /** Rapid commits sharing a key (colour drags, sliders) collapse into one undo step. */
  coalesceKey?: string;
};

export function useDesignHistory(
  design: LandingDesignValue,
  onDesignChange: (next: LandingDesignValue) => void,
) {
  const currentRef = useRef(design);
  currentRef.current = design;
  const onChangeRef = useRef(onDesignChange);
  onChangeRef.current = onDesignChange;

  const pastRef = useRef<LandingDesignValue[]>([]);
  const futureRef = useRef<LandingDesignValue[]>([]);
  const lastCommitRef = useRef<{ key: string; at: number } | null>(null);
  const [, bump] = useReducer((n: number) => n + 1, 0);

  const apply = useCallback((next: LandingDesignValue) => {
    currentRef.current = next;
    onChangeRef.current(next);
  }, []);

  const commit = useCallback(
    (update: DesignUpdate, options?: DesignCommitOptions) => {
      const before = currentRef.current;
      const next = typeof update === 'function' ? update(before) : update;
      if (next === before) return;

      const key = options?.coalesceKey;
      const now = Date.now();
      const last = lastCommitRef.current;
      const coalesce = !!key && !!last && last.key === key && now - last.at < COALESCE_WINDOW_MS;

      if (!coalesce) {
        pastRef.current.push(before);
        if (pastRef.current.length > MAX_DESIGN_HISTORY) pastRef.current.shift();
      }
      futureRef.current = [];
      lastCommitRef.current = key ? { key, at: now } : null;
      apply(next);
      bump();
    },
    [apply],
  );

  const undo = useCallback(() => {
    const previous = pastRef.current.pop();
    if (!previous) return;
    futureRef.current.push(currentRef.current);
    if (futureRef.current.length > MAX_DESIGN_HISTORY) futureRef.current.shift();
    lastCommitRef.current = null;
    apply(previous);
    bump();
  }, [apply]);

  const redo = useCallback(() => {
    const next = futureRef.current.pop();
    if (!next) return;
    pastRef.current.push(currentRef.current);
    if (pastRef.current.length > MAX_DESIGN_HISTORY) pastRef.current.shift();
    lastCommitRef.current = null;
    apply(next);
    bump();
  }, [apply]);

  return {
    commit,
    undo,
    redo,
    canUndo: pastRef.current.length > 0,
    canRedo: futureRef.current.length > 0,
  };
}
