import { useEffect, useRef } from 'react';
import type { Frame, Point } from '../../../shared/document';
import { paintComposite, paintDifference, paintDomains, paintPhase, toImageData } from '../lib/colormap';
import type { PairEvaluation, PhaseResult, ViewMode } from '../model/types';

interface PhaseCanvasProps {
  result: PhaseResult;
  view: ViewMode;
  inFrame?: Frame;
  selection: { a: Point | null; b: Point | null };
  evaluation: PairEvaluation | null;
  onPick: (point: Point) => void;
}

const VERDICT_COLOR: Record<PairEvaluation['verdict'], string> = {
  comparable: '#a7e8c3',
  pending: '#f5c96b',
  blocked: '#f29482',
};

export function PhaseCanvas({ result, view, inFrame, selection, evaluation, onPick }: PhaseCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const { width: w, height: h } = result;
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let image: ImageData;
    if (view === 'phase') {
      image = toImageData(paintPhase(result.phase, result.phaseLo, result.phaseHi), w, h);
    } else if (view === 'domains') {
      image = toImageData(paintDomains(result.labelsRob, result.intensity, result.tauDn), w, h);
    } else if (view === 'verify' && result.verify) {
      const scale = Math.max(6, result.verify.rmseDn * 2.4);
      image = toImageData(paintDifference(result.verify.difference, scale), w, h);
    } else if (view === 'composite' && inFrame && inFrame.width === w && inFrame.height === h) {
      const blended = paintComposite(inFrame.pixels, result.phase, result.phaseLo, result.phaseHi, 0.62);
      image = toImageData(blended, w, h);
    } else {
      image = toImageData(paintPhase(result.phase, result.phaseLo, result.phaseHi), w, h);
    }
    ctx.putImageData(image, 0, 0);

    // Best light route between the selected pair.
    if (evaluation && evaluation.path.length > 1) {
      const color = VERDICT_COLOR[evaluation.verdict];
      ctx.save();
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.shadowColor = color;
      ctx.shadowBlur = 10;
      ctx.strokeStyle = color;
      ctx.globalAlpha = 0.92;
      ctx.lineWidth = 3;
      ctx.beginPath();
      evaluation.path.forEach((p, i) => {
        if (i === 0) ctx.moveTo(p.x + 0.5, p.y + 0.5);
        else ctx.lineTo(p.x + 0.5, p.y + 0.5);
      });
      ctx.stroke();
      ctx.restore();

      // Bottleneck (weakest link) marker.
      const bp = evaluation.bottleneckPoint;
      ctx.save();
      ctx.fillStyle = '#0e1412';
      ctx.strokeStyle = color;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(bp.x, bp.y, 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    const drawMarker = (p: Point | null, label: string, color: string) => {
      if (!p) return;
      ctx.save();
      ctx.beginPath();
      ctx.arc(p.x, p.y, 9, 0, Math.PI * 2);
      ctx.fillStyle = color;
      ctx.strokeStyle = '#0c120f';
      ctx.lineWidth = 3;
      ctx.fill();
      ctx.stroke();
      ctx.font = 'bold 15px "IBM Plex Mono", Consolas, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#0c120f';
      ctx.fillText(label, p.x, p.y + 0.5);
      ctx.restore();
    };
    drawMarker(selection.a, 'A', '#67e8f9');
    drawMarker(selection.b, 'B', '#fbbf24');
  }, [result, view, inFrame, selection, evaluation]);

  function handlePointer(event: React.PointerEvent<HTMLCanvasElement>) {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const x = Math.floor(((event.clientX - rect.left) / rect.width) * result.width);
    const y = Math.floor(((event.clientY - rect.top) / rect.height) * result.height);
    onPick({
      x: Math.max(0, Math.min(result.width - 1, x)),
      y: Math.max(0, Math.min(result.height - 1, y)),
    });
  }

  return (
    <canvas
      ref={canvasRef}
      className="phase-canvas"
      aria-label="相位合成画布：点击选取两处测点"
      onPointerDown={handlePointer}
      style={{ cursor: 'crosshair', touchAction: 'none' }}
    />
  );
}
