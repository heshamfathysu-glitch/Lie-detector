// MediaPipe is loaded from the jsDelivr CDN and the face model from Google's model storage
const MP = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.35';
const MODEL = 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';
import { VoiceAnalyzer, decodeFile, Resampler, perturbation, tremor, speechRate, SR } from './audio.js';

const $ = id => document.getElementById(id);
const vid = $('vid'), ov = $('ov'), octx = ov.getContext('2d');
const status = t => { $('status').textContent = t; };
const prog = p => { $('pg').style.width = Math.round(p * 100) + '%'; };
const fmt = (v, d = 0) => Number.isFinite(v) ? v.toLocaleString('ar-EG', { maximumFractionDigits: d, minimumFractionDigits: d }) : '—';
const mean = a => a.length ? a.reduce((s, v) => s + v, 0) / a.length : NaN;
const sd = a => { if (a.length < 2) return 0; const m = mean(a); return Math.sqrt(mean(a.map(v => (v - m) ** 2))); };
const pct = (a, p) => { if (!a.length) return NaN; const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(p * s.length))]; };

// key, label, unit, decimals, minimum spread, weight, group
const FEATS = [
  ['blinkRate', 'معدل الرمش', 'رمشة/د', 0, 4, 1, 'وجه'],
  ['gaze', 'تحويل النظر', '%', 0, 4, 1, 'وجه'],
  ['browUp', 'رفع الحاجبين', '%', 0, 3, 1, 'وجه'],
  ['browDown', 'تقطيب الحاجبين', '%', 0, 3, 0.8, 'وجه'],
  ['press', 'ضغط الشفاه', '%', 0, 3, 1, 'وجه'],
  ['smileAsym', 'عدم تماثل الابتسامة', '%', 0, 2, 0.8, 'وجه'],
  ['head', 'حركة الرأس', '°/ث', 1, 2, 0.8, 'وجه'],
  ['f0', 'طبقة الصوت', 'هرتز', 1, 3, 1.3, 'صوت'],
  ['f0range', 'مدى طبقة الصوت', 'هرتز', 0, 5, 1.1, 'صوت'],
  ['jitter', 'ارتعاش التردد (Jitter)', '%', 2, 0.15, 1.3, 'صوت'],
  ['shimmer', 'ارتعاش الشدة (Shimmer)', '%', 1, 1, 1.2, 'صوت'],
  ['hnr', 'نقاء الصوت (HNR)', 'dB', 1, 0.8, 1.1, 'صوت'],
  ['tremor', 'رعشة دقيقة 8-12 هرتز', '%', 0, 3, 1.2, 'صوت'],
  ['cent', 'حدة الصوت (المركز الطيفي)', 'هرتز', 0, 40, 1, 'صوت'],
  ['hiRatio', 'طاقة الترددات العالية', '%', 1, 1.5, 1, 'صوت'],
  ['loud', 'ارتفاع الصوت', 'dB', 1, 1, 1, 'صوت'],
  ['pause', 'الصمت والتردد', '%', 0, 5, 1.1, 'صوت'],
  ['rate', 'سرعة الكلام', 'مقطع/ث', 1, 0.4, 1, 'صوت'],
];
const FMAP = Object.fromEntries(FEATS.map(f => [f[0], f]));

// ---------- Face model ----------
let landmarker = null;
async function loadModel() {
  try {
    const { FilesetResolver, FaceLandmarker } = await import(MP + '/vision_bundle.mjs');
    const fs = await FilesetResolver.forVisionTasks(MP + '/wasm');
    const opts = dlg => ({
      baseOptions: { modelAssetPath: MODEL, delegate: dlg },
      runningMode: 'VIDEO', numFaces: 1, outputFaceBlendshapes: true, outputFacialTransformationMatrixes: true,
    });
    try { landmarker = await FaceLandmarker.createFromOptions(fs, opts('GPU')); }
    catch { landmarker = await FaceLandmarker.createFromOptions(fs, opts('CPU')); }
    status('جاهز. صوّر فيديو أو ارفعه أو شغّل الكاميرا المباشرة.');
  } catch (e) {
    console.error(e); status('تعذر تحميل نموذج الوجه في هذا المتصفح. سيُحلَّل الصوت فقط.');
  }
}

