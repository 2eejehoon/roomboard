import type { Page } from '@playwright/test';

// 007 research R1: counts what each frame asks of the GPU from the page's own WebGL2 calls (no app hook, so a production
// build measures the same way). Install with page.addInitScript(probe) before the page starts; read with sample(page, ms).
// Draws to the default framebuffer are the main pass, to any other (the shadow map) the shadow pass. uploadBytes is the
// largest single frame's buffer upload in the window, mainInstances the most instances one main-pass draw had (007 T023: the arena
// floor's 576 blocks show the arena is drawn).
export type Stats = { mainInstances: number; mainDraws: number; shadowDraws: number; mainTris: number; shadowTris: number; uploadBytes: number; textures: number; textureMB: number; frameP50: number; frameP95: number; longTaskMs: number };
type Probe = { __scene: { sample(ms: number): Promise<Stats> } };

export function probe() {
  const gl = WebGL2RenderingContext.prototype;
  let offscreen = false;
  const frame = { mainInstances: 0, mainDraws: 0, shadowDraws: 0, mainTris: 0, shadowTris: 0, uploadBytes: 0 };
  const draw = (count: number, instances = 1) => {
    const tris = Math.floor(count / 3) * instances;
    if (offscreen) [frame.shadowDraws, frame.shadowTris] = [frame.shadowDraws + 1, frame.shadowTris + tris];
    else [frame.mainDraws, frame.mainTris, frame.mainInstances] = [frame.mainDraws + 1, frame.mainTris + tris, Math.max(frame.mainInstances, instances)];
  };
  const wrap = <K extends keyof WebGL2RenderingContext>(name: K, before: (...a: number[]) => void) => {
    const f = gl[name] as (...a: unknown[]) => unknown;
    (gl as unknown as Record<string, unknown>)[name] = function (this: WebGL2RenderingContext, ...a: unknown[]) {
      before(...(a as number[]));
      return f.apply(this, a);
    };
  };
  wrap('bindFramebuffer', (_t, fb) => void (offscreen = fb !== null));
  wrap('drawElements', (_m, count) => draw(count));
  wrap('drawArrays', (_m, _first, count) => draw(count));
  wrap('drawElementsInstanced', (_m, count, _t, _o, n) => draw(count, n));
  wrap('drawArraysInstanced', (_m, _first, count, n) => draw(count, n));
  // 007 R3: vertex and instance data sent to the GPU, so a block change shows what it re-uploads even where frame time hides it.
  // bufferSubData(target, dstOffset, src, srcOffset?, length?): offset and length count elements of src.
  wrap('bufferData', (...a: unknown[]) => void (frame.uploadBytes += typeof a[1] === 'number' ? a[1] : ((a[1] as ArrayBufferView | null)?.byteLength ?? 0)));
  wrap('bufferSubData', (...a: unknown[]) => {
    const [src, from = 0, length] = a.slice(2) as [ArrayBufferView & { BYTES_PER_ELEMENT?: number }, number?, number?];
    const per = src.BYTES_PER_ELEMENT ?? 1;
    frame.uploadBytes += length ? length * per : src.byteLength - from * per;
  });
  // Texture memory: RGBA8 assumed (4 bytes a texel, mip chains ignored); a compressed upload counts its own byte length.
  const textures = new Map<WebGLTexture, number>();
  let bound: WebGLTexture | null = null;
  wrap('bindTexture', (_t, tex) => void (bound = tex as unknown as WebGLTexture | null));
  wrap('deleteTexture', (tex) => void textures.delete(tex as unknown as WebGLTexture));
  const size = (bytes: number, level: number) => bound && level === 0 && textures.set(bound, Math.max(textures.get(bound) ?? 0, bytes));
  wrap('texImage2D', (...a: unknown[]) => {
    const [level, w, h] = [a[1] as number, ...(a.length >= 8 ? [a[3], a[4]] : [(a[5] as { width?: number })?.width, (a[5] as { height?: number })?.height])] as number[];
    size((w ?? 0) * (h ?? 0) * 4, level);
  });
  wrap('texStorage2D', (_t, _levels, _f, w, h) => size(w * h * 4, 0));
  wrap('compressedTexImage2D', (...a: unknown[]) => size((a.at(-1) as ArrayBufferView)?.byteLength ?? 0, a[1] as number));

  const longTasks: number[] = [];
  new PerformanceObserver((l) => l.getEntries().forEach((e) => longTasks.push(e.duration))).observe({ type: 'longtask' });
  const pct = (a: number[], q: number) => [...a].sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(a.length * q))] ?? 0;
  (window as unknown as Probe).__scene = {
    sample: (ms) =>
      new Promise((resolve) => {
        const frames: (typeof frame & { at: number })[] = [];
        const lt0 = longTasks.length;
        const end = performance.now() + ms;
        const tick = (at: number) => {
          frames.push({ ...frame, at });
          Object.assign(frame, { mainInstances: 0, mainDraws: 0, shadowDraws: 0, mainTris: 0, shadowTris: 0, uploadBytes: 0 });
          if (at < end) return requestAnimationFrame(tick);
          const counted = frames.slice(1); // the first holds draws from before the window
          const median = (k: keyof typeof frame) => pct(counted.map((f) => f[k]), 0.5);
          const gaps = counted.map((f, i) => f.at - frames[i]!.at);
          resolve({
            mainInstances: Math.max(0, ...counted.map((f) => f.mainInstances)),
            mainDraws: median('mainDraws'), shadowDraws: median('shadowDraws'), mainTris: median('mainTris'), shadowTris: median('shadowTris'),
            uploadBytes: Math.max(0, ...counted.map((f) => f.uploadBytes)),
            textures: textures.size, textureMB: +([...textures.values()].reduce((s, b) => s + b, 0) / 2 ** 20).toFixed(2),
            frameP50: +pct(gaps, 0.5).toFixed(1), frameP95: +pct(gaps, 0.95).toFixed(1),
            longTaskMs: Math.round(longTasks.slice(lt0).reduce((s, d) => s + d, 0)),
          });
        };
        requestAnimationFrame(tick);
      }),
  };
}

export const sample = (page: Page, ms = 4000) => page.evaluate((ms) => (window as unknown as Probe).__scene.sample(ms), ms);
