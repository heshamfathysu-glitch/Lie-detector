// Transports (Bluetooth LE, USB serial) and the RPC client for Flipper Zero.
import { F, enc, encodeMain, decodeMain, frame, readVarint, decode, first, str, decodeFile, encodeFile, STATUS } from './pb.js';

// GATT UUIDs from flipperzero-firmware targets/f7/ble_glue/services/serial_service_uuid.inc
export const BLE = {
  service: '8fe5b3d5-2e7f-4a98-2a48-7acc60fe0000',
  toFlipper: '19ed82ae-ed21-4c9d-4145-228e62fe0000',   // "RX" on the device: we write here
  fromFlipper: '19ed82ae-ed21-4c9d-4145-228e61fe0000', // "TX" on the device: indications to us
  flow: '19ed82ae-ed21-4c9d-4145-228e63fe0000',        // free RX buffer size, uint32 big-endian
  rpcStatus: '19ed82ae-ed21-4c9d-4145-228e64fe0000',
};

export class BleTransport {
  static supported() { return !!(navigator.bluetooth && navigator.bluetooth.requestDevice); }
  constructor() { this.onData = () => {}; this.onClose = () => {}; this.chunk = 240; this.free = 1024; this.waiters = []; this.queue = Promise.resolve(); }
  async open() {
    this.device = await navigator.bluetooth.requestDevice({
      filters: [{ namePrefix: 'Flipper' }],
      optionalServices: [BLE.service],
    });
    this.name = this.device.name;
    this.device.addEventListener('gattserverdisconnected', () => this.onClose());
    const server = await this.device.gatt.connect();
    const svc = await server.getPrimaryService(BLE.service);
    this.rx = await svc.getCharacteristic(BLE.toFlipper);
    this.tx = await svc.getCharacteristic(BLE.fromFlipper);
    try {
      this.flowCh = await svc.getCharacteristic(BLE.flow);
      const v = await this.flowCh.readValue();
      this.free = v.getUint32(0, false);
      this.flowCh.addEventListener('characteristicvaluechanged', (e) => {
        this.free = e.target.value.getUint32(0, false);
        const w = this.waiters; this.waiters = []; w.forEach((r) => r());
      });
      await this.flowCh.startNotifications();
    } catch (e) { this.flowCh = null; this.free = Infinity; }
    this.tx.addEventListener('characteristicvaluechanged', (e) => {
      const v = e.target.value;
      this.onData(new Uint8Array(v.buffer, v.byteOffset, v.byteLength).slice());
    });
    await this.tx.startNotifications();
  }
  async waitFree(n) {
    const deadline = Date.now() + 5000;
    while (this.flowCh && this.free < n) {
      if (Date.now() > deadline) break; // device stopped reporting; try anyway
      await new Promise((r) => { this.waiters.push(r); setTimeout(r, 500); });
    }
  }
  write(u8) {
    // Serialize writes so packets never interleave.
    this.queue = this.queue.then(async () => {
      for (let off = 0; off < u8.length;) {
        const n = Math.min(this.chunk, u8.length - off);
        await this.waitFree(n);
        const part = u8.subarray(off, off + n);
        try {
          if (this.rx.writeValueWithoutResponse) await this.rx.writeValueWithoutResponse(part);
          else await this.rx.writeValue(part);
        } catch (e) {
          if (this.chunk > 20) { this.chunk = 20; continue; } // small MTU: retry with BLE minimum
          throw e;
        }
        if (this.flowCh) this.free -= n;
        off += n;
      }
    });
    return this.queue;
  }
  async close() { try { this.device.gatt.disconnect(); } catch (e) {} }
}

export class SerialTransport {
  static supported() { return !!navigator.serial; }
  constructor() { this.onData = () => {}; this.onClose = () => {}; }
  async open() {
    // USB VID 0x0483 PID 0x5740 = Flipper Zero CDC
    this.port = await navigator.serial.requestPort({ filters: [{ usbVendorId: 0x0483, usbProductId: 0x5740 }] });
    await this.port.open({ baudRate: 230400 });
    this.name = 'Flipper (USB)';
    this.writer = this.port.writable.getWriter();
    this.reader = this.port.readable.getReader();
    // Switch the CLI into RPC mode, then drop everything up to the command echo.
    const marker = 'start_rpc_session\r\n';
    await this.writer.write(new TextEncoder().encode('\r\nstart_rpc_session\r'));
    let text = '', bytes = new Uint8Array();
    const deadline = Date.now() + 4000;
    while (Date.now() < deadline) {
      const { value, done } = await this.reader.read();
      if (done) throw new Error('انقطع منفذ USB');
      const merged = new Uint8Array(bytes.length + value.length); merged.set(bytes); merged.set(value, bytes.length); bytes = merged;
      text = new TextDecoder('latin1').decode(bytes);
      const i = text.indexOf(marker);
      if (i >= 0) { bytes = bytes.subarray(i + marker.length); break; }
    }
    this.pending = bytes;
    this.loop();
  }
  async loop() {
    if (this.pending && this.pending.length) this.onData(this.pending);
    try {
      for (;;) {
        const { value, done } = await this.reader.read();
        if (done) break;
        this.onData(value);
      }
    } catch (e) {}
    this.onClose();
  }
  write(u8) { return this.writer.write(u8); }
  async close() { try { this.reader.cancel(); this.writer.releaseLock(); await this.port.close(); } catch (e) {} }
}

