import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Atom, Eraser, Layers, Loader2 } from 'lucide-react';
import { usePhaseEngine } from '../model/usePhaseEngine';
import { evaluatePair, withWavelength } from '../lib/connectivity';
import { ParameterPanel } from './ParameterPanel';
import { PhaseCanvas } from './PhaseCanvas';
import { PairPanel } from './PairPanel';
import { DomainPanel } from './DomainPanel';
import { VerifyPanel } from './VerifyPanel';
import { ExportPanel } from './ExportPanel';
import type { ConnectionCandidate, Point, ViewMode } from '../model/types';
import '../phase.css';

const VIEW_TABS: Array<{ id: ViewMode; label: string }> = [
  { id: 'composite', label: '相位合成图' },
  { id: 'phase', label: '相位图' },
  { id: 'domains', label: '可比较域' },
  { id: 'verify', label: '预测残差' },
];

export function PhaseWorkspace({ onOpenStack }: { onOpenStack: () => void }) {
  const engine = usePhaseEngine();
  const { result, config } = engine;
  const [view, setView] = useState<ViewMode>('composite');
  const [selection, setSelection] = useState<{ a: Point | null; b: Point | null }>({ a: null, b: null });
  const autoInitRef = useRef(false);

  // Fresh sequence imported -> clear the auto selection.
  useEffect(() => {
    autoInitRef.current = false;
    setSelection({ a: null, b: null });
  }, [engine.frames]);

  // First result: place the default pair on the auto-detected main line.
  useEffect(() => {
    if (result && !autoInitRef.current) {
      autoInitRef.current = true;
      const line = result.scenarios.line;
      if (line) setSelection({ a: line.a, b: line.b });
      else if (result.scenarios.same) setSelection({ a: result.scenarios.same.a, b: result.scenarios.same.b });
    }
  }, [result]);

  const evaluation = useMemo(() => {
    if (!result || !selection.a || !selection.b) return null;
    // Use the live form decision parameters so epsilon/tau changes update the
    // verdict immediately; the worker refreshes domains/list on debounced run.
    const liveTau = config.opacityFraction * result.iIllum;
    const liveEps = config.errorDn;
    const ev = evaluatePair(
      result.intensity,
      result.width,
      result.height,
      selection.a,
      selection.b,
      liveTau,
      liveEps,
      result.phase,
      result.labelsRob,
      result.domains,
    );
    return withWavelength(ev, config.wavelengthNm);
  }, [result, selection, config.wavelengthNm, config.opacityFraction, config.errorDn]);

  function handlePick(point: Point) {
    setSelection(sel => (!sel.a || sel.b) ? { a: point, b: null } : { ...sel, b: point });
  }

  function loadPair(pair: { a: Point; b: Point }) {
    setSelection({ a: pair.a, b: pair.b });
    setView('composite');
  }

  function loadCandidate(candidate: ConnectionCandidate) {
    loadPair(candidate);
  }

  const inFrame = engine.frameById(config.inId);
  const pendingSecond = !!selection.a && !selection.b;

  return (
    <div className="phase-app">
      <header className="phase-masthead">
        <div className="phase-brand">
          <span className="phase-brand-symbol"><Atom size={22} strokeWidth={1.6} /></span>
          <div>
            <h1>焦栈 · 投射相位重建</h1>
            <p>焦前 / 正焦 / 焦后线性强度 · TIE 相位 · 误差界连通性核验</p>
          </div>
        </div>
        <div className="phase-masthead-actions">
          {engine.busy && <span className="phase-busy"><Loader2 size={14} className="spinning" /> 计算中</span>}
          <button type="button" className="outlined phase-stack-switch" onClick={onOpenStack}>
            <Layers size={15} /> 原焦点合成台
          </button>
        </div>
      </header>

      {engine.error && (
        <div className="phase-error-banner" role="alert">
          <AlertTriangle size={15} /> {engine.error}
          <button type="button" className="text-button" onClick={() => engine.setError('')}>关闭</button>
        </div>
      )}

      <div className="phase-work">
        <aside className="phase-column phase-left" aria-label="参数与序列">
          <ParameterPanel
            frames={engine.frames}
            config={config}
            busy={engine.busy}
            loadingFrames={engine.loadingFrames}
            iIllum={result?.iIllum}
            onPatch={engine.patchConfig}
            onRun={engine.runNow}
            onImportSequence={engine.importSequence}
          />
        </aside>

        <main className="phase-center" aria-label="相位画布">
          <div className="phase-toolbar">
            <div className="segmented phase-view-tabs" role="tablist" aria-label="画布视图">
              {VIEW_TABS.map(tab => (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={view === tab.id}
                  aria-pressed={view === tab.id}
                  onClick={() => setView(tab.id)}
                >
                  {tab.label}
                </button>
              ))}
            </div>
            <div className="phase-toolbar-right">
              <span className="phase-pick-hint">
                {pendingSecond ? '已选 A，请点击 B' : selection.a ? '点击画布可重新选取 A' : '点击画布选取两处测点'}
              </span>
              <button
                type="button"
                className="icon-button"
                title="清除测点"
                aria-label="清除测点"
                disabled={!selection.a && !selection.b}
                onClick={() => setSelection({ a: null, b: null })}
              >
                <Eraser size={15} />
              </button>
            </div>
          </div>

          <div className="phase-surface">
            {result ? (
              <PhaseCanvas
                result={result}
                view={view}
                inFrame={inFrame}
                selection={selection}
                evaluation={evaluation}
                onPick={handlePick}
              />
            ) : (
              <div className="phase-empty">
                <Atom size={34} strokeWidth={1.3} />
                <p>{engine.loadingFrames ? '正在读取示例焦栈…' : engine.busy ? '正在求解投射相位…' : '配置好焦前/正焦/焦后原片后开始重建。'}</p>
              </div>
            )}
          </div>

          <div className="phase-statusbar">
            <span className="phase-status-name">
              <i className={engine.busy ? 'dot busy' : 'dot'} />
              {result ? `相位求解 ${result.elapsedMs.toFixed(0)} ms · DCT-Neumann` : '等待重建'}
            </span>
            <span className="mono">
              {selection.a ? `A(${selection.a.x},${selection.a.y})` : 'A(—)'}
              {'　'}
              {selection.b ? `B(${selection.b.x},${selection.b.y})` : 'B(—)'}
            </span>
            <span className="mono">{result ? `${result.width} × ${result.height} px · ${config.pitchUm} µm/px · λ ${config.wavelengthNm} nm` : ''}</span>
          </div>
        </main>

        <aside className="phase-column phase-right" aria-label="比对、域、核对与导出">
          <PairPanel
            evaluation={evaluation}
            config={config}
            result={result}
            frames={engine.frames}
            frameById={engine.frameById}
            onScenario={loadPair}
          />
          <DomainPanel result={result} onLoadCandidate={loadCandidate} />
          <VerifyPanel
            result={result}
            config={config}
            frames={engine.frames}
            busy={engine.busy}
            onPatch={engine.patchConfig}
            onReplaceFile={engine.replaceCheckFile}
            onShowVerify={() => setView('verify')}
          />
          <ExportPanel result={result} config={config} />
        </aside>
      </div>
    </div>
  );
}
