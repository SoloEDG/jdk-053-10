import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Frame } from '../../../shared/document';
import { focusScore } from '../../composite/lib/focusScore';
import { decodeFrame } from '../../sequence/lib/decodeFrame';
import { demoStack, importStack } from '../../sequence/model/loadStack';
import { defaultPhaseConfig, type PhaseConfig, type PhaseResult, type WorkerOutcome } from './types';
import type { WorkerFrame } from './phase.worker';

function sharpness(frame: Frame): number {
  const scores = focusScore(frame);
  let sum = 0;
  for (let i = 0; i < scores.length; i++) sum += scores[i];
  return sum / scores.length;
}

/** Assign pre/in/post/check roles from frame order + sharpness (demo stack maps cleanly). */
function autoRoles(frames: Frame[], dzUm: number): Partial<PhaseConfig> {
  if (frames.length === 0) return {};
  const ranked = frames
    .map((frame, index) => ({ frame, index, score: sharpness(frame) }))
    .sort((a, b) => b.score - a.score);
  const inEntry = ranked[0];
  const inOrder = frames.indexOf(inEntry.frame);
  const byOrder = [...frames].map((frame, index) => ({ frame, index }));
  const before = byOrder[Math.max(0, inOrder - 1)];
  const after = byOrder[Math.min(frames.length - 1, inOrder + 1)];
  // Prefer the frame immediately before focus in capture order as 焦前.
  const preEntry = inOrder > 0 ? before : after;
  const postEntry = inOrder < frames.length - 1 ? after : before;

  let checkId: string | null = null;
  let zCheckUm = dzUm * 2;
  const leftovers = frames.filter(f => f.id !== inEntry.frame.id && f.id !== preEntry.frame.id && f.id !== postEntry.frame.id);
  if (leftovers.length > 0) {
    const check = leftovers.map(frame => ({ frame, score: sharpness(frame) })).sort((a, b) => a.score - b.score)[0].frame;
    checkId = check.id;
    const checkOrder = frames.indexOf(check);
    zCheckUm = (checkOrder - inOrder) * dzUm || -dzUm * 2;
  }
  return {
    inId: inEntry.frame.id,
    preId: preEntry.frame.id,
    postId: postEntry.frame.id,
    checkId,
    zCheckUm,
  };
}

export function usePhaseEngine() {
  const [frames, setFrames] = useState<Frame[]>([]);
  const [config, setConfig] = useState<PhaseConfig>(defaultPhaseConfig);
  const [result, setResult] = useState<PhaseResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [loadingFrames, setLoadingFrames] = useState(true);
  const [error, setError] = useState('');

  const workerRef = useRef<Worker | null>(null);
  const revisionRef = useRef(0);
  const initKeyRef = useRef('');
  const configRef = useRef(config);
  configRef.current = config;
  const timerRef = useRef<number | null>(null);

  // Load the bundled demo stack on mount.
  useEffect(() => {
    let cancelled = false;
    void demoStack()
      .then(loaded => {
        if (cancelled) return;
        setFrames(loaded);
        setConfig(prev => ({ ...prev, ...autoRoles(loaded, prev.dzUm) }));
      })
      .catch(cause => {
        if (!cancelled) setError(cause instanceof Error ? cause.message : '示例照片加载失败。');
      })
      .finally(() => {
        if (!cancelled) setLoadingFrames(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Create the worker once.
  useEffect(() => {
    const worker = new Worker(new URL('./phase.worker.ts', import.meta.url), { type: 'module' });
    workerRef.current = worker;
    worker.addEventListener('message', (event: MessageEvent<WorkerOutcome>) => {
      const data = event.data;
      if (data.type === 'error') {
        setBusy(false);
        setError(data.message);
        return;
      }
      if (data.type === 'result' && data.revision === revisionRef.current) {
        setResult(data);
        setBusy(false);
        setError('');
      }
    });
    worker.addEventListener('error', event => {
      setBusy(false);
      setError(event.message || '相位线程运行失败。');
    });
    return () => {
      worker.terminate();
      workerRef.current = null;
    };
  }, []);

  // Push frames to the worker whenever the set changes.
  useEffect(() => {
    const worker = workerRef.current;
    if (!worker || frames.length === 0) return;
    const key = frames.map(f => f.id).join('|');
    if (key === initKeyRef.current) return;
    initKeyRef.current = key;
    const payload: WorkerFrame[] = frames.map(f => ({
      id: f.id,
      name: f.name,
      width: f.width,
      height: f.height,
      pixels: f.pixels,
    }));
    worker.postMessage({ type: 'init', frames: payload });
  }, [frames]);

  const postRun = useCallback((cfg: PhaseConfig) => {
    const worker = workerRef.current;
    if (!worker) return;
    if (!cfg.preId || !cfg.inId || !cfg.postId) return;
    const revision = ++revisionRef.current;
    setBusy(true);
    worker.postMessage({ type: 'run', revision, config: cfg });
  }, []);

  // Debounced auto re-run on configuration changes.
  useEffect(() => {
    if (frames.length === 0) return;
    if (!config.preId || !config.inId || !config.postId) return;
    if (timerRef.current) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => postRun(configRef.current), 260);
    return () => {
      if (timerRef.current) window.clearTimeout(timerRef.current);
    };
  }, [config, frames.length, postRun]);

  const patchConfig = useCallback((patch: Partial<PhaseConfig>) => {
    setConfig(prev => ({ ...prev, ...patch }));
  }, []);

  const runNow = useCallback(() => {
    if (timerRef.current) window.clearTimeout(timerRef.current);
    postRun(configRef.current);
  }, [postRun]);

  const importSequence = useCallback(async (files: File[]) => {
    const loaded = await importStack(files);
    setFrames(loaded);
    initKeyRef.current = ''; // force re-init in the frames effect
    setConfig(prev => ({ ...defaultPhaseConfig, ...autoRoles(loaded, prev.dzUm) }));
    setResult(null);
  }, []);

  const replaceCheckFile = useCallback(async (file: File) => {
    const frame = await decodeFrame(file, file.name, 48_000_000);
    setFrames(prev => [...prev, frame]);
    initKeyRef.current = '';
    setConfig(prev => ({ ...prev, checkId: frame.id }));
    return frame;
  }, []);

  const selectCheckFrame = useCallback((id: string | null) => {
    setConfig(prev => ({ ...prev, checkId: id }));
  }, []);

  const frameById = useMemo(() => {
    const map = new Map(frames.map(f => [f.id, f]));
    return (id: string | null | undefined) => (id ? map.get(id) : undefined);
  }, [frames]);

  return {
    frames,
    config,
    patchConfig,
    runNow,
    result,
    busy,
    loadingFrames,
    error,
    setError,
    importSequence,
    replaceCheckFile,
    selectCheckFrame,
    frameById,
  };
}