export class RpcError extends Error {
  constructor(status) { super(STATUS[status] || ('رمز خطأ ' + status)); this.status = status; }
}

export class Flipper {
  constructor(transport) {
    this.t = transport;
    this.id = 0;
    this.pending = new Map();
    this.buf = new Uint8Array();
    this.listeners = {};
    this.t.onData = (d) => this.feed(d);
    this.t.onClose = () => { this.emit('close'); for (const p of this.pending.values()) p.reject(new Error('انقطع الاتصال')); this.pending.clear(); };
  }
  on(ev, fn) { (this.listeners[ev] ||= []).push(fn); }
  emit(ev, ...a) { (this.listeners[ev] || []).forEach((f) => f(...a)); }

  feed(d) {
    const merged = new Uint8Array(this.buf.length + d.length); merged.set(this.buf); merged.set(d, this.buf.length);
    let pos = 0;
    for (;;) {
      const r = readVarint(merged, pos);
      if (!r) break;
      const [len, start] = r;
      if (start + len > merged.length) break;
      const msg = merged.subarray(start, start + len);
      pos = start + len;
      try { this.dispatch(decodeMain(msg)); } catch (e) { console.warn('bad message', e); }
    }
    this.buf = merged.slice(pos);
  }

  dispatch(m) {
    const p = this.pending.get(m.commandId);
    if (m.commandId && p) {
      if (m.status !== 0) { this.pending.delete(m.commandId); p.reject(new RpcError(m.status)); return; }
      p.parts.push(m);
      if (p.onPart) p.onPart(m);
      if (!m.hasNext) { this.pending.delete(m.commandId); p.resolve(p.parts); }
      return;
    }
    // Unsolicited messages from the device
    if (m.field === F.gui_frame) {
      const f = decode(m.content);
      this.emit('frame', first(f, 1, new Uint8Array()), first(f, 2, 0));
    } else if (m.field === F.app_state) {
      this.emit('appstate', first(decode(m.content), 1, 0));
    } else if (m.field === F.desk_status) {
      this.emit('locked', !!first(decode(m.content), 1, 0));
    }
  }

  // Send one request. parts: array of [field, contentBytes] for multi-part requests (same command id).
  request(field, content, { parts, onPart, noReply, timeout = 15000 } = {}) {
    const id = ++this.id;
    const all = parts || [[field, content]];
    const out = all.map(([f, c], i) => frame(encodeMain(id, f, c, i < all.length - 1)));
    const total = out.reduce((a, b) => a + b.length, 0);
    const bytes = new Uint8Array(total); let o = 0; for (const b of out) { bytes.set(b, o); o += b.length; }
    if (noReply) return this.t.write(bytes);
    return new Promise((resolve, reject) => {
      let timer;
      const arm = () => { clearTimeout(timer); timer = setTimeout(() => { if (this.pending.delete(id)) reject(new Error('انتهت مهلة الرد من الجهاز')); }, timeout); };
      arm();
      this.pending.set(id, {
        parts: [], onPart: (m) => { arm(); onPart && onPart(m); },
        resolve: (v) => { clearTimeout(timer); resolve(v); },
        reject: (e) => { clearTimeout(timer); reject(e); },
      });
      this.t.write(bytes).catch((e) => { this.pending.delete(id); clearTimeout(timer); reject(e); });
    });
  }

  // ---- System
  ping() { return this.request(F.ping_req, enc().bytes(1, Uint8Array.of(1, 2, 3)).finish(), { timeout: 5000 }); }
  async deviceInfo() {
    const parts = await this.request(F.devinfo_req, new Uint8Array());
    const out = {};
    for (const p of parts) { const m = decode(p.content); out[str(m, 1)] = str(m, 2); }
    return out;
  }
  async powerInfo() {
    const parts = await this.request(F.power_req, new Uint8Array());
    const out = {};
    for (const p of parts) { const m = decode(p.content); out[str(m, 1)] = str(m, 2); }
    return out;
  }
  async protobufVersion() {
    const [p] = await this.request(F.pbver_req, new Uint8Array());
    const m = decode(p.content); return `${first(m, 1, 0)}.${first(m, 2, 0)}`;
  }
  async getDateTime() {
    const [p] = await this.request(F.get_dt_req, new Uint8Array());
    const d = decode(first(decode(p.content), 1, new Uint8Array()));
    const g = (f) => first(d, f, 0);
    return new Date(g(6), g(5) - 1, g(4), g(1), g(2), g(3));
  }
  setDateTime(dt = new Date()) {
    const d = enc().uint(1, dt.getHours()).uint(2, dt.getMinutes()).uint(3, dt.getSeconds())
      .uint(4, dt.getDate()).uint(5, dt.getMonth() + 1).uint(6, dt.getFullYear()).uint(7, ((dt.getDay() + 6) % 7) + 1).finish();
    return this.request(F.set_dt, enc().msg(1, d).finish());
  }
  alert() { return this.request(F.alert, new Uint8Array()); }
  reboot(mode = 0) { return this.request(F.reboot, enc().uint(1, mode).finish(), { noReply: true }); }

