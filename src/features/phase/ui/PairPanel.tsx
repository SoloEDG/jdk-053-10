import { Ban, CheckCircle2, HelpCircle, MapPin, Route } from 'lucide-react';
import type { Frame } from '../../../shared/document';
import { sampleFrameAt } from '../lib/intensity';
import type { PairEvaluation, PhaseConfig, PhaseResult } from '../model/types';

interface PairPanelProps {
  evaluation: PairEvaluation | null;
  config: PhaseConfig;
  result: PhaseResult | null;
  frames: Frame[];
  frameById: (id: string | null | undefined) => Frame | undefined;
  onScenario: (pair: { a: { x: number; y: number }; b: { x: number; y: number } }) => void;
}

const VERDICT_META = {
  comparable: { label: '可比较', title: '两点处于同一可证透光域', icon: CheckCircle2, className: 'verdict-comparable',
    rule: '最宽路径最弱环节的误差下界仍高于不透光阈值，跨点相位差可在同一零点下报告。' },
  pending: { label: '未决 · 误差界临界', title: '仅在误差界极端才可能相连', icon: HelpCircle, className: 'verdict-pending',
    rule: '最佳路径瓶颈落在 τ±ε 带内：保守界下断开、乐观界下连通。保留待定，不拼接独立零点。' },
  blocked: { label: '不可比较', title: '中间无 proven 透光路径', icon: Ban, className: 'verdict-blocked',
    rule: '即使按读数误差的乐观界，最宽路径的最弱环节仍低于 τ。两侧是独立相位零点，跨线相位差不可定义。' },
} as const;

function ReadingCell({ value }: { value: number | null }) {
  return <span className="mono">{value === null ? '—' : value.toFixed(1)}</span>;
}

