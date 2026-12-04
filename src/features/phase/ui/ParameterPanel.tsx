import { FolderOpen, Play, SlidersHorizontal } from 'lucide-react';
import { useRef } from 'react';
import type { Frame } from '../../../shared/document';
import type { ChannelKind, PhaseConfig } from '../model/types';

interface ParameterPanelProps {
  frames: Frame[];
  config: PhaseConfig;
  busy: boolean;
  loadingFrames: boolean;
  iIllum?: number;
  onPatch: (patch: Partial<PhaseConfig>) => void;
  onRun: () => void;
  onImportSequence: (files: File[]) => void;
}

function NumberField({ label, unit, value, step, min, onChange, ariaLabel }: {
  label: string;
  unit: string;
  value: number;
  step?: number;
  min?: number;
  onChange: (value: number) => void;
  ariaLabel?: string;
}) {
  return (
    <label className="phase-field">
      <span className="phase-field-label">{label}</span>
      <span className="phase-number-wrap">
        <input
          type="number"
          aria-label={ariaLabel ?? label}
          value={Number.isFinite(value) ? value : ''}
          step={step ?? 'any'}
          min={min}
          onChange={event => onChange(event.currentTarget.valueAsNumber)}
        />
        <span className="phase-unit">{unit}</span>
      </span>
    </label>
  );
}

function RoleSelect({ label, roleKey, frames, value, accent, onPatch }: {
  label: string;
  roleKey: 'preId' | 'inId' | 'postId' | 'checkId';
  frames: Frame[];
  value: string | null;
  accent: string;
  onPatch: (patch: Partial<PhaseConfig>) => void;
}) {
  return (
    <label className="role-row">
      <span className="role-dot" style={{ background: accent }} />
      <span className="role-label">{label}</span>
      <select
        className="phase-select"
        aria-label={`${label}原片`}
        value={value ?? ''}
        onChange={event => onPatch({ [roleKey]: event.currentTarget.value || null } as Partial<PhaseConfig>)}
      >
        <option value="">未指定</option>
        {frames.map((frame, i) => (
          <option key={frame.id} value={frame.id}>{String(i + 1).padStart(2, '0')} · {frame.name}</option>
        ))}
      </select>
    </label>
  );
}

export function ParameterPanel({ frames, config, busy, loadingFrames, iIllum, onPatch, onRun, onImportSequence }: ParameterPanelProps) {
  const fileInput = useRef<HTMLInputElement>(null);
  const tauDn = iIllum ? config.opacityFraction * iIllum : null;

  return (
    <section className="phase-panel" aria-labelledby="phase-params-title">
      <div className="phase-panel-heading"><SlidersHorizontal size={16} /><h2 id="phase-params-title">采集与判据</h2></div>

      <div className="phase-role-group">
        <RoleSelect label="焦前 z=−Δ" roleKey="preId" frames={frames} value={config.preId} accent="#67e8f9" onPatch={onPatch} />
        <RoleSelect label="正焦 z=0" roleKey="inId" frames={frames} value={config.inId} accent="#a7e8c3" onPatch={onPatch} />
        <RoleSelect label="焦后 z=+Δ" roleKey="postId" frames={frames} value={config.postId} accent="#fbbf24" onPatch={onPatch} />
        <RoleSelect label="核对焦外片" roleKey="checkId" frames={frames} value={config.checkId} accent="#c4b5fd" onPatch={onPatch} />
      </div>

      <div className="phase-form-grid">
        <NumberField label="离焦步长 Δz" unit="µm" value={config.dzUm} step={1} min={0.1} onChange={v => onPatch({ dzUm: Number.isFinite(v) ? v : 0 })} />
        <NumberField label="核对片轴向 z" unit="µm" value={config.zCheckUm} step={1} onChange={v => onPatch({ zCheckUm: Number.isFinite(v) ? v : 0 })} />
        <NumberField label="像素实长" unit="µm/px" value={config.pitchUm} step={0.01} min={0.001} onChange={v => onPatch({ pitchUm: Number.isFinite(v) ? v : 0 })} />
        <NumberField label="照明波长" unit="nm" value={config.wavelengthNm} step={5} min={1} onChange={v => onPatch({ wavelengthNm: Number.isFinite(v) ? v : 0 })} />
        <NumberField label="读数误差 ε" unit="DN" value={config.errorDn} step={0.5} min={0} onChange={v => onPatch({ errorDn: Number.isFinite(v) ? v : 0 })} />
      </div>

      <label className="phase-field phase-slider-field">
        <span className="phase-field-label">
          不透光阈值 τ
          <span className="mono phase-tau-readout">{tauDn !== null ? `${config.opacityFraction.toFixed(2)} × I亮 ≈ ${tauDn.toFixed(1)} DN` : `${(config.opacityFraction * 100).toFixed(0)}% 照明`}</span>
        </span>
        <input
          type="range"
          min={0.1}
          max={0.9}
          step={0.01}
          value={config.opacityFraction}
          aria-label="不透光阈值占照明比例"
          onChange={event => onPatch({ opacityFraction: Number(event.currentTarget.value) })}
        />
        <span className="phase-slider-hint">低于 τ 的像素视为阻断线/缝；ε 给出误差界带宽。</span>
      </label>

      <label className="phase-field">
        <span className="phase-field-label">强度通道</span>
        <select
          className="phase-select"
          aria-label="强度通道"
          value={config.channel}
          onChange={event => onPatch({ channel: event.currentTarget.value as ChannelKind })}
        >
          <option value="luma">亮度 Rec.709</option>
          <option value="g">绿通道（近照明波长）</option>
          <option value="r">红通道</option>
          <option value="b">蓝通道</option>
        </select>
      </label>

      <div className="phase-checks">
        <label><input type="checkbox" checked={config.detrend} onChange={e => onPatch({ detrend: e.target.checked })} /> 去除不可观测的整体相位倾斜</label>
        <label><input type="checkbox" checked={config.alignCheck} onChange={e => onPatch({ alignCheck: e.target.checked })} /> 核对片小范围平移对齐</label>
        <label><input type="checkbox" checked={config.linearize} onChange={e => onPatch({ linearize: e.target.checked })} /> 强度按 sRGB 线性化</label>
      </div>

      <button type="button" className="primary phase-run-button" onClick={onRun} disabled={busy || loadingFrames || !config.preId || !config.inId || !config.postId}>
        <Play size={15} /> {busy ? '正在重建相位…' : '重建投射相位'}
      </button>

      <button type="button" className="outlined phase-import-button" onClick={() => fileInput.current?.click()} disabled={loadingFrames}>
        <FolderOpen size={15} /> 导入焦序列照片
      </button>
      <input
        ref={fileInput}
        type="file"
        accept="image/*"
        multiple
        hidden
        onChange={event => {
          const files = Array.from(event.currentTarget.files ?? []);
          event.currentTarget.value = '';
          if (files.length) onImportSequence(files);
        }}
      />
      <p className="phase-note">默认示例为 5 张 calcite 焦栈：按清晰度与拍摄次序自动指派 calcite-2/3/4 为焦前/正焦/焦后、calcite-5 为核对焦外片（z=+2Δ）；calcite-1 可在核对片下拉中替换重核验。</p>
    </section>
  );
}