  // ---- Storage
  async storageInfo(path) {
    const [p] = await this.request(F.st_info_req, enc().str(1, path).finish());
    const m = decode(p.content); return { total: first(m, 1, 0), free: first(m, 2, 0) };
  }
  async list(path) {
    const parts = await this.request(F.st_list_req, enc().str(1, path).finish());
    const files = [];
    for (const p of parts) for (const f of decode(p.content)[1] || []) files.push(decodeFile(f));
    files.sort((a, b) => (b.type - a.type) || a.name.localeCompare(b.name));
    return files;
  }
  async stat(path) {
    const [p] = await this.request(F.st_stat_req, enc().str(1, path).finish());
    return decodeFile(first(decode(p.content), 1, new Uint8Array()));
  }
  async read(path, onProgress) {
    const chunks = []; let got = 0;
    await this.request(F.st_read_req, enc().str(1, path).finish(), {
      timeout: 20000,
      onPart: (m) => {
        const f = decodeFile(first(decode(m.content), 1, new Uint8Array()));
        chunks.push(f.data); got += f.data.length; onProgress && onProgress(got);
      },
    });
    const out = new Uint8Array(got); let o = 0; for (const c of chunks) { out.set(c, o); o += c.length; }
    return out;
  }
  write(path, data, onProgress) {
    const CH = 512, parts = [];
    for (let off = 0; off < data.length || parts.length === 0; off += CH) {
      const file = encodeFile({ data: data.subarray(off, off + CH) });
      parts.push([F.st_write, enc().str(1, path).msg(2, file).finish()]);
      if (data.length === 0) break;
    }
    onProgress && onProgress(0);
    return this.request(F.st_write, null, { parts, timeout: 30000 + parts.length * 200 });
  }
  remove(path, recursive = false) { return this.request(F.st_delete, enc().str(1, path).bool(2, recursive).finish()); }
  mkdir(path) { return this.request(F.st_mkdir, enc().str(1, path).finish()); }
  rename(a, b) { return this.request(F.st_rename, enc().str(1, a).str(2, b).finish()); }
  async md5(path) { const [p] = await this.request(F.st_md5_req, enc().str(1, path).finish()); return str(decode(p.content), 1); }

  // ---- Apps
  appStart(name, args = '') { return this.request(F.app_start, enc().str(1, name).str(2, args).finish()); }
  async appLocked() { const [p] = await this.request(F.app_lock_req, new Uint8Array()); return !!first(decode(p.content), 1, 0); }
  appExit() { return this.request(F.app_exit, new Uint8Array()); }
  appLoadFile(path) { return this.request(F.app_load_file, enc().str(1, path).finish()); }
  appButtonPress(args = '', index = 0) { return this.request(F.app_btn_press, enc().str(1, args).uint(2, index).finish()); }
  appButtonRelease() { return this.request(F.app_btn_release, new Uint8Array()); }
  async appError() { const [p] = await this.request(F.app_get_error_req, new Uint8Array()); const m = decode(p.content); return { code: first(m, 1, 0), text: str(m, 2) }; }

  // ---- GUI
  startScreen() { return this.request(F.gui_stream_start, new Uint8Array()); }
  stopScreen() { return this.request(F.gui_stream_stop, new Uint8Array()); }
  input(key, type) { return this.request(F.gui_input, enc().uint(1, key).uint(2, type).finish()); }

  // ---- GPIO: 5V on pin 1 (powers add-on boards such as the WiFi devboard)
  async otg() { const [p] = await this.request(F.gpio_get_otg, new Uint8Array()); return !!first(decode(p.content), 1, 0); }
  setOtg(on) { return this.request(F.gpio_set_otg, enc().uint(1, on ? 1 : 0).finish()); }

  // ---- Desktop
  // The device answers OK when locked and ERROR when unlocked.
  async desktopLocked() { try { await this.request(F.desk_locked_req, new Uint8Array(), { timeout: 5000 }); return true; } catch (e) { if (e instanceof RpcError) return false; throw e; } }
  unlock() { return this.request(F.desk_unlock, new Uint8Array()); }

  close() { return this.t.close(); }
}

export const KEY = { UP: 0, DOWN: 1, RIGHT: 2, LEFT: 3, OK: 4, BACK: 5 };
export const INPUT = { PRESS: 0, RELEASE: 1, SHORT: 2, LONG: 3, REPEAT: 4 };
