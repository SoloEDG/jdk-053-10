import { useEffect, useRef, useState } from 'react';
import { FileUp, ScanSearch, RefreshCw } from 'lucide-react';
import type { Frame } from '../../../shared/document';
import { paintDifference, paintGray, toImageData } from '../lib/colormap';
import type { PhaseConfig, PhaseResult, VerifyMetrics } from '../model/types';

function MiniFigure({ field, width, height, kind, scale }: {
  field: Float32Array;
  width: number;
  height: number;
  kind: 'gray' | 'diff';
  scale?: number;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const pixels = kind === 'diff'
      ? paintDifference(field, scale ?? 10)
      : paintGray(field);
    ctx.putImageData(toImageData(pixels, width, height), 0, 0);
  }, [field, width, height, kind, scale]);
  return <canvas ref={ref} className="verify-figure" aria-label={kind === 'diff' ? '预测残差图' : '预测/实际焦外图'} />;
}

const TIER_META: Record<VerifyMetrics['tier'], { text: string; cls: string; hint: string }> = {
  good: { text: '核对一致', cls: 'tier-good', hint: '预测与预留焦外片在误差与线性模型残差内吻合。' },
  partial: { text: '部分一致', cls: 'tier-partial', hint: '结构相关但定量偏差超出紧容差（外层离焦的非线性模糊所致）；可替换焦外片重新核验。' },
  poor: { text: '核对未通过', cls: 'tier-poor', hint: '预测与该焦外片明显不符：检查轴向距离、角色指派或替换照片。' },
};

interface VerifyPanelProps {
  result: PhaseResult | null;
  config: PhaseConfig;
  frames: Frame[];
  busy: boolean;
  onPatch: (patch: Partial<PhaseConfig>) => void;
  onReplaceFile: (file: File) => Promise<Frame | undefined>;
  onShowVerify: () => void;
}

export function VerifyPanel({ result, config, frames, busy, onPatch, onReplaceFile, onShowVerify }: VerifyPanelProps) {
  const fileInput = useRef<HTMLInputElement>(null);
  const [replacing, setReplacing] = useState(false);
  const verify = result?.verify ?? null;
  const tier = verify ? TIER_META[verify.tier] : null;

  async function handleFile(file: File | undefined) {
    if (!file) return;
    setReplacing(true);
    try {
      await onReplaceFile(file);
    } finally {
      setReplacing(false);
    }
  }

  return (
    <section className="phase-panel verify-panel" aria-labelledby="verify-title">
      <div className="phase-panel-heading"><ScanSearch size={16} /><h2 id="verify-title">焦外预测核对</h2></div>

      {!verify || !tier ? (
        <p className="phase-note">为「核对焦外片」指定一张未参与重建的照片，重建后自动用线性 TIE 正演预测并比对。</p>
      ) : (
        <>
          <div className={`verify-tier ${tier.cls}`} role="status">
            <RefreshCw size={15} className={busy || replacing ? 'spinning' : ''} />
            <strong>{tier.text}</strong>
            <span>{verify.checkName} · z={verify.zCheckUm.toFixed(0)} µm{verify.shiftX || verify.shiftY ? ` · 对齐(${verify.shiftX},${verify.shiftY})` : ''}</span>
          </div>
          <p className="phase-note tier-hint">{tier.hint}</p>

          <div className="verify-figures">
            <figure><MiniFigure field={verify.predicted} width={verify.width} height={verify.height} kind="gray" /><figcaption>预测 I(z)</figcaption></figure>
            <figure><MiniFigure field={verify.actual} width={verify.width} height={verify.height} kind="gray" /><figcaption>实际原片</figcaption></figure>
            <figure><MiniFigure field={verify.difference} width={verify.width} height={verify.height} kind="diff" scale={Math.max(6, verify.rmseDn * 2.4)} /><figcaption>残差</figcaption></figure>
          </div>

          <dl className="verify-metrics">
            <div><dt>相关系数 r</dt><dd className="mono">{verify.corr.toFixed(3)}</dd></div>
            <div><dt>校准后 RMSE</dt><dd className="mono">{verify.calibratedRmseDn.toFixed(2)} DN</dd></div>
            <div><dt>原始 RMSE</dt><dd className="mono">{verify.rmseDn.toFixed(2)} DN</dd></div>
            <div><dt>三联线性残差</dt><dd className="mono">{verify.fitResidualRmsDn.toFixed(2)} DN</dd></div>
            <div><dt>曝光增益/偏置</dt><dd className="mono">{verify.gain.toFixed(2)} / {verify.offsetDn.toFixed(1)}</dd></div>
          </dl>
          <button type="button" className="outlined verify-view-button" onClick={onShowVerify}>在画布查看残差图</button>
        </>
      )}

      <div className="replace-block">
        <label className="phase-field">
          <span className="phase-field-label">替换核对焦外片</span>
          <select
            className="phase-select"
            aria-label="选择序列中的核对焦外片"
            value={config.checkId ?? ''}
            onChange={event => onPatch({ checkId: event.currentTarget.value || null })}
          >
            <option value="">未指定</option>
            {frames.map((frame, i) => (
              <option key={frame.id} value={frame.id}>{String(i + 1).padStart(2, '0')} · {frame.name}</option>
            ))}
          </select>
        </label>
        <label className="phase-field">
          <span className="phase-field-label">核对片轴向 z</span>
          <span className="phase-number-wrap">
            <input
              type="number"
              aria-label="核对片轴向位置"
              step={1}
              value={Number.isFinite(config.zCheckUm) ? config.zCheckUm : ''}
              onChange={event => onPatch({ zCheckUm: Number.isFinite(event.currentTarget.valueAsNumber) ? event.currentTarget.valueAsNumber : 0 })}
            />
            <span className="phase-unit">µm</span>
          </span>
        </label>
        <button type="button" className="primary phase-run-button replace-button" onClick={() => fileInput.current?.click()} disabled={replacing || busy}>
          <FileUp size={15} /> {replacing ? '读取替换片中…' : '上传替换焦外片并重新核验'}
        </button>
        <input
          ref={fileInput}
          type="file"
          accept="image/*"
          hidden
          onChange={event => {
            const file = event.currentTarget.files?.[0];
            event.currentTarget.value = '';
            void handleFile(file);
          }}
        />
        <p className="phase-note">替换后参数不变，引擎自动重新正演与比对；也可直接选序列中的 calcite-1 / calcite-5 互替。</p>
      </div>
    </section>
  );
}