let lastTs = 0;
function faceFrame(t) {
  if (!landmarker || vid.readyState < 2) return null;
  let ts = performance.now(); if (ts <= lastTs) ts = lastTs + 1; lastTs = ts;
  const r = landmarker.detectForVideo(vid, ts);
  drawOverlay(r);
  if (!r.faceBlendshapes?.length) return { t, face: false };
  const b = {}; for (const c of r.faceBlendshapes[0].categories) b[c.categoryName] = c.score;
  const g = k => b[k] || 0, m = r.facialTransformationMatrixes?.[0]?.data;
  let yaw = 0, pitch = 0;
  if (m) { yaw = Math.atan2(m[8], m[10]) * 57.3; pitch = Math.asin(Math.max(-1, Math.min(1, -m[9]))) * 57.3; }
  const look = Math.max((g('eyeLookOutLeft') + g('eyeLookInRight')) / 2, (g('eyeLookInLeft') + g('eyeLookOutRight')) / 2,
    (g('eyeLookUpLeft') + g('eyeLookUpRight')) / 2, (g('eyeLookDownLeft') + g('eyeLookDownRight')) / 2);
  return {
    t, face: true, blink: (g('eyeBlinkLeft') + g('eyeBlinkRight')) / 2, gaze: look * 100,
    browUp: g('browInnerUp') * 100, browDown: (g('browDownLeft') + g('browDownRight')) / 2 * 100,
    press: (g('mouthPressLeft') + g('mouthPressRight') + g('mouthRollLower') + g('mouthRollUpper')) / 4 * 100,
    smileAsym: Math.abs(g('mouthSmileLeft') - g('mouthSmileRight')) * 100, yaw, pitch,
  };
}
function drawOverlay(r) {
  if (ov.width !== vid.videoWidth) { ov.width = vid.videoWidth; ov.height = vid.videoHeight; }
  octx.clearRect(0, 0, ov.width, ov.height);
  const lm = r.faceLandmarks?.[0]; if (!lm) return;
  octx.fillStyle = '#d6127e'; const s = Math.max(1.5, ov.width / 320);
  for (let i = 0; i < lm.length; i += 3) octx.fillRect(lm[i].x * ov.width - s / 2, lm[i].y * ov.height - s / 2, s, s);
}

// ---------- Windows ----------
function speakLevel(vf) {
  const rr = vf.map(f => f.rms);
  return Math.max(0.003, Math.min(pct(rr, 0.1) * 2.5, pct(rr, 0.5) * 0.8));
}
function voiceWin(F, speak) {
  const w = {};
  if (F.length < 50) return w;
  const loud = F.filter(f => f.rms > speak), voiced = loud.filter(f => f.f0).map(f => f.f0);
  w.pause = (1 - loud.length / F.length) * 100;
  if (loud.length >= 10) w.loud = mean(loud.map(f => 20 * Math.log10(f.rms)));
  if (voiced.length >= 15) {
    w.f0 = pct(voiced, 0.5); w.f0range = pct(voiced, 0.9) - pct(voiced, 0.1);
    const v = F.map(f => (f.rms > speak ? f : { ...f, f0: 0 }));
    Object.assign(w, perturbation(v));
    w.tremor = tremor(v);
    w.hnr = mean(loud.filter(f => f.f0 && Number.isFinite(f.hnr)).map(f => f.hnr));
    w.rate = speechRate(F, speak);
  }
  const sp = loud.filter(f => Number.isFinite(f.cent));
  if (sp.length >= 5) { w.cent = mean(sp.map(f => f.cent)); w.hiRatio = mean(sp.map(f => f.hiRatio)); }
  return w;
}
function windows(face, vf, dur) {
  const W = 2, step = 0.5, out = [], speak = vf.length ? speakLevel(vf) : 0;
  let fi = 0;
  for (let s = 0; s + W <= dur + 0.01; s += step) {
    const e = s + W, w = { t: s + W / 2 };
    while (fi < face.length && face[fi].t < s) fi++;
    const F = []; for (let i = fi; i < face.length && face[i].t < e; i++) F.push(face[i]);
    const Ff = F.filter(f => f.face);
    if (Ff.length >= 3 && Ff.length / F.length > 0.5) {
      let blinks = 0; for (let i = 1; i < Ff.length; i++) if (Ff[i].blink > 0.45 && Ff[i - 1].blink <= 0.45) blinks++;
      w.blinkRate = blinks / W * 60;
      for (const k of ['gaze', 'browUp', 'browDown', 'press', 'smileAsym']) w[k] = mean(Ff.map(f => f[k]));
      const mv = []; for (let i = 1; i < Ff.length; i++) { const dt = Ff[i].t - Ff[i - 1].t; if (dt > 0 && dt < 0.5) mv.push((Math.abs(Ff[i].yaw - Ff[i - 1].yaw) + Math.abs(Ff[i].pitch - Ff[i - 1].pitch)) / dt); }
      w.head = mean(mv);
    }
    const a = Math.max(0, Math.floor(s * 100) - 2), b = Math.min(vf.length, Math.ceil(e * 100) + 2);
    Object.assign(w, voiceWin(vf.slice(a, b).filter(f => f.t >= s && f.t < e), speak));
    out.push(w);
  }
  return out;
}

