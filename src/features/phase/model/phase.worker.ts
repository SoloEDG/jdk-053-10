import { coverResample, extractIntensity } from '../lib/intensity';
import { derivativeFromTriple, phaseToOpdNm, reconstructPhase } from '../lib/tie';
import { percentile } from '../lib/fft';
import { discoverConnectivity } from '../lib/connectivity';
import { verifyCheck } from '../lib/verify';
import type { PhaseConfig, PhaseResult } from './types';

export interface WorkerFrame {
  id: string;
  name: string;
  width: number;
  height: number;
  pixels: Uint8ClampedArray;
}

type InMessage =
  | { type: 'init'; frames: WorkerFrame[] }
  | { type: 'run'; revision: number; config: PhaseConfig };

const frames = new Map<string, WorkerFrame>();

self.onmessage = (event: MessageEvent<InMessage>) => {
  const message = event.data;
  if (message.type === 'init') {
    frames.clear();
    for (const frame of message.frames) frames.set(frame.id, frame);
    return;
  }
  if (message.type !== 'run') return;
  const { revision, config } = message;
  const postError = (text: string) => {
    (self as unknown as Worker).postMessage({ type: 'error', revision, message: text });
  };
  try {
    const started = performance.now();
    const pre = config.preId ? frames.get(config.preId) : undefined;
    const focus = config.inId ? frames.get(config.inId) : undefined;
    const post = config.postId ? frames.get(config.postId) : undefined;
    if (!pre || !focus || !post) {
      postError('请先为焦前、正焦、焦后三个位置指定原片。');
      return;
    }
    const w = focus.width;
    const h = focus.height;

    const preNative = extractIntensity(pre.pixels, pre.width, pre.height, config.channel, config.linearize);
    const focusNative = extractIntensity(focus.pixels, focus.width, focus.height, config.channel, config.linearize);
    const postNative = extractIntensity(post.pixels, post.width, post.height, config.channel, config.linearize);
    const Ipre = coverResample(preNative, pre.width, pre.height, w, h);
    const I0 = coverResample(focusNative, focus.width, focus.height, w, h);
    const Ipost = coverResample(postNative, post.width, post.height, w, h);

    const zPre = -config.dzUm;
    const zFocus = 0;
    const zPost = config.dzUm;
    const derivative = derivativeFromTriple(Ipre, I0, Ipost, zPre, zFocus, zPost);

    const iRef = percentile(I0, 0.5);
    const solved = reconstructPhase(derivative.g, {
      width: w,
      height: h,
      pitchUm: config.pitchUm,
      wavelengthNm: config.wavelengthNm,
      iRef,
      detrend: config.detrend,
    });

    const iBlack = percentile(I0, 0.005);
    const iIllum = percentile(I0, 0.98);
    const tauDn = Math.max(0, Math.min(255, config.opacityFraction * iIllum));
    const epsDn = Math.max(0, config.errorDn);

    const discovery = discoverConnectivity({
      intensity: I0,
      phase: solved.phase,
      width: w,
      height: h,
      tauDn,
      epsDn,
      wavelengthNm: config.wavelengthNm,
    });

    let verify: PhaseResult['verify'] = null;
    const check = config.checkId ? frames.get(config.checkId) : undefined;
    const warnings: string[] = [];
    if (check) {
      const checkNative = extractIntensity(check.pixels, check.width, check.height, config.channel, config.linearize);
      const predictedBase = new Float32Array(w * h);
      for (let i = 0; i < w * h; i++) predictedBase[i] = I0[i] + config.zCheckUm * derivative.g[i];
      verify = verifyCheck({
        predictedBase,
        checkField: checkNative,
        checkWidth: check.width,
        checkHeight: check.height,
        checkName: check.name,
        gridWidth: w,
        gridHeight: h,
        zCheckUm: config.zCheckUm,
        epsDn,
        fitResidualRmsDn: derivative.fitResidualRms,
        align: config.alignCheck,
      });
    } else {
      warnings.push('未指定预留焦外片，跳过预测核对。');
    }

    if (config.pitchUm <= 0 || config.wavelengthNm <= 0 || config.dzUm <= 0) {
      warnings.push('离焦距离、像素实长与波长必须为正数，相位绝对标度可能失真。');
    }

    const result: PhaseResult = {
      revision,
      width: w,
      height: h,
      phase: solved.phase,
      phaseLo: solved.lo,
      phaseHi: solved.hi,
      opdLoNm: phaseToOpdNm(solved.lo, config.wavelengthNm),
      opdHiNm: phaseToOpdNm(solved.hi, config.wavelengthNm),
      intensity: I0,
      tauDn,
      epsDn,
      iBlack,
      iIllum,
      labelsRob: discovery.labelsRob,
      domains: discovery.domains,
      suggestions: discovery.candidates,
      scenarios: discovery.scenarios,
      unresolved: discovery.unresolved,
      verify,
      derivativeRms: derivative.derivativeRms,
      fitResidualRmsDn: derivative.fitResidualRms,
      elapsedMs: performance.now() - started,
      roleNames: {
        pre: pre.name,
        in: focus.name,
        post: post.name,
        check: check?.name ?? null,
      },
      warnings,
    };

    const transfer: ArrayBuffer[] = [
      result.phase.buffer as ArrayBuffer,
      result.intensity.buffer as ArrayBuffer,
      result.labelsRob.buffer as ArrayBuffer,
    ];
    if (verify) {
      transfer.push(verify.predicted.buffer as ArrayBuffer);
      transfer.push(verify.actual.buffer as ArrayBuffer);
      transfer.push(verify.difference.buffer as ArrayBuffer);
    }
    (self as unknown as Worker).postMessage({ type: 'result', ...result }, transfer);
  } catch (cause) {
    postError(cause instanceof Error ? cause.message : '相位重建线程失败。');
  }
};
