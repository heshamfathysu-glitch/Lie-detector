import { BleTransport, SerialTransport, Flipper, KEY, INPUT } from './rpc.js';
import { MockTransport } from './mock.js';
import { renderGuide } from './guide.js';

const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];
const el = (tag, props = {}, ...kids) => { const e = document.createElement(tag); Object.assign(e, props); for (const k of kids) e.append(k); return e; };

let fz = null;          // active Flipper client
let streaming = false;
let cwd = '/ext';
let busy = false;

// ---------- helpers
function toast(msg, err = false) {
  const t = $('#toast'); t.textContent = msg; t.className = 'show' + (err ? ' err' : '');
  clearTimeout(toast.tm); toast.tm = setTimeout(() => (t.className = ''), err ? 4000 : 2200);
}
const fail = (e) => { console.error(e); toast(e && e.message ? e.message : String(e), true); };
// Wrapped in LTR isolates so numbers + units read correctly inside Arabic sentences.
const fmtSize = (n) => '\u2066' + rawSize(n) + '\u2069';
function rawSize(n) {
  if (n < 1024) return n + ' B';
  const u = ['KB', 'MB', 'GB', 'TB']; let i = -1;
  do { n /= 1024; i++; } while (n >= 1024 && i < u.length - 1);
  return n.toFixed(n < 10 ? 1 : 0) + ' ' + u[i];
}
const join = (a, b) => (a.endsWith('/') ? a + b : a + '/' + b);
const parent = (p) => { const i = p.lastIndexOf('/'); return i <= 0 ? '/' : p.slice(0, i); };
const ext = (n) => (n.includes('.') ? n.split('.').pop().toLowerCase() : '');
const TEXT_EXT = ['ir', 'sub', 'nfc', 'rfid', 'ibtn', 'txt', 'fmf', 'u2f', 'conf', 'log', 'json', 'csv', 'md', 'js', 'ini', 'cfg', 'key', 'dict', 'keys'];

function sheet(title, body) {
  $('#sheetTitle').textContent = title;
  const b = $('#sheetBody'); b.replaceChildren(...(Array.isArray(body) ? body : [body]));
  $('#sheet').hidden = false; $('#sheetBg').hidden = false;
}
let onSheetClose = null;
function closeSheet() {
  $('#sheet').hidden = true; $('#sheetBg').hidden = true;
  const f = onSheetClose; onSheetClose = null; f && f();
}
$('#sheetClose').onclick = closeSheet;
$('#sheetBg').onclick = closeSheet;

// ---------- support notice
(function support() {
  const s = $('#support'), parts = [];
  if (!window.isSecureContext) parts.push('<span class="warn">يجب فتح الصفحة عبر https حتى يعمل البلوتوث.</span>');
  if (!BleTransport.supported()) {
    $('#btnBle').disabled = true;
    const ios = /iPhone|iPad|iPod/.test(navigator.userAgent);
    parts.push(ios ? 'متصفح Safari على iPhone لا يدعم البلوتوث من الويب. افتح الرابط في متصفح <b>Bluefy</b> (مجاني على App Store).'
                   : 'هذا المتصفح لا يدعم Web Bluetooth. استخدم <b>Chrome</b> على أندرويد أو الكمبيوتر.');
  }
  if (!SerialTransport.supported()) { $('#btnUsb').disabled = true; parts.push('الاتصال بالكابل يعمل من Chrome أو Edge على الكمبيوتر.'); }
  s.innerHTML = parts.join('<br>');
  s.hidden = !parts.length;
})();