// ---------- Scoring ----------
function analyse(wins, baseSec, sens) {
  const base = wins.filter(w => w.t + 1 <= baseSec), test = wins.filter(w => w.t - 1 > baseSec);
  const stats = {};
  for (const [k, , , , minSd] of FEATS) {
    const b = base.map(w => w[k]).filter(Number.isFinite);
    if (b.length < 4) continue;
    const m = mean(b); stats[k] = { m, s: Math.max(sd(b), minSd / sens, Math.abs(m) * 0.04 / sens) };
  }
  for (const w of wins) {
    const zs = [];
    for (const k in stats) if (Number.isFinite(w[k])) { const z = (w[k] - stats[k].m) / stats[k].s; zs.push({ k, z, a: Math.min(5, Math.abs(z)) * FMAP[k][5] }); }
    zs.sort((x, y) => y.a - x.a);
    w.S = zs.length ? mean(zs.slice(0, 3).map(x => x.a)) : NaN; w.top = zs.slice(0, 3);
  }
  const Sb = Math.max(0.4, pct(base.map(w => w.S).filter(Number.isFinite), 0.5) || 1);
  const center = 1 + 0.75 / sens;
  for (const w of wins) w.score = Number.isFinite(w.S) ? 100 / (1 + Math.exp(-3 * (w.S / Sb - center))) : NaN;
  const rows = FEATS.filter(([k]) => stats[k]).map(([k, label, unit, dec, , , grp]) => {
    const tv = test.map(w => w[k]).filter(Number.isFinite), tm = mean(tv);
    return { k, label, unit, dec, grp, b: stats[k].m, t: tm, z: tv.length ? (tm - stats[k].m) / stats[k].s : NaN };
  });
  const ts = test.map(w => w.score).filter(Number.isFinite);
  const overall = ts.length ? Math.round(0.6 * mean(ts) + 0.4 * pct(ts, 0.9)) : NaN;
  const peaks = [];
  for (const w of [...test].filter(w => w.score >= 55).sort((a, b) => b.score - a.score))
    if (peaks.every(p => Math.abs(p.t - w.t) >= 3)) peaks.push(w);
  return { wins, rows, overall, baseSec, nBase: base.length, nTest: ts.length, peaks: peaks.slice(0, 8).sort((a, b) => a.t - b.t), stats };
}

