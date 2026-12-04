import { useState } from 'react';
import { Download, FileJson, Image as ImageIcon, Map as MapIcon } from 'lucide-react';
import { paintDomains, paintPhase, toImageData } from '../lib/colormap';
import type { PhaseConfig, PhaseResult } from '../model/types';

function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 30000);
}

function stamp(): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

function canvasPng(paint: (ctx: CanvasRenderingContext2D, w: number, h: number) => void, w: number, h: number): Promise<Blob> {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  paint(ctx, w, h);
  return new Promise((resolve, reject) => {
    canvas.toBlob(blob => (blob ? resolve(blob) : reject(new Error('PNG 编码失败'))), 'image/png');
  });
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

interface ExportPanelProps {
  result: PhaseResult | null;
  config: PhaseConfig;
}

export function ExportPanel({ result, config }: ExportPanelProps) {
  const [status, setStatus] = useState('');
  const [busyKind, setBusyKind] = useState<string | null>(null);

  async function run(kind: string, action: () => Promise<void> | void) {
    if (!result || busyKind) return;
    setBusyKind(kind);
    setStatus('');
    try {
      await action();
      setStatus('已导出');
    } catch (cause) {
      setStatus(cause instanceof Error ? cause.message : '导出失败');
    } finally {
      setBusyKind(null);
      window.setTimeout(() => setStatus(''), 2500);
    }
  }

  const exportPhasePng = () => run('phase-png', async () => {
    const blob = await canvasPng((ctx, w, h) => {
      ctx.putImageData(toImageData(paintPhase(result!.phase, result!.phaseLo, result!.phaseHi), w, h), 0, 0);
    }, result!.width, result!.height);
    downloadBlob(blob, `phase-map-${stamp()}.png`);
  });

  const exportDomainPng = () => run('domain-png', async () => {
    const blob = await canvasPng((ctx, w, h) => {
      ctx.putImageData(toImageData(paintDomains(result!.labelsRob, result!.intensity, result!.tauDn), w, h), 0, 0);
    }, result!.width, result!.height);
    downloadBlob(blob, `comparable-domains-${stamp()}.png`);
  });

  const exportPhaseJson = () => run('phase-json', () => {
    const phaseBytes = new Uint8Array(result!.phase.buffer.slice(0));
    const report = {
      kind: 'projected-phase',
      exportedAt: new Date().toISOString(),
      convention: 'TIE linear intensity; phi in radians; OPD = phi*lambda/(2pi)',
      config,
      grid: { width: result!.width, height: result!.height },
      calibration: {
        iBlackDn: result!.iBlack,
        iIllumDn: result!.iIllum,
        tauDn: result!.tauDn,
        errorDn: result!.epsDn,
      },
      phase: {
        unit: 'rad',
        displayLo: result!.phaseLo,
        displayHi: result!.phaseHi,
        opdLoNm: result!.opdLoNm,
        opdHiNm: result!.opdHiNm,
        dtype: 'float32-le',
        dataBase64: bytesToBase64(phaseBytes),
      },
      domains: result!.domains,
    };
    downloadBlob(new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' }), `phase-data-${stamp()}.json`);
  });

  const exportUnresolvedJson = () => run('unresolved-json', () => {
    const report = {
      kind: 'unresolved-connections',
      exportedAt: new Date().toISOString(),
      rule: 'verdict = f(widest bottleneck b*, tau, eps): comparable if b*-eps>=tau; blocked if b*+eps<tau; else pending',
      config,
      grid: { width: result!.width, height: result!.height },
      calibration: { iBlackDn: result!.iBlack, iIllumDn: result!.iIllum, tauDn: result!.tauDn, errorDn: result!.epsDn },
      domainCount: result!.domains.length,
      unresolvedCount: result!.unresolved.length,
      unresolved: result!.unresolved.map(c => ({
        id: c.id,
        verdict: c.verdict,
        pointA: c.a,
        pointB: c.b,
        segmentPixels: c.segmentPixels,
        barrierMinDn: c.barrierMinDn,
        barrierMeanDn: c.barrierMeanDn,
        bottleneckDn: c.bottleneck,
        boundLowDn: c.evaluation.boundLow,
        boundHighDn: c.evaluation.boundHigh,
        pathLength: c.evaluation.pathLength,
        bottleneckPoint: c.evaluation.bottleneckPoint,
        path: c.evaluation.path,
      })),
      scenarios: {
        line: result!.scenarios.line ? { a: result!.scenarios.line.a, b: result!.scenarios.line.b, verdict: result!.scenarios.line.verdict } : null,
        slit: result!.scenarios.slit ? { a: result!.scenarios.slit.a, b: result!.scenarios.slit.b, verdict: result!.scenarios.slit.verdict } : null,
        same: result!.scenarios.same,
      },
      verification: result!.verify ? {
        checkName: result!.verify.checkName,
        zCheckUm: result!.verify.zCheckUm,
        tier: result!.verify.tier,
        corr: result!.verify.corr,
        rmseDn: result!.verify.rmseDn,
        calibratedRmseDn: result!.verify.calibratedRmseDn,
        shiftX: result!.verify.shiftX,
        shiftY: result!.verify.shiftY,
      } : null,
      warnings: result!.warnings,
    };
    downloadBlob(new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' }), `unresolved-connections-${stamp()}.json`);
  });

  return (
    <section className="phase-panel export-panel" aria-labelledby="export-title">
      <div className="phase-panel-heading"><Download size={16} /><h2 id="export-title">导出成果</h2>{status && <span className="export-status" role="status">{status}</span>}</div>
      <div className="export-grid">
        <button type="button" className="outlined export-button" disabled={!result || busyKind !== null} onClick={exportPhasePng}>
          <ImageIcon size={15} /> {busyKind === 'phase-png' ? '编码中…' : '相位图 PNG'}
        </button>
        <button type="button" className="outlined export-button" disabled={!result || busyKind !== null} onClick={exportPhaseJson}>
          <FileJson size={15} /> {busyKind === 'phase-json' ? '打包中…' : '相位数据 JSON'}
        </button>
        <button type="button" className="outlined export-button" disabled={!result || busyKind !== null} onClick={exportDomainPng}>
          <MapIcon size={15} /> {busyKind === 'domain-png' ? '编码中…' : '可比较域 PNG'}
        </button>
        <button type="button" className="outlined export-button" disabled={!result || busyKind !== null} onClick={exportUnresolvedJson}>
          <FileJson size={15} /> {busyKind === 'unresolved-json' ? '生成中…' : '未决连接 JSON'}
        </button>
      </div>
    </section>
  );
}