// ---------- connect / disconnect
async function connect(Transport) {
  const t = new Transport();
  const btns = $$('#connect button'); btns.forEach((b) => (b.dataset.d = b.disabled, b.disabled = true));
  try {
    toast('جارٍ الاتصال…');
    await t.open();
    fz = new Flipper(t);
    fz.on('close', onDisconnected);
    fz.on('frame', drawFrame);
    await fz.ping();
    $('#devName').textContent = t.name || 'Flipper';
    $('#dot').classList.remove('off');
    $('#connect').classList.remove('active'); $('#main').classList.add('active');
    toast('تم الاتصال ✓');
    showTab('home');
    renderApps();
  } catch (e) {
    try { await t.close(); } catch (_) {}
    fz = null;
    if (e && e.name === 'NotFoundError') toast('لم يتم اختيار جهاز');
    else fail(e);
  } finally {
    btns.forEach((b) => (b.disabled = b.dataset.d === 'true'));
  }
}
function onDisconnected() {
  if (!fz) return;
  fz = null; streaming = false;
  $('#dot').classList.add('off');
  $('#main').classList.remove('active'); $('#connect').classList.add('active');
  closeSheet();
  $('#btnStream').textContent = 'تشغيل الشاشة'; $('#lcdOff').hidden = false;
  toast('انقطع الاتصال بالجهاز', true);
}
$('#btnBle').onclick = () => connect(BleTransport);
$('#btnUsb').onclick = () => connect(SerialTransport);
$('#btnDemo').onclick = () => connect(MockTransport);
$('#btnDisconnect').onclick = async () => {
  if (!fz) return;
  try { if (streaming) await fz.stopScreen(); } catch (_) {}
  const f = fz; await f.close(); onDisconnected();
};

// ---------- navigation
function showTab(name) {
  $$('nav.bottom button').forEach((x) => x.classList.toggle('active', x.dataset.tab === name));
  $$('#main .tab').forEach((t) => t.classList.toggle('active', t.id === 'tab-' + name));
  window.scrollTo(0, 0);
  if (name === 'files') openDir(cwd);
  if (name === 'home') loadDevice().catch(fail);
  if (name === 'wifi') loadWifi().catch(fail);
  if (name === 'screen' && fz && !streaming) toggleStream();
}
function showScreen(id) { $$('.screen').forEach((s) => s.classList.toggle('active', s.id === id)); window.scrollTo(0, 0); }
function openGuide(section) {
  renderGuide($('#guideBody'), (target) => {
    if (!fz) { closeGuide(); return toast('اتصل بالجهاز أو جرّب وضع العرض أولاً'); }
    closeGuide(); go(target);
  }, section);
  showScreen('guide');
}
function closeGuide() { showScreen(fz ? 'main' : 'connect'); }
function go(target, section) {
  if (target === 'guide') return openGuide(section);
  if (target === 'ir') { cwd = '/ext/infrared'; return showTab('files'); }
  showTab(target);
}
$$('nav.bottom button[data-tab]').forEach((b) => b.onclick = () => showTab(b.dataset.tab));
document.addEventListener('click', (e) => { const b = e.target.closest('[data-go]'); if (b) go(b.dataset.go, b.dataset.section); });
$('#btnGuide0').onclick = () => openGuide();
$('#btnGuideBack').onclick = closeGuide;