// ---------- Rendering ----------
let lastRes = null;
const reason = x => `${FMAP[x.k][1]} ${x.z > 0 ? 'أعلى' : 'أقل'}`;
function render(res, demo) {
  const { rows, overall, baseSec } = res;
  $('score').textContent = Number.isFinite(overall) ? fmt(overall) + '%' : '--';
  let v = 'البيانات غير كافية', sub = '';
  if (res.nBase < 4) { v = 'خط الأساس قصير'; sub = 'اجعل الفيديو أطول من مدة خط الأساس بـ 10 ثوانٍ على الأقل.'; }
  else if (!Number.isFinite(overall)) sub = 'لم يُرصد وجه أو صوت كافٍ بعد خط الأساس.';
  else if (overall < 35) { v = 'سلوك متسق مع الطبيعي'; sub = 'لا تغيرات تُذكر في الوجه أو الصوت.'; }
  else if (overall < 60) { v = 'تغيرات متوسطة'; sub = 'توتر في بعض اللحظات. راجع القمم في المنحنى.'; }
  else { v = 'توتر مرتفع وتغير واضح'; sub = 'يستحق أسئلة إضافية، وهو ليس دليلًا على الكذب.'; }
  $('verdict').textContent = v; $('sub').textContent = sub;
  $('chartnote').textContent = demo ? 'بيانات تجريبية للعرض. صوّر أو ارفع فيديو لترى نتيجتك.'
    : `المنطقة المظللة هي خط الأساس (أول ${fmt(baseSec)} ثانية). الخط المتقطع حد التوتر المرتفع.`;
  const row = r => {
    const a = Math.abs(r.z), w = Number.isFinite(a) ? Math.min(100, a / 3 * 100) : 0;
    const dir = !Number.isFinite(r.z) ? '' : r.z > 0.3 ? 'أعلى' : r.z < -0.3 ? 'أقل' : 'ثابت';
    return `<tr><td>${r.label}</td><td>${fmt(r.b, r.dec)} <span class="note">${r.unit}</span></td><td>${fmt(r.t, r.dec)}</td>
      <td><div class="bar ${a >= 1.5 ? 'hi' : ''}"><i style="width:${w}%"></i></div><span class="note">${dir} ${Number.isFinite(a) ? fmt(a, 1) + 'σ' : ''}</span></td></tr>`;
  };
  const empty = '<tr><td colspan="4" class="note">لا توجد بيانات كافية.</td></tr>';
  $('featV').innerHTML = rows.filter(r => r.grp === 'صوت').map(row).join('') || empty;
  $('featF').innerHTML = rows.filter(r => r.grp === 'وجه').map(row).join('') || empty;
  $('peaks').innerHTML = res.peaks.length ? res.peaks.map(p => `<li><b>${fmt(p.t, 1)} ث</b> <span class="tag">${fmt(p.score)}%</span> ${p.top.slice(0, 2).map(reason).join('، ')}</li>`).join('')
    : '<li class="note">لا توجد لحظات توتر مرتفع.</li>';
  lastRes = res; drawChart();
}

