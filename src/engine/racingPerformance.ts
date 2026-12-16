import type { RacingGraphicsPreset } from './racingEngine.ts';

export interface PerfSnapshot {
  fps: number;
  avgFps: number;
  low1Fps: number;
  frameTimeMs: number;
  physicsMs: number;
  jsMs: number;
  drawCalls: number;
  triangles: number;
  activeObjects: number;
  memoryMb: number | null;
  preset: RacingGraphicsPreset;
  resolutionScale: number;
}

export interface DeviceCapabilityReport {
  isSoftwareWebGL: boolean;
  isIntegratedGpu: boolean;
  rendererName: string;
  deviceMemoryGb: number | null;
  hardwareConcurrency: number;
  benchmarkMs: number;
  recommendedPreset: RacingGraphicsPreset;
  recommendedResolutionScale: number;
}

const PRESET_ORDER: RacingGraphicsPreset[] = ['low', 'medium', 'high', 'ultra'];

export function classifyHardwareTier(params: {
  isSoftwareWebGL: boolean;
  isIntegratedGpu: boolean;
  deviceMemoryGb: number | null;
  hardwareConcurrency: number;
  benchmarkMs: number;
}): { preset: RacingGraphicsPreset; resolutionScale: number } {
  if (params.isSoftwareWebGL) {
    return { preset: 'low', resolutionScale: 0.65 };
  }
  const lowMem = params.deviceMemoryGb !== null && params.deviceMemoryGb <= 4;
  const lowCpu = params.hardwareConcurrency > 0 && params.hardwareConcurrency <= 4;
  if (params.benchmarkMs > 18 || (params.isIntegratedGpu && (lowMem || lowCpu))) {
    return { preset: 'low', resolutionScale: 0.78 };
  }
  if (params.isIntegratedGpu || params.benchmarkMs > 9 || lowMem) {
    return { preset: 'medium', resolutionScale: 0.9 };
  }
  if (params.benchmarkMs <= 3.5 && !lowCpu && (params.deviceMemoryGb === null || params.deviceMemoryGb >= 8)) {
    return { preset: 'high', resolutionScale: 1.0 };
  }
  return { preset: 'high', resolutionScale: 0.95 };
}

/**
 * Runs a lightweight actual WebGL micro-draw benchmark on launch to measure real GPU/CPU throughput
 * rather than trusting hardwareConcurrency/deviceMemory alone.
 */
export function detectDeviceAndBenchmark(gl: WebGLRenderingContext | WebGL2RenderingContext | null): DeviceCapabilityReport {
  const hw = typeof navigator !== 'undefined' ? navigator.hardwareConcurrency || 4 : 4;
  const mem =
    typeof navigator !== 'undefined' && 'deviceMemory' in navigator
      ? Number((navigator as unknown as { deviceMemory?: number }).deviceMemory || 0) || null
      : null;

  if (!gl) {
    return {
      isSoftwareWebGL: true,
      isIntegratedGpu: true,
      rendererName: 'unavailable',
      deviceMemoryGb: mem,
      hardwareConcurrency: hw,
      benchmarkMs: 30,
      recommendedPreset: 'low',
      recommendedResolutionScale: 0.65,
    };
  }

  let rendererName = '';
  try {
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    if (dbg) {
      rendererName = String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || '');
    }
  } catch {
    rendererName = '';
  }

  const isSoftwareWebGL = /swiftshader|llvmpipe|software|basic render/i.test(rendererName);
  const isIntegratedGpu =
    isSoftwareWebGL || /intel|uhd|iris|hd graphics|mali|adreno|apple gpu|radeon graphics/i.test(rendererName);

  // Measure actual shader + buffer draw throughput (~3,000 triangles)
  let benchmarkMs = isSoftwareWebGL ? 24 : 5;
  try {
    const vs = gl.createShader(gl.VERTEX_SHADER);
    const fs = gl.createShader(gl.FRAGMENT_SHADER);
    const prog = gl.createProgram();
    const buf = gl.createBuffer();
    if (vs && fs && prog && buf) {
      gl.shaderSource(vs, 'attribute vec2 p; void main(){ gl_Position=vec4(p,0.0,1.0); }');
      gl.compileShader(vs);
      gl.shaderSource(fs, 'precision mediump float; void main(){ gl_FragColor=vec4(0.2,0.5,0.9,1.0); }');
      gl.compileShader(fs);
      gl.attachShader(prog, vs);
      gl.attachShader(prog, fs);
      gl.linkProgram(prog);
      gl.useProgram(prog);

      const verts = new Float32Array(9000);
      for (let i = 0; i < verts.length; i += 2) {
        verts[i] = ((i % 97) / 97) * 0.2 - 0.1;
        verts[i + 1] = ((i % 53) / 53) * 0.2 - 0.1;
      }
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferData(gl.ARRAY_BUFFER, verts, gl.STATIC_DRAW);
      const loc = gl.getAttribLocation(prog, 'p');
      if (loc >= 0) {
        gl.enableVertexAttribArray(loc);
        gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
        const t0 = performance.now();
        for (let pass = 0; pass < 4; pass += 1) {
          gl.drawArrays(gl.TRIANGLES, 0, 3000);
        }
        gl.finish();
        benchmarkMs = performance.now() - t0;
        gl.disableVertexAttribArray(loc);
      }
      gl.deleteBuffer(buf);
      gl.deleteProgram(prog);
      gl.deleteShader(vs);
      gl.deleteShader(fs);
    }
  } catch {
    // Fallback to heuristic if driver rejects offscreen micro-shader
  }

  const tier = classifyHardwareTier({
    isSoftwareWebGL,
    isIntegratedGpu,
    deviceMemoryGb: mem,
    hardwareConcurrency: hw,
    benchmarkMs,
  });

  return {
    isSoftwareWebGL,
    isIntegratedGpu,
    rendererName,
    deviceMemoryGb: mem,
    hardwareConcurrency: hw,
    benchmarkMs: Number(benchmarkMs.toFixed(2)),
    recommendedPreset: tier.preset,
    recommendedResolutionScale: tier.resolutionScale,
  };
}

