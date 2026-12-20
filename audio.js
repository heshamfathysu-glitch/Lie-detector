// High-resolution voice analysis: 16 kHz, 10 ms hop.
// Per frame: loudness, YIN pitch, periodicity (HNR), peak amplitude.
// Every 4th frame: 512-point spectrum (centroid, high-band energy, spectrogram column).

export const SR = 16000, HOP = 160, WIN = 640, YW = 400;
const TAU_MIN = Math.floor(SR / 500), TAU_MAX = Math.floor(SR / 70);
const N = 512, BINS = 128; // spectrogram: 0..4 kHz at 31.25 Hz per bin

const hann = new Float32Array(N).map((_, i) => 0.5 - 0.5 * Math.cos(2 * Math.PI * i / (N - 1)));
const re = new Float32Array(N), im = new Float32Array(N);

function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const a = -2 * Math.PI / len, wr = Math.cos(a), wi = Math.sin(a);
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const p = i + k, q = p + len / 2;
        const tr = re[q] * cr - im[q] * ci, ti = re[q] * ci + im[q] * cr;
        re[q] = re[p] - tr; im[q] = im[p] - ti; re[p] += tr; im[p] += ti;
        const nr = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = nr;
      }
    }
  }
}

const d = new Float32Array(TAU_MAX + 2);
function yin(x, o) {
  // difference function + cumulative mean normalisation
  d[0] = 1; let run = 0;
  for (let tau = 1; tau <= TAU_MAX + 1; tau++) {
    let s = 0;
    for (let j = 0; j < YW; j++) { const v = x[o + j] - x[o + j + tau]; s += v * v; }
    run += s; d[tau] = run ? s * tau / run : 1;
  }
  let tau = -1;
  for (let t = TAU_MIN; t <= TAU_MAX; t++) {
    if (d[t] < 0.15) { while (t + 1 <= TAU_MAX && d[t + 1] < d[t]) t++; tau = t; break; }
  }
  if (tau < 0) {
    let best = 1; for (let t = TAU_MIN; t <= TAU_MAX; t++) if (d[t] < best) { best = d[t]; tau = t; }
    if (best > 0.35) return { f0: 0, ap: best };
  }
  const a = d[tau - 1], b = d[tau], c = d[tau + 1], den = a - 2 * b + c;
  const sh = den ? 0.5 * (a - c) / den : 0;
  return { f0: SR / (tau + sh), ap: Math.max(1e-4, b) };
}

export class VoiceAnalyzer {
  constructor(onFrame) {
    this.buf = new Float32Array(SR * 2); this.len = 0; this.n = 0; this.onFrame = onFrame;
  }
  push(s) {
    if (this.len + s.length > this.buf.length) {
      const nb = new Float32Array(Math.max(this.buf.length * 2, this.len + s.length)); nb.set(this.buf.subarray(0, this.len)); this.buf = nb;
    }
    this.buf.set(s, this.len); this.len += s.length;
    let o = 0;
    while (o + WIN <= this.len) { this.frame(this.buf, o); o += HOP; }
    this.buf.copyWithin(0, o, this.len); this.len -= o;
  }
  frame(x, o) {
    let e = 0, pk = 0;
    for (let i = o; i < o + YW; i++) { const v = x[i]; e += v * v; const a = v < 0 ? -v : v; if (a > pk) pk = a; }
    const rms = Math.sqrt(e / YW);
    const f = { t: (this.n * HOP + YW / 2) / SR, rms, pk, f0: 0, hnr: NaN };
    if (rms > 2e-4) {
      const y = yin(x, o);
      if (y.f0) { f.f0 = y.f0; f.hnr = 10 * Math.log10((1 - y.ap) / y.ap); }
    }
    if (this.n % 4 === 0) {
      for (let i = 0; i < N; i++) { re[i] = (x[o + i] || 0) * hann[i]; im[i] = 0; }
      fft(re, im);
      const col = new Float32Array(BINS); let sw = 0, se = 0, hi = 0, all = 0;
      for (let k = 1; k < N / 2; k++) {
        const p = re[k] * re[k] + im[k] * im[k], hz = k * SR / N;
        if (k < BINS) col[k] = 10 * Math.log10(p + 1e-12);
        if (hz >= 80) { sw += p * hz; se += p; all += p; if (hz >= 1000 && hz <= 4000) hi += p; }
      }
      f.col = col; f.cent = se ? sw / se : NaN; f.hiRatio = all ? hi / all * 100 : NaN;
    }
    this.n++; this.onFrame(f);
  }
}