// ---------- screen mirror
const lcd = $('#lcd'), g = lcd.getContext('2d');
const img = g.createImageData(128, 64);
let lastFrame = null;
function drawFrame(data, orientation) {
  if (!data || data.length < 1024) return;
  lastFrame = data;
  $('#lcdOff').hidden = true;
  const flip = orientation === 1; // HORIZONTAL_FLIP
  for (let y = 0; y < 64; y++) for (let x = 0; x < 128; x++) {
    const sx = flip ? 127 - x : x, sy = flip ? 63 - y : y;
    const on = (data[(sy >> 3) * 128 + sx] >> (sy & 7)) & 1;
    const i = (y * 128 + x) * 4;
    if (on) { img.data[i] = 0x1b; img.data[i + 1] = 0x0f; img.data[i + 2] = 0x00; }
    else { img.data[i] = 0xff; img.data[i + 1] = 0x8c; img.data[i + 2] = 0x29; }
    img.data[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
}
async function toggleStream() {
  if (!fz) return;
  const label = () => ($('#btnStream').textContent = streaming ? 'إيقاف الشاشة' : 'تشغيل الشاشة');
  streaming = !streaming; label();
  try { if (streaming) await fz.startScreen(); else await fz.stopScreen(); }
  catch (e) { streaming = !streaming; label(); fail(e); }
}
$('#btnStream').onclick = toggleStream;
$('#btnShot').onclick = () => {
  if (!lastFrame) return toast('شغّل الشاشة أولاً');
  const c = el('canvas', { width: 512, height: 256 }); const cg = c.getContext('2d');
  cg.imageSmoothingEnabled = false; cg.drawImage(lcd, 0, 0, 512, 256);
  c.toBlob((b) => download(b, `flipper-${Date.now()}.png`));
};

// Hardware-like button semantics: PRESS, then SHORT on quick release, or LONG + REPEAT while held, then RELEASE.
$$('.pad .k').forEach((b) => {
  const key = KEY[b.dataset.key];
  let longT = null, repT = null, isLong = false, down = false;
  const send = (type) => fz && fz.input(key, type).catch(fail);
  b.addEventListener('pointerdown', (e) => {
    e.preventDefault(); if (!fz || down) return;
    down = true; isLong = false; b.classList.add('pressed'); b.setPointerCapture?.(e.pointerId);
    navigator.vibrate?.(10);
    send(INPUT.PRESS);
    longT = setTimeout(() => { isLong = true; send(INPUT.LONG); repT = setInterval(() => send(INPUT.REPEAT), 150); }, 500);
  });
  const up = () => {
    if (!down) return; down = false; b.classList.remove('pressed');
    clearTimeout(longT); clearInterval(repT);
    if (!isLong) send(INPUT.SHORT);
    send(INPUT.RELEASE);
  };
  b.addEventListener('pointerup', up); b.addEventListener('pointercancel', up); b.addEventListener('lostpointercapture', up);
  b.addEventListener('contextmenu', (e) => e.preventDefault());
});
// Keyboard support when using a computer
const KEYMAP = { ArrowUp: 'UP', ArrowDown: 'DOWN', ArrowLeft: 'LEFT', ArrowRight: 'RIGHT', Enter: 'OK', Backspace: 'BACK', Escape: 'BACK' };
document.addEventListener('keydown', (e) => {
  if (!fz || !$('#tab-screen').classList.contains('active') || !$('#sheet').hidden || e.repeat) return;
  const k = KEYMAP[e.key]; if (!k) return;
  e.preventDefault();
  fz.input(KEY[k], INPUT.PRESS).then(() => fz.input(KEY[k], INPUT.SHORT)).then(() => fz.input(KEY[k], INPUT.RELEASE)).catch(fail);
});

// ---------- files
async function openDir(path) {
  if (!fz) return;
  cwd = path;
  renderCrumbs();
  const list = $('#fileList');
  list.replaceChildren(el('li', { className: 'empty', textContent: 'جارٍ التحميل…' }));
  updateStorage(path).catch(() => {});
  try {
    const files = await fz.list(path);
    list.replaceChildren();
    if (!files.length) list.append(el('li', { className: 'empty', textContent: 'المجلد فارغ' }));
    for (const f of files) {
      const dir = f.type === 1;
      const li = el('li', {},
        el('span', { className: 'ic', textContent: dir ? '📁' : iconFor(f.name) }),
        el('span', { className: 'nm', textContent: f.name }),
        el('span', { className: 'sz', textContent: dir ? '' : fmtSize(f.size) }));
      li.onclick = () => (dir ? openDir(join(path, f.name)) : fileActions(join(path, f.name), f));
      list.append(li);
    }
  } catch (e) { list.replaceChildren(el('li', { className: 'empty', textContent: 'تعذّر فتح المجلد: ' + e.message })); }
}
function iconFor(n) {
  return { ir: '📺', sub: '📡', nfc: '💳', rfid: '🏷', ibtn: '🔑', txt: '📄', fap: '🧩', png: '🖼', bmx: '🖼', u2f: '🔐' }[ext(n)] || '📄';
}
function renderCrumbs() {
  const c = $('#crumbs'); c.replaceChildren();
  const segs = cwd.split('/').filter(Boolean); let acc = '';
  c.append(el('a', { href: '#', textContent: '/', onclick: (e) => { e.preventDefault(); openDir('/'); } }));
  segs.forEach((s, i) => {
    acc += '/' + s; const p = acc;
    c.append(el('a', { href: '#', textContent: s, onclick: (e) => { e.preventDefault(); openDir(p); } }));
    if (i < segs.length - 1) c.append('/');
  });
}
async function updateStorage(path) {
  const root = '/' + (path.split('/')[1] || 'ext');
  if (root !== '/ext' && root !== '/int') { $('#storageBar').replaceChildren(); return; }
  const { total, free } = await fz.storageInfo(root);
  const used = total - free, pct = total ? Math.round((used / total) * 100) : 0;
  const bar = el('div', { className: 'bar' }, el('i', { style: `width:${pct}%` }));
  $('#storageBar').replaceChildren(el('div', { textContent: `${root === '/ext' ? 'بطاقة SD' : 'الذاكرة الداخلية'}: مستخدم ${fmtSize(used)} من ${fmtSize(total)} (متبقٍ ${fmtSize(free)})` }), bar);
}
$('#btnUp').onclick = () => openDir(parent(cwd));
$('#btnRefresh').onclick = () => openDir(cwd);
$('#btnMkdir').onclick = () => {
  const inp = el('input', { type: 'text', placeholder: 'folder_name' });
  const go = el('button', { className: 'primary', textContent: 'إنشاء' });
  go.onclick = async () => {
    const n = inp.value.trim(); if (!n) return;
    try { await fz.mkdir(join(cwd, n)); closeSheet(); toast('تم إنشاء المجلد'); openDir(cwd); } catch (e) { fail(e); }
  };
  sheet('مجلد جديد في ' + cwd, [inp, el('div', { className: 'row', style: 'margin-top:10px' }, go)]);
  inp.focus();
};
$('#upload').onchange = async (e) => {
  const files = [...e.target.files]; e.target.value = '';
  for (const f of files) {
    try {
      toast(`جارٍ رفع ${f.name}…`);
      await fz.write(join(cwd, f.name), new Uint8Array(await f.arrayBuffer()));
      toast(`تم رفع ${f.name} ✓`);
    } catch (err) { fail(err); }
  }
  openDir(cwd);
};

function download(blob, name) {
  const a = el('a', { href: URL.createObjectURL(blob), download: name });
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

// Which on-device app runs a given file over RPC, and how.
const RUNNERS = {
  ir: { app: 'Infrared', kind: 'remote', label: 'ريموت IR' },
  sub: { app: 'Sub-GHz', kind: 'hold', label: 'إرسال Sub-GHz' },
  nfc: { app: 'NFC', kind: 'emulate', label: 'محاكاة NFC' },
  rfid: { app: '125 kHz RFID', kind: 'emulate', label: 'محاكاة RFID' },
  ibtn: { app: 'iButton', kind: 'emulate', label: 'محاكاة iButton' },
};

function fileActions(path, f) {
  const name = f.name, e = ext(name), runner = RUNNERS[e];
  const prog = el('div', { className: 'progress', hidden: true }, el('i'));
  const btns = [];
  if (runner) btns.push(el('button', { className: 'primary', textContent: '▶ ' + runner.label, onclick: () => runFile(path, runner) }));
  if (TEXT_EXT.includes(e) && f.size <= 64 * 1024) btns.push(el('button', { textContent: '👁 عرض المحتوى', onclick: () => viewFile(path, name) }));
  btns.push(el('button', { textContent: '⬇ تنزيل إلى الجوال', onclick: async () => {
    try {
      prog.hidden = false;
      const data = await fz.read(path, (n) => (prog.firstChild.style.width = (f.size ? Math.min(100, (n / f.size) * 100) : 100) + '%'));
      download(new Blob([data]), name); toast('تم التنزيل ✓');
    } catch (err) { fail(err); } finally { prog.hidden = true; }
  } }));
  if (e === 'txt' && path.includes('/badusb/')) btns.push(el('button', { textContent: '⌨ فتح في Bad USB', onclick: () => openIn('Bad USB', path) }));
  if (e === 'fap') btns.push(el('button', { textContent: '🧩 تشغيل التطبيق', onclick: () => openIn(path, '') }));
  btns.push(el('button', { textContent: '✎ إعادة تسمية', onclick: () => renameDialog(path, name) }));
  btns.push(el('button', { className: 'danger', textContent: '🗑 حذف', onclick: () => confirmDelete(path, name, false) }));
  sheet(name, [el('div', { className: 'hint', textContent: `${fmtSize(f.size)} · ${path}`, style: 'direction:ltr;text-align:right' }), prog, el('div', { className: 'stack' }, ...btns)]);
}
// Directories get actions too (long list item press is awkward on phones, so use the crumbs).
function renameDialog(path, name) {
  const inp = el('input', { type: 'text', value: name });
  const go = el('button', { className: 'primary', textContent: 'حفظ' });
  go.onclick = async () => {
    const n = inp.value.trim(); if (!n || n === name) return closeSheet();
    try { await fz.rename(path, join(parent(path), n)); closeSheet(); toast('تمت إعادة التسمية'); openDir(cwd); } catch (e) { fail(e); }
  };
  sheet('إعادة تسمية', [inp, el('div', { className: 'row', style: 'margin-top:10px' }, go)]);
}
function confirmDelete(path, name, recursive) {
  const go = el('button', { className: 'danger', textContent: 'نعم، احذف نهائياً' });
  go.onclick = async () => {
    try { await fz.remove(path, recursive); closeSheet(); toast('تم الحذف'); openDir(cwd); }
    catch (e) { if (e.status === 18) confirmDelete(path, name, true); else fail(e); }
  };
  sheet('حذف ' + name + '؟', [el('p', { className: 'hint', textContent: recursive ? 'المجلد ليس فارغاً. سيُحذف بكل محتوياته من الجهاز.' : 'سيُحذف الملف من الـ Flipper ولا يمكن استرجاعه.' }),
    el('div', { className: 'row' }, go, el('button', { className: 'ghost', textContent: 'إلغاء', onclick: closeSheet }))]);
}
async function viewFile(path, name) {
  try {
    const data = await fz.read(path);
    sheet(name, [el('pre', { textContent: new TextDecoder().decode(data) }),
      el('div', { className: 'row' }, el('button', { textContent: '⬅ رجوع', onclick: () => fz.stat(path).then((f) => fileActions(path, { ...f, name })).catch(fail) }))]);
  } catch (e) { fail(e); }
}
async function openIn(app, args) {
  try {
    if (await fz.appLocked()) throw new Error('تطبيق آخر مفتوح على الجهاز. أغلقه أولاً من «أدوات إضافية» في الرئيسية.');
    await fz.appStart(app, args); closeSheet(); toast('تم الفتح على الجهاز');
    return true;
  } catch (e) { fail(e); return false; }
}

// Run a saved file through the device app's RPC mode (the same flow the official mobile app uses).
async function runFile(path, runner) {
  const status = el('div', { className: 'status-line', textContent: 'جارٍ تجهيز التطبيق على الجهاز…' });
  const body = el('div');
  sheet(runner.label + ' · ' + path.split('/').pop(), [status, body]);
  let started = false;
  onSheetClose = async () => { if (started && fz) { try { await fz.appExit(); } catch (_) {} } };
  try {
    if (await fz.appLocked()) {
      status.textContent = 'تطبيق آخر مفتوح على الجهاز.';
      body.append(el('button', { className: 'secondary', textContent: 'أغلقه وحاول مجدداً', onclick: async () => { try { await fz.appExit(); runFile(path, runner); } catch (e) { fail(e); } } }));
      return;
    }
    await fz.appStart(runner.app, 'RPC'); started = true;
    await new Promise((r) => setTimeout(r, 300));
    await fz.appLoadFile(path);
  } catch (e) { status.textContent = 'تعذّر التشغيل: ' + e.message; return; }

  if (runner.kind === 'remote') {
    const text = new TextDecoder().decode(await fz.read(path));
    const names = [...text.matchAll(/^name:\s*(.+)$/gm)].map((m) => m[1].trim());
    status.textContent = names.length ? 'اضغط زراً لإرساله. اضغط مطوّلاً للتكرار.' : 'لا توجد أزرار في هذا الملف.';
    const grid = el('div', { className: 'remote' });
    names.forEach((n, i) => grid.append(holdButton(n, () => fz.appButtonPress(n, i), () => fz.appButtonRelease())));
    body.append(grid);
  } else if (runner.kind === 'hold') {
    status.textContent = 'اضغط مع الاستمرار للإرسال، ارفع إصبعك للإيقاف.';
    const b = holdButton('📡 اضغط للإرسال', () => fz.appButtonPress('', 0), () => fz.appButtonRelease());
    b.classList.add('primary', 'big', 'hold'); body.append(b);
  } else {
    status.textContent = '✓ المحاكاة تعمل الآن على الجهاز. قرّب الـ Flipper من القارئ.';
    body.append(el('button', { className: 'secondary big', textContent: '■ إيقاف المحاكاة', onclick: closeSheet }));
  }
}
function holdButton(label, onDown, onUp) {
  const b = el('button', { textContent: label });
  let down = false;
  b.addEventListener('pointerdown', (e) => {
    e.preventDefault(); if (down) return; down = true; b.classList.add('pressed'); b.setPointerCapture?.(e.pointerId);
    navigator.vibrate?.(15); onDown().catch(fail);
  });
  const up = () => { if (!down) return; down = false; b.classList.remove('pressed'); onUp().catch(fail); };
  b.addEventListener('pointerup', up); b.addEventListener('pointercancel', up); b.addEventListener('lostpointercapture', up);
  b.addEventListener('contextmenu', (e) => e.preventDefault());
  return b;
}

// ---------- apps tab
const APPS = [
  ['📡', 'Sub-GHz'], ['🏷', '125 kHz RFID'], ['💳', 'NFC'], ['📺', 'Infrared'],
  ['🔌', 'GPIO'], ['🔑', 'iButton'], ['⌨', 'Bad USB'], ['🔐', 'U2F'],
];
function renderApps() {
  $('#appGrid').replaceChildren(...APPS.map(([i, n]) => el('button', { onclick: async () => {
    if (await openIn(n, '')) showTab('screen');
  } }, el('span', { textContent: i }), n)));
}

// ---------- WiFi devboard (powered from GPIO pin 1, apps live in /ext/apps/GPIO)
async function loadWifi() {
  if (!fz) return;
  try { setOtgUi(await fz.otg()); }
  catch (e) { $('#btnOtg').disabled = true; $('#otgHint').textContent = 'إصدار جهازك لا يدعم هذا الزر. شغّلها من الجهاز: GPIO ← 5V on GPIO.'; }
  const list = $('#wifiApps');
  list.replaceChildren(el('li', { className: 'empty', textContent: 'جارٍ البحث…' }));
  let apps = [];
  try { apps = (await fz.list('/ext/apps/GPIO')).filter((f) => f.type === 0 && ext(f.name) === 'fap'); } catch (_) {}
  list.replaceChildren();
  if (!apps.length) list.append(el('li', { className: 'empty', textContent: 'لا توجد تطبيقات هنا. ثبّتها من تطبيق Flipper الرسمي: Apps ← GPIO.' }));
  const forBoard = (n) => /wifi|esp|marauder|wlan|uart/i.test(n);
  apps.sort((a, b) => forBoard(b.name) - forBoard(a.name) || a.name.localeCompare(b.name));
  for (const f of apps) {
    const path = '/ext/apps/GPIO/' + f.name;
    const li = el('li', {}, el('span', { className: 'ic', textContent: '🧩' }),
      el('span', { className: 'nm', textContent: f.name.replace(/\.fap$/, '').replace(/_/g, ' ') }));
    if (forBoard(f.name)) li.append(el('span', { className: 'tag', textContent: 'للّوحة' }));
    li.onclick = async () => { if (await openIn(path, '')) showTab('screen'); };
    list.append(li);
  }
}
function setOtgUi(on) {
  const b = $('#btnOtg'); b.disabled = false;
  b.setAttribute('aria-checked', String(on)); b.textContent = on ? 'تشغيل ✓' : 'إيقاف';
}
$('#btnOtg').onclick = async () => {
  const on = $('#btnOtg').getAttribute('aria-checked') !== 'true';
  try { await fz.setOtg(on); setOtgUi(on); toast(on ? 'تم تشغيل 5V للّوحة' : 'تم إطفاء 5V'); } catch (e) { fail(e); }
};

// ---------- device tab
async function loadDevice() {
  if (!fz || busy) return; busy = true;
  try {
    const [info, power] = await Promise.all([fz.deviceInfo(), fz.powerInfo().catch(() => ({}))]);
    const sd = await fz.storageInfo('/ext').catch(() => null);
    const fw = info['firmware.version'] || info.firmware_version || '—';
    const name = info['hardware.name'] || info.hardware_name;
    if (name) $('#devName').textContent = name;
    const charge = power['charge.level'] || power.charge_level;
    $('#battery').textContent = charge ? `🔋 ${charge}%` : '';
    const card = (label, val) => el('div', { className: 'card' }, el('small', { textContent: label }), el('b', { textContent: val }));
    $('#cards').replaceChildren(
      card('🔋 البطارية', charge ? charge + '%' : '—'),
      card('💾 المساحة', sd ? fmtSize(sd.free) : 'لا بطاقة'),
      card('⚙ الإصدار', fw.split(' ')[0]),
    );
    const t = $('#infoTable'); t.replaceChildren();
    for (const [k, v] of Object.entries({ ...info, ...power })) t.append(el('tr', {}, el('td', { textContent: k }), el('td', { textContent: v })));
  } finally { busy = false; }
}
$('#btnAlert').onclick = () => fz.alert().then(() => toast('الجهاز يصدر صوتاً الآن')).catch(fail);
$('#btnTime').onclick = () => fz.setDateTime(new Date()).then(() => toast('تمت مزامنة الوقت مع الجوال ✓')).catch(fail);
$('#btnUnlock').onclick = () => fz.unlock().then(() => toast('تم فتح قفل الشاشة')).catch(fail);
$('#btnExitApp').onclick = () => fz.appExit().then(() => toast('تم إغلاق التطبيق')).catch(fail);
$('#btnReboot').onclick = () => {
  const go = el('button', { className: 'danger', textContent: 'إعادة التشغيل', onclick: async () => { closeSheet(); try { await fz.reboot(0); toast('جارٍ إعادة التشغيل… أعد الاتصال بعد ثوانٍ'); } catch (e) { fail(e); } } });
  sheet('إعادة تشغيل الجهاز؟', [el('p', { className: 'hint', textContent: 'سينقطع الاتصال وتحتاج لإعادة الاتصال بعد إقلاع الجهاز.' }), el('div', { className: 'row' }, go, el('button', { className: 'ghost', textContent: 'إلغاء', onclick: closeSheet }))]);
};

// Expose for debugging in the console
window.flipper = () => fz;