export function computeRollingPerfStats(frameTimesMs: number[]): {
  fps: number;
  avgFps: number;
  low1Fps: number;
  avgFrameMs: number;
} {
  if (frameTimesMs.length === 0) {
    return { fps: 60, avgFps: 60, low1Fps: 60, avgFrameMs: 16.67 };
  }
  const latest = Math.max(1, frameTimesMs[frameTimesMs.length - 1]);
  let sum = 0;
  for (let i = 0; i < frameTimesMs.length; i += 1) {
    sum += frameTimesMs[i];
  }
  const avgFrameMs = Math.max(1, sum / frameTimesMs.length);
  const sorted = [...frameTimesMs].sort((a, b) => a - b);
  const p99Idx = Math.min(sorted.length - 1, Math.floor(sorted.length * 0.99));
  const p99Ms = Math.max(1, sorted[p99Idx]);

  return {
    fps: Math.round(1000 / latest),
    avgFps: Number((1000 / avgFrameMs).toFixed(1)),
    low1Fps: Number((1000 / p99Ms).toFixed(1)),
    avgFrameMs: Number(avgFrameMs.toFixed(2)),
  };
}

/**
 * Hysteresis-guarded adaptive quality controller.
 * Smoothly scales resolution and preset down under sustained frame drops and restores gently when headroom returns.
 */
export class AdaptiveGraphicsGovernor {
  preset: RacingGraphicsPreset;
  resolutionScale: number;
  manualOverride = false;

  private readonly windowMs: number[] = [];
  private readonly maxWindow = 48;
  private lastChangeAtMs = 0;
  private lowStreakStartMs = 0;
  private highStreakStartMs = 0;

  constructor(initialPreset: RacingGraphicsPreset, initialScale: number) {
    this.preset = initialPreset;
    this.resolutionScale = initialScale;
  }

  setManualPreset(preset: RacingGraphicsPreset): void {
    this.preset = preset;
    this.manualOverride = true;
    this.resolutionScale = preset === 'low' ? 0.8 : preset === 'medium' ? 0.92 : 1.0;
    this.lastChangeAtMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
  }

  recordFrame(frameTimeMs: number, nowMs: number): {
    changed: boolean;
    preset: RacingGraphicsPreset;
    resolutionScale: number;
    stats: ReturnType<typeof computeRollingPerfStats>;
  } {
    const clamped = Math.max(4, Math.min(250, frameTimeMs));
    this.windowMs.push(clamped);
    if (this.windowMs.length > this.maxWindow) {
      this.windowMs.shift();
    }
    const stats = computeRollingPerfStats(this.windowMs);

    if (this.manualOverride || this.windowMs.length < 24) {
      return { changed: false, preset: this.preset, resolutionScale: this.resolutionScale, stats };
    }

    const sinceLast = nowMs - this.lastChangeAtMs;
    let changed = false;

    // Sustained slow frames (> 29ms avg -> < ~34 FPS) for >= 2.2s, with 4.5s cooldown
    if (stats.avgFrameMs > 29) {
      this.highStreakStartMs = 0;
      if (this.lowStreakStartMs === 0) this.lowStreakStartMs = nowMs;
      if (nowMs - this.lowStreakStartMs >= 2200 && sinceLast >= 4500) {
        if (this.resolutionScale > 0.72) {
          this.resolutionScale = Number(Math.max(0.7, this.resolutionScale - 0.14).toFixed(2));
          changed = true;
        } else {
          const idx = PRESET_ORDER.indexOf(this.preset);
          if (idx > 0) {
            this.preset = PRESET_ORDER[idx - 1];
            changed = true;
          }
        }
        if (changed) {
          this.lastChangeAtMs = nowMs;
          this.lowStreakStartMs = 0;
        }
      }
    } else if (stats.avgFrameMs < 14.5) {
      // Sustained fast headroom (< 14.5ms avg -> > ~69 FPS) for >= 8s, with 9s cooldown
      this.lowStreakStartMs = 0;
      if (this.highStreakStartMs === 0) this.highStreakStartMs = nowMs;
      if (nowMs - this.highStreakStartMs >= 8000 && sinceLast >= 9000) {
        if (this.resolutionScale < 0.98) {
          this.resolutionScale = Number(Math.min(1.0, this.resolutionScale + 0.1).toFixed(2));
          changed = true;
        } else {
          const idx = PRESET_ORDER.indexOf(this.preset);
          if (idx < PRESET_ORDER.length - 1 && idx < 2) {
            this.preset = PRESET_ORDER[idx + 1];
            changed = true;
          }
        }
        if (changed) {
          this.lastChangeAtMs = nowMs;
          this.highStreakStartMs = 0;
        }
      }
    } else {
      this.lowStreakStartMs = 0;
      this.highStreakStartMs = 0;
    }

    return { changed, preset: this.preset, resolutionScale: this.resolutionScale, stats };
  }
}