function drawChart() {
  const svg = $('chart'); if (!lastRes) return;
  const W = svg.clientWidth || 600, H = svg.clientHeight || 260, L = 34, R = 10, T = 12, B = 26;
  const wins = lastRes.wins, dur = Math.max(4, (wins.at(-1)?.t || 3) + 1);
  const x = t => L + (W - L - R) * t / dur, y = v => T + (H - T - B) * (1 - v / 100);
  let p = '', pen = false;
  for (const w of wins) { if (Number.isFinite(w.score)) { p += (pen ? 'L' : 'M') + x(w.t).toFixed(1) + ' ' + y(w.score).toFixed(1); pen = true; } else pen = false; }
  const ticks = [], st = dur > 120 ? 30 : dur > 40 ? 10 : 5;
  for (let t = 0; t <= dur; t += st) ticks.push(t);
  const bx = x(Math.min(lastRes.baseSec, dur));
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svg.innerHTML = `<rect x="${x(0)}" y="${T}" width="${Math.max(0, bx - x(0))}" height="${H - T - B}" fill="var(--sea)"/>
    ${[0, 50, 100].map(v => `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" stroke="var(--rule)"/><text x="${L - 6}" y="${y(v) + 4}" font-size="12" text-anchor="end" fill="var(--mute)">${v}</text>`).join('')}
    <line x1="${L}" x2="${W - R}" y1="${y(60)}" y2="${y(60)}" stroke="var(--acc)" stroke-dasharray="5 4"/>
    ${ticks.map(t => `<text x="${x(t)}" y="${H - 8}" font-size="12" text-anchor="middle" fill="var(--mute)">${t}ث</text>`).join('')}
    <text x="${(x(0) + bx) / 2}" y="${T + 16}" font-size="12" text-anchor="middle" fill="var(--ink)">خط الأساس</text>
    <path d="${p}" fill="none" stroke="var(--line)" stroke-width="2.5" stroke-linejoin="round"/>
    ${lastRes.peaks.map(w => `<circle cx="${x(w.t)}" cy="${y(w.score)}" r="5" fill="var(--acc)"/><text x="${x(w.t)}" y="${y(w.score) - 9}" font-size="12" text-anchor="middle" fill="var(--acc)" font-weight="700">${Math.round(w.t)}ث</text>`).join('')}`;
}
const chartRO = new ResizeObserver(drawChart); chartRO.observe($('chart'));

// ---------- Voice lab (live spectrogram + pitch contour) ----------
const spec = $('spec'), sctx = spec.getContext('2d'), pc = $('pitch'), pctx = pc.getContext('2d');
let specIdx = 0;
const ramp = v => { // 0..1 -> navy, purple, magenta, amber, cream
  const s = [[13, 28, 36], [80, 30, 110], [214, 18, 126], [245, 166, 35], [255, 255, 230]];
  const f = Math.max(0, Math.min(0.999, v)) * (s.length - 1), i = Math.floor(f), r = f - i;
  return s[i].map((c, j) => Math.round(c + (s[i + 1][j] - c) * r));
};
function resetLab() { specIdx = 0; sctx.fillStyle = 'rgb(13,28,36)'; sctx.fillRect(0, 0, spec.width, spec.height); pctx.clearRect(0, 0, pc.width, pc.height); }
function drawLab(vf, tNow) {
  const img = sctx.createImageData(1, spec.height);
  while (specIdx < vf.length && vf[specIdx].t <= tNow) {
    const f = vf[specIdx++]; if (!f.col) continue;
    sctx.drawImage(spec, -1, 0);
    for (let yv = 0; yv < spec.height; yv++) {
      const k = Math.floor((spec.height - 1 - yv) * 128 / spec.height), c = ramp((f.col[k] + 95) / 75), o = yv * 4;
      img.data[o] = c[0]; img.data[o + 1] = c[1]; img.data[o + 2] = c[2]; img.data[o + 3] = 255;
    }
    sctx.putImageData(img, spec.width - 1, 0);
  }
  const W = pc.width, H = pc.height, t0 = tNow - 8;
  const yy = hz => H - (Math.log(hz / 70) / Math.log(450 / 70)) * H, xx = t => (t - t0) / 8 * W;
  pctx.clearRect(0, 0, W, H);
  const st = lastRes?.stats?.f0;
  if (st) { pctx.fillStyle = 'rgba(191,227,238,.35)'; const a = yy(st.m + st.s * 2), b = yy(Math.max(71, st.m - st.s * 2)); pctx.fillRect(0, a, W, b - a); }
  pctx.strokeStyle = 'rgba(150,150,150,.35)'; pctx.fillStyle = 'rgba(150,150,150,.9)'; pctx.font = '20px Overpass, sans-serif';
  for (const hz of [100, 200, 300]) { pctx.beginPath(); pctx.moveTo(0, yy(hz)); pctx.lineTo(W, yy(hz)); pctx.stroke(); pctx.fillText(hz + ' Hz', 6, yy(hz) - 4); }
  pctx.fillStyle = '#d6127e';
  const now = [];
  for (let i = Math.max(0, Math.floor(t0 * 100) - 5); i < vf.length && vf[i].t <= tNow; i++) {
    const f = vf[i]; if (f.t < t0 || !f.f0) continue;
    pctx.fillRect(xx(f.t) - 2, yy(f.f0) - 2, 4, 4); if (f.t > tNow - 0.4) now.push(f.f0);
  }
  const live = voiceWin(vf.slice(Math.max(0, Math.floor((tNow - 2) * 100)), Math.ceil(tNow * 100) + 1), vf.length ? speakLevel(vf.slice(-3000)) : 0);
  $('m-f0').textContent = now.length ? fmt(pct(now, 0.5), 1) : '—';
  for (const k of ['jitter', 'shimmer', 'hnr', 'tremor', 'cent']) $('m-' + k).textContent = fmt(live[k], FMAP[k][3]);
}

// ---------- Demo ----------
function demo() {
  let seed = 7; const r = () => (seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5;
  const wins = [];
  for (let t = 1; t <= 60; t += 0.5) {
    const b = Math.exp(-((t - 29) ** 2) / 6) + Math.exp(-((t - 47) ** 2) / 4) * 0.7;
    wins.push({ t, blinkRate: 17 + r() * 5 + b * 14, gaze: 12 + r() * 4 + b * 10, browUp: 8 + r() * 3 + b * 6, browDown: 10 + r() * 3,
      press: 6 + r() * 2 + b * 5, smileAsym: 3 + r() * 1.5, head: 7 + r() * 3 + b * 5, f0: 132 + r() * 5 + b * 18, f0range: 40 + r() * 10 + b * 15,
      jitter: 0.9 + r() * 0.2 + b * 0.6, shimmer: 6 + r() * 1.2 + b * 3, hnr: 14 + r() * 1.5 - b * 3, tremor: 18 + r() * 6 + b * 14,
      cent: 900 + r() * 80 + b * 160, hiRatio: 12 + r() * 2 + b * 4, loud: -24 + r() * 1.5, pause: 22 + r() * 8 + b * 15, rate: 4 + r() * 0.6 - b * 1 });
  }
  render(analyse(wins, 15, sens()), true);
}

// ---------- Sessions ----------
const sens = () => +$('sens').value || 3;
const baseSec = () => Math.max(5, +$('base').value || 15);
let running = null, data = null;
function rerender() { if (data) render(analyse(windows(data.face, data.vf, data.dur), baseSec(), sens()), false); else demo(); }

async function runFile(file) {
  if (!file) return;
  stopAll(); resetLab();
  status('جاري تحليل الصوت بدقة 10 مللي ثانية...'); prog(0);
  const vf = [], va = new VoiceAnalyzer(f => vf.push(f));
  try {
    const pcm = await decodeFile(file);
    for (let i = 0; i < pcm.length; i += SR) { va.push(pcm.subarray(i, i + SR)); prog(i / pcm.length * 0.3); await new Promise(r => setTimeout(r)); }
  } catch (e) { console.warn(e); status('تعذر قراءة الصوت من هذا الملف. سيُحلَّل الوجه فقط.'); }
  vid.srcObject = null; vid.src = URL.createObjectURL(file); vid.muted = true; mirror();
  const ok = await new Promise(r => { vid.onloadedmetadata = () => r(true); vid.onerror = () => r(false); });
  const dur = vid.duration;
  if (!ok || !Number.isFinite(dur) || dur < 1) { status('تعذر فتح الفيديو.'); return; }
  const face = []; let stop = false;
  data = { face, vf, dur };
  running = { stop: () => { stop = true; vid.pause(); } }; $('stop').disabled = false;
  status(landmarker ? 'جاري قراءة تعبيرات الوجه أثناء تشغيل الفيديو...' : 'جاري التشغيل...');
  const tick = () => {
    if (stop) return;
    const t = vid.currentTime;
    face.push(faceFrame(t) || { t, face: false });
    drawLab(vf, t); prog(0.3 + 0.7 * t / dur);
    if (face.length % 20 === 0) render(analyse(windows(face, vf, t), baseSec(), sens()), false);
    if (!vid.ended) vid.requestVideoFrameCallback ? vid.requestVideoFrameCallback(tick) : requestAnimationFrame(tick);
  };
  try { await vid.play(); } catch { vid.controls = true; status('اضغط تشغيل على الفيديو.'); }
  tick();
  await new Promise(r => { vid.onended = r; const s = running.stop; running.stop = () => { s(); r(); }; });
  data.dur = Math.min(dur, vid.currentTime || dur); finish();
}

// Front / back camera
let facing = 'user', liveStream = null;
function mirror() { const m = facing === 'user' && vid.srcObject; vid.style.transform = ov.style.transform = m ? 'scaleX(-1)' : ''; }
async function flipCamera() {
  facing = facing === 'user' ? 'environment' : 'user';
  $('flip').setAttribute('aria-pressed', facing === 'environment');
  if (!liveStream) { status(facing === 'user' ? 'الكاميرا الأمامية مختارة.' : 'الكاميرا الخلفية مختارة.'); return; }
  try {
    const nv = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { exact: facing } } })
      .catch(() => navigator.mediaDevices.getUserMedia({ video: { facingMode: facing } }));
    const old = liveStream.getVideoTracks()[0];
    liveStream.removeTrack(old); old.stop(); liveStream.addTrack(nv.getVideoTracks()[0]);
    vid.srcObject = new MediaStream(liveStream.getTracks()); await vid.play().catch(() => {});
    mirror();
  } catch { facing = facing === 'user' ? 'environment' : 'user'; status('تعذر تبديل الكاميرا على هذا الجهاز.'); }
}

async function runLive() {
  stopAll(); resetLab();
  let stream;
  try { stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: facing }, audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } }); }
  catch { status('لم يُسمح بالكاميرا أو الميكروفون. اسمح بهما من إعدادات المتصفح، أو استخدم "تصوير بالجوال".'); return; }
  vid.src = ''; vid.srcObject = stream; vid.muted = true; await vid.play().catch(() => {});
  liveStream = stream; mirror();
  const ac = new (window.AudioContext || window.webkitAudioContext)(); await ac.resume?.();
  const src = ac.createMediaStreamSource(stream), proc = ac.createScriptProcessor(2048, 1, 1), mute = ac.createGain();
  mute.gain.value = 0; src.connect(proc); proc.connect(mute); mute.connect(ac.destination);
  const vf = [], face = [], rs = new Resampler(ac.sampleRate), va = new VoiceAnalyzer(f => vf.push(f));
  proc.onaudioprocess = e => va.push(rs.run(e.inputBuffer.getChannelData(0)));
  const t0 = performance.now(); let stop = false;
  data = { face, vf, dur: 0 };
  running = { stop: () => { stop = true; proc.onaudioprocess = null; liveStream.getTracks().forEach(t => t.stop()); liveStream = null; ac.close(); } };
  $('stop').disabled = false;
  const B = baseSec();
  const tick = () => {
    if (stop) return;
    const t = (performance.now() - t0) / 1000;
    face.push(faceFrame(t) || { t, face: false });
    drawLab(vf, vf.length ? vf.at(-1).t : 0);
    status(t < B ? `خط الأساس: اسأل أسئلة عادية (${fmt(B - t)} ث متبقية)` : `التحليل جارٍ: ${fmt(t)} ث. اضغط إيقاف عند الانتهاء.`);
    prog(Math.min(1, t / B));
    if (face.length % 30 === 0) render(analyse(windows(face, vf, t), B, sens()), false);
    requestAnimationFrame(tick);
  };
  tick();
  await new Promise(r => { const s = running.stop; running.stop = () => { s(); r(); }; });
  data.dur = (performance.now() - t0) / 1000; finish();
}

function finish() {
  const { face, vf, dur } = data;
  render(analyse(windows(face, vf, dur), baseSec(), sens()), false);
  prog(1); $('stop').disabled = true; $('dl').disabled = false; running = null;
  const ff = face.filter(f => f.face).length, voiced = vf.filter(f => f.f0).length;
  status(`انتهى التحليل: ${fmt(dur)} ثانية. الوجه ظاهر في ${fmt(face.length ? ff / face.length * 100 : 0)}% من الإطارات، والصوت المنطوق ${fmt(voiced / 100, 1)} ثانية.`);
}
function stopAll() { running?.stop(); }

function download() {
  if (!lastRes) return;
  const keys = FEATS.map(f => f[0]);
  const head = ['time_s', 'score', ...keys].join(',');
  const lines = lastRes.wins.map(w => [w.t, w.score, ...keys.map(k => w[k])].map(v => Number.isFinite(v) ? +v.toFixed(3) : '').join(','));
  const blob = new Blob(['\ufeff' + [head, ...lines].join('\n')], { type: 'text/csv' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'lie-detector-report.csv'; a.click();
}

$('rec').addEventListener('change', e => runFile(e.target.files[0]));
$('up').addEventListener('change', e => runFile(e.target.files[0]));
$('live').addEventListener('click', runLive);
$('stop').addEventListener('click', stopAll);
if (!$('flip')) { // older cached page without the button
  const b = document.createElement('button'); b.id = 'flip'; b.textContent = 'تبديل الكاميرا';
  b.setAttribute('aria-pressed', 'false'); $('live').after(b);
}
$('flip').addEventListener('click', flipCamera);
$('dl').addEventListener('click', download);
$('sens').addEventListener('change', rerender);
$('base').addEventListener('change', () => { if (!running) rerender(); });

resetLab(); demo(); loadModel();