// Decode any audio/video file to mono 16 kHz samples
export async function decodeFile(file) {
  const ac = new (window.AudioContext || window.webkitAudioContext)();
  const dec = await ac.decodeAudioData(await file.arrayBuffer());
  ac.close?.();
  const off = new OfflineAudioContext(1, Math.ceil(dec.duration * SR), SR);
  const src = off.createBufferSource(); src.buffer = dec; src.connect(off.destination); src.start();
  return (await off.startRendering()).getChannelData(0);
}

// Streaming linear resampler to 16 kHz for live microphone input
export class Resampler {
  constructor(rate) { this.step = rate / SR; this.pos = 0; this.prev = 0; }
  run(inp) {
    const out = [], v = i => (i < 0 ? this.prev : inp[i]);
    let p = this.pos;
    while (p < inp.length - 1) { const i = Math.floor(p), fr = p - i; out.push(v(i) + (v(i + 1) - v(i)) * fr); p += this.step; }
    this.pos = p - inp.length; this.prev = inp[inp.length - 1];
    return Float32Array.from(out);
  }
}

// ---- Window-level voice measures ----
const mean = a => a.length ? a.reduce((s, v) => s + v, 0) / a.length : NaN;

// f0 perturbation (jitter) and amplitude perturbation (shimmer) between consecutive voiced frames
export function perturbation(fr) {
  const j = [], s = [], T = [], A = [];
  for (let i = 1; i < fr.length; i++) {
    const a = fr[i - 1], b = fr[i];
    if (a.f0 && b.f0 && Math.abs(b.f0 / a.f0 - 1) < 0.2) {
      j.push(Math.abs(1 / b.f0 - 1 / a.f0)); T.push(1 / b.f0);
      s.push(Math.abs(b.pk - a.pk)); A.push(b.pk);
    }
  }
  return { jitter: j.length > 5 ? mean(j) / mean(T) * 100 : NaN, shimmer: s.length > 5 ? mean(s) / mean(A) * 100 : NaN };
}

// Share of pitch-contour modulation in the 8-12 Hz band (vocal micro-tremor)
export function tremor(fr) {
  const runs = []; let cur = [];
  for (const f of fr) { if (f.f0) cur.push(f.f0); else { if (cur.length >= 30) runs.push(cur); cur = []; } }
  if (cur.length >= 30) runs.push(cur);
  let band = 0, tot = 0;
  for (const r of runs) {
    const n = r.length, m = mean(r), c = r.map(v => 1200 * Math.log2(v / m));
    const xm = (n - 1) / 2, cm = mean(c); let sxy = 0, sxx = 0;
    c.forEach((v, i) => { sxy += (i - xm) * (v - cm); sxx += (i - xm) ** 2; });
    const sl = sxx ? sxy / sxx : 0, z = c.map((v, i) => v - cm - sl * (i - xm));
    for (let hz = 3; hz <= 20; hz++) {
      let a = 0, b = 0;
      for (let i = 0; i < n; i++) { const ph = 2 * Math.PI * hz * i / 100; a += z[i] * Math.cos(ph); b += z[i] * Math.sin(ph); }
      const p = a * a + b * b; tot += p; if (hz >= 8 && hz <= 12) band += p;
    }
  }
  return tot ? band / tot * 100 : NaN;
}

// Syllable-like energy peaks per second
export function speechRate(fr, speak) {
  let peaks = 0, last = -1;
  for (let i = 2; i < fr.length - 2; i++) {
    const e = fr[i].rms;
    if (e > speak && fr[i].f0 && e >= fr[i - 1].rms && e >= fr[i + 1].rms && e > fr[i - 2].rms && e > fr[i + 2].rms && i - last >= 10) {
      let lo = e; for (let k = Math.max(0, i - 15); k < i; k++) lo = Math.min(lo, fr[k].rms);
      if (e > lo * 1.4) { peaks++; last = i; }
    }
  }
  const dur = fr.length ? fr.at(-1).t - fr[0].t : 0;
  return dur > 0.5 ? peaks / dur : NaN;
}
