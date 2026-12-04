import { AlertTriangle, Blocks, CircleSlash, Link2 } from 'lucide-react';
import type { ConnectionCandidate, PhaseResult } from '../model/types';

interface DomainPanelProps {
  result: PhaseResult | null;
  onLoadCandidate: (candidate: ConnectionCandidate) => void;
}

const VERDICT_TAG = {
  comparable: { text: '可比较', cls: 'tag-comparable' },
  pending: { text: '未决', cls: 'tag-pending' },
  blocked: { text: '不可连', cls: 'tag-blocked' },
} as const;

export function DomainPanel({ result, onLoadCandidate }: DomainPanelProps) {
  if (!result) {
    return (
      <section className="phase-panel">
        <div className="phase-panel-heading"><Blocks size={16} /><h2>可比较域与未决连接</h2></div>
        <p className="phase-note">重建完成后在此列出误差界内的可比较域与仍未决的连接。</p>
      </section>
    );
  }
  const totalDomainPixels = result.domains.reduce((s, d) => s + d.area, 0);
  return (
    <section className="phase-panel domain-panel" aria-labelledby="domain-title">
      <div className="phase-panel-heading"><Blocks size={16} /><h2 id="domain-title">可比较域与未决连接</h2></div>

      <div className="domain-summary">
        <div><strong className="mono">{result.domains.length}</strong><span>可比较域</span></div>
        <div><strong className="mono">{(totalDomainPixels / (result.width * result.height) * 100).toFixed(1)}%</strong><span>域内像素</span></div>
        <div><strong className="mono">{result.unresolved.length}</strong><span>未决/阻断连接</span></div>
      </div>

      <h3 className="subhead">各域可证起伏（相对本域中位数零点）</h3>
      <ul className="domain-list">
        {result.domains.slice(0, 6).map(d => (
          <li key={d.id}>
            <span className="domain-swatch" style={{ background: `hsl(${(d.id * 47) % 360} 55% 62%)` }} />
            <span className="domain-id">域 #{d.id}</span>
            <span className="mono domain-area">{d.area.toLocaleString()} px</span>
            <span className="mono domain-relief">±{(d.reliefNm / 2).toFixed(0)} nm（跨度 {d.reliefNm.toFixed(0)}）</span>
          </li>
        ))}
        {result.domains.length === 0 && <li className="phase-note">当前误差/阈值下没有可靠域。</li>}
      </ul>

      <h3 className="subhead">给定误差 ε={result.epsDn.toFixed(1)} DN 内的连接</h3>
      <ul className="connection-list">
        {result.unresolved.length === 0 && <li className="phase-note">所有检出的跨脊连接都在保守误差界下可证相连。</li>}
        {result.unresolved.map((c, i) => {
          const tag = VERDICT_TAG[c.verdict];
          const Icon = c.verdict === 'blocked' ? CircleSlash : AlertTriangle;
          return (
            <li key={c.id}>
              <button type="button" className="connection-item" onClick={() => onLoadCandidate(c)} title="在合成图上载入这对测点">
                <Icon size={15} className={`connection-icon ${tag.cls}`} />
                <span className="connection-body">
                  <span className="connection-title">
                    <span className={`verdict-tag ${tag.cls}`}>{tag.text}</span>
                    跨脊 #{i + 1} · {c.segmentPixels} px 脊段
                  </span>
                  <span className="connection-meta mono">
                    b*={c.bottleneck.toFixed(1)} DN · τ={c.tauDn.toFixed(1)} · 脊最暗 {c.barrierMinDn.toFixed(0)}
                    <Link2 size={11} />
                  </span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      <p className="phase-note">点击任意连接可把 A/B 载入画布；导出的 JSON 含全部坐标、误差带与原片读数。</p>
    </section>
  );
}