export function PairPanel({ evaluation, config, result, frames, frameById, onScenario }: PairPanelProps) {
  const ev = evaluation;
  const meta = ev ? VERDICT_META[ev.verdict] : null;
  const MetaIcon = meta?.icon ?? MapPin;

  const evidenceRows = (() => {
    if (!ev || !result) return [];
    const gridW = result.width;
    const gridH = result.height;
    const roles: Array<{ key: string; tag: string; id: string | null; kind: 'recon' | 'check'; accent: string }> = [
      { key: 'pre', tag: '焦前', id: config.preId, kind: 'recon', accent: '#67e8f9' },
      { key: 'in', tag: '正焦', id: config.inId, kind: 'recon', accent: '#a7e8c3' },
      { key: 'post', tag: '焦后', id: config.postId, kind: 'recon', accent: '#fbbf24' },
      { key: 'check', tag: '核对', id: config.checkId, kind: 'check', accent: '#c4b5fd' },
    ];
    return roles.map(role => {
      const frame = frameById(role.id);
      if (!frame) return { ...role, name: '未指定', a: null, b: null, p: null };
      const sample = (p: { x: number; y: number }) =>
        sampleFrameAt(frame.pixels, frame.width, frame.height, config.channel, config.linearize, p.x, p.y, gridW, gridH);
      return {
        ...role,
        name: frame.name,
        a: sample(ev.a),
        b: sample(ev.b),
        p: sample(ev.bottleneckPoint),
      };
    });
  })();

  const scenarios = result?.scenarios;

  return (
    <section className="phase-panel pair-panel" aria-labelledby="pair-title">
      <div className="phase-panel-heading"><MapPin size={16} /><h2 id="pair-title">两点比对</h2></div>

      <div className="scenario-row">
        <button
          type="button"
          className="scenario-button line"
          disabled={!scenarios?.line}
          onClick={() => scenarios?.line && onScenario({ a: scenarios.line.a, b: scenarios.line.b })}
          title="自动定位最长的暗线两侧测点"
        >跨主线</button>
        <button
          type="button"
          className="scenario-button slit"
          disabled={!scenarios?.slit}
          onClick={() => scenarios?.slit && onScenario({ a: scenarios.slit.a, b: scenarios.slit.b })}
          title="自动定位仅在误差界极端相连的暗细缝"
        >临界细缝</button>
        <button
          type="button"
          className="scenario-button same"
          disabled={!scenarios?.same}
          onClick={() => scenarios?.same && onScenario(scenarios.same)}
          title="同一可比较域内的两个测点"
        >同侧对照</button>
      </div>

      {!ev || !meta ? (
        <div className="pair-empty">
          <MetaIcon size={22} />
          <p>在中间合成图上依次点击 <b>A</b>、<b>B</b> 两处，或使用上方场景探针。</p>
          <p className="phase-note">判定会给出是否可比较、误差界依据与参与的原片。</p>
        </div>
      ) : (
        <div className={`verdict-card ${meta.className}`} role="status">
          <div className="verdict-head">
            <MetaIcon size={20} />
            <div>
              <strong>{meta.label}</strong>
              <span>{meta.title}</span>
            </div>
          </div>
          <p className="verdict-rule">{meta.rule}</p>

          <dl className="verdict-numbers">
            <div><dt>测点 A</dt><dd className="mono">({ev.a.x}, {ev.a.y})</dd></div>
            <div><dt>测点 B</dt><dd className="mono">({ev.b.x}, {ev.b.y})</dd></div>
            <div><dt>最宽瓶颈 b*</dt><dd className="mono">{ev.bottleneck.toFixed(1)} DN</dd></div>
            <div><dt>误差带 [b−ε, b+ε]</dt><dd className="mono">[{ev.boundLow.toFixed(1)}, {ev.boundHigh.toFixed(1)}]</dd></div>
            <div><dt>不透光阈值 τ</dt><dd className="mono">{ev.tauDn.toFixed(1)} DN（ε={ev.epsDn.toFixed(1)}）</dd></div>
            <div><dt>路径像素</dt><dd className="mono"><Route size={12} /> {ev.pathLength}</dd></div>
          </dl>

          {ev.verdict === 'comparable' && ev.deltaPhaseRad !== null && ev.deltaOpdNm !== null ? (
            <div className="delta-phase">
              <span>跨点投射相位差 Δφ</span>
              <strong className="mono">{ev.deltaPhaseRad >= 0 ? '+' : ''}{ev.deltaPhaseRad.toFixed(2)} rad</strong>
              <span className="mono">光程差 {ev.deltaOpdNm >= 0 ? '+' : ''}{ev.deltaOpdNm.toFixed(0)} nm（λ={config.wavelengthNm} nm）</span>
            </div>
          ) : (
            <div className="independent-zeros">
              <p>跨线相位差 <b>不予拼接</b>；两侧各自以本域零点报告起伏：</p>
              <div className="relief-chips">
                {ev.domainA && (
                  <div className="relief-chip">
                    <span>A 所在域 #{ev.domainA.domainId}</span>
                    <b className="mono">{ev.domainA.reliefRad >= 0 ? '+' : ''}{ev.domainA.reliefRad.toFixed(2)} rad / {ev.domainA.reliefNm >= 0 ? '+' : ''}{ev.domainA.reliefNm.toFixed(0)} nm</b>
                    <small>域内总起伏 {ev.domainA.spanRad.toFixed(2)} rad</small>
                  </div>
                )}
                {ev.domainB && (
                  <div className="relief-chip">
                    <span>B 所在域 #{ev.domainB.domainId}</span>
                    <b className="mono">{ev.domainB.reliefRad >= 0 ? '+' : ''}{ev.domainB.reliefRad.toFixed(2)} rad / {ev.domainB.reliefNm >= 0 ? '+' : ''}{ev.domainB.reliefNm.toFixed(0)} nm</b>
                    <small>域内总起伏 {ev.domainB.spanRad.toFixed(2)} rad</small>
                  </div>
                )}
                {!ev.domainA && !ev.domainB && <p className="phase-note">端点位于阻断脊上，不在任何可比较域内。</p>}
              </div>
            </div>
          )}

          <div className="evidence">
            <h3>依据的原片（{config.channel === 'luma' ? '亮度' : config.channel.toUpperCase() + ' 通道'}）</h3>
            <table className="evidence-table">
              <thead><tr><th>原片</th><th>I(A)</th><th>I(B)</th><th>I(瓶颈)</th></tr></thead>
              <tbody>
                {evidenceRows.map(row => (
                  <tr key={row.key}>
                    <td>
                      <span className="evidence-role"><i style={{ background: row.accent }} />{row.tag}</span>
                      <span className="evidence-name" title={row.name}>{row.name}</span>
                    </td>
                    <td><ReadingCell value={row.a} /></td>
                    <td><ReadingCell value={row.b} /></td>
                    <td><ReadingCell value={row.p} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="phase-note">相位由焦前/正焦/焦后三帧的线性强度导数经 TIE 泊松求解；连通判定以正焦强度场为准，核对片仅用于预测验证。</p>
          </div>
        </div>
      )}
      <p className="phase-note frame-count">序列共 {frames.length} 张原片可作依据与替换。</p>
    </section>
  );
}
