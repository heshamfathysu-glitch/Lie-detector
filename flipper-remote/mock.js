// Demo transport: a simulated Flipper so the interface can be explored without hardware.
import { F, enc, decode, first, str, frame, readVarint, decodeMain, encodeFile, decodeFile } from './pb.js';

const te = new TextEncoder();
const IR = `Filetype: IR signals file
Version: 1
#
name: Power
type: parsed
protocol: NEC
address: 07 00 00 00
command: 02 00 00 00
#
name: Vol_up
type: parsed
protocol: NEC
address: 07 00 00 00
command: 07 00 00 00
#
name: Vol_dn
type: parsed
protocol: NEC
address: 07 00 00 00
command: 0B 00 00 00
#
name: Mute
type: parsed
protocol: NEC
address: 07 00 00 00
command: 0F 00 00 00
`;

export class MockTransport {
  constructor() {
    this.onData = () => {}; this.onClose = () => {}; this.name = 'Flipper Demo';
    this.buf = new Uint8Array(); this.menu = 0; this.streaming = false; this.app = null;
    this.items = ['Sub-GHz', '125 kHz RFID', 'NFC', 'Infrared', 'GPIO', 'iButton', 'Bad USB', 'U2F'];
    this.fs = {
      '/ext': null, '/int': null,
      '/ext/infrared': null, '/ext/subghz': null, '/ext/nfc': null, '/ext/lfrfid': null, '/ext/badusb': null,
      '/ext/infrared/TV_Living_Room.ir': te.encode(IR),
      '/ext/nfc/Demo_Card.nfc': te.encode('Filetype: Flipper NFC device\nVersion: 4\nDevice type: NTAG215\nUID: 04 11 22 33 44 55 66\n'),
      '/ext/badusb/hello.txt': te.encode('REM training script\nDELAY 500\nSTRING Hello from Flipper\nENTER\n'),
      '/ext/apps': null, '/ext/apps/GPIO': null,
      '/ext/apps/GPIO/esp_flasher.fap': new Uint8Array(2048), '/ext/apps/GPIO/wifi_scanner.fap': new Uint8Array(4096),
      '/ext/apps/GPIO/uart_terminal.fap': new Uint8Array(3072),
      '/ext/notes.txt': te.encode('ملف تجريبي داخل وضع العرض.\n'),
    };
  }
  async open() { setTimeout(() => this.tick(), 100); }
  async close() { this.streaming = false; clearInterval(this.iv); this.onClose(); }

  write(u8) {
    const merged = new Uint8Array(this.buf.length + u8.length); merged.set(this.buf); merged.set(u8, this.buf.length);
    let pos = 0;
    for (;;) {
      const r = readVarint(merged, pos); if (!r) break;
      const [len, start] = r; if (start + len > merged.length) break;
      this.handle(decodeMain(merged.subarray(start, start + len)));
      pos = start + len;
    }
    this.buf = merged.slice(pos);
    return Promise.resolve();
  }

  send(id, field, content = new Uint8Array(), { status = 0, hasNext = false } = {}) {
    const m = enc().uint(1, id).uint(2, status).bool(3, hasNext).msg(field, content).finish();
    const out = frame(m);
    // Deliver in order, like a real serial link.
    this.at = Math.max(this.at || 0, performance.now()) + 4 + Math.random() * 10;
    setTimeout(() => this.onData(out), this.at - performance.now());
  }
  ok(id) { this.send(id, F.empty); }
  err(id, status) { this.send(id, F.empty, new Uint8Array(), { status }); }

  handle(m) {
    const id = m.commandId, c = decode(m.content);
    switch (m.field) {
      case F.ping_req: return this.send(id, F.ping_res, enc().bytes(1, first(c, 1)).finish());
      case F.devinfo_req: {
        const kv = { hardware_name: 'Demo', hardware_model: 'Flipper Zero', firmware_version: '1.3.4 (demo)', firmware_branch: 'release', radio_stack_major: '1', hardware_region: '2', hardware_uid: '0011223344556677', protobuf_version_major: '0', protobuf_version_minor: '25' };
        const keys = Object.keys(kv);
        keys.forEach((k, i) => this.send(id, F.devinfo_res, enc().str(1, k).str(2, kv[k]).finish(), { hasNext: i < keys.length - 1 }));
        return;
      }
      case F.power_req: {
        const kv = { charge_level: '87', charge_state: 'discharging', battery_voltage: '4.05', battery_temp: '27', battery_health: '96' };
        const keys = Object.keys(kv);
        keys.forEach((k, i) => this.send(id, F.power_res, enc().str(1, k).str(2, kv[k]).finish(), { hasNext: i < keys.length - 1 }));
        return;
      }
      case F.get_dt_req: {
        const d = new Date();
        const dt = enc().uint(1, d.getHours()).uint(2, d.getMinutes()).uint(3, d.getSeconds()).uint(4, d.getDate()).uint(5, d.getMonth() + 1).uint(6, d.getFullYear()).finish();
        return this.send(id, F.get_dt_res, enc().msg(1, dt).finish());
      }
      case F.st_info_req: return this.send(id, F.st_info_res, enc().uint(1, str(c, 1) === '/int' ? 250000 : 31900000000).uint(2, str(c, 1) === '/int' ? 180000 : 29100000000).finish());
      case F.st_list_req: {
        const path = str(c, 1).replace(/\/$/, '') || '/';
        if (path === '/') {
          const fl = ['ext', 'int'].map((n) => enc().uint(1, 1).str(2, n).finish());
          const w = enc(); fl.forEach((f) => w.msg(1, f)); return this.send(id, F.st_list_res, w.finish());
        }
        if (!(path in this.fs) || this.fs[path]) return this.err(id, 7);
        const w = enc();
        for (const [p, v] of Object.entries(this.fs)) {
          if (p.startsWith(path + '/') && !p.slice(path.length + 1).includes('/')) w.msg(1, encodeFile({ type: v ? 0 : 1, name: p.slice(path.length + 1), size: v ? v.length : 0 }));
        }
        return this.send(id, F.st_list_res, w.finish());
      }
      case F.st_read_req: {
        const d = this.fs[str(c, 1)]; if (!d) return this.err(id, 7);
        for (let o = 0; o < d.length || o === 0; o += 512) {
          this.send(id, F.st_read_res, enc().msg(1, encodeFile({ data: d.subarray(o, o + 512) })).finish(), { hasNext: o + 512 < d.length });
          if (!d.length) break;
        }
        return;
      }
      case F.st_write: {
        const path = str(c, 1), f = decodeFile(first(c, 2, new Uint8Array()));
        const prev = this.wr && this.wr.id === id ? this.wr.data : new Uint8Array();
        const data = new Uint8Array(prev.length + f.data.length); data.set(prev); data.set(f.data, prev.length);
        this.wr = { id, data };
        if (!m.hasNext) { this.fs[path] = data; this.wr = null; this.ok(id); }
        return;
      }
      case F.st_mkdir: { const p = str(c, 1); if (p in this.fs) return this.err(id, 6); this.fs[p] = null; return this.ok(id); }
      case F.st_delete: {
        const p = str(c, 1);
        for (const k of Object.keys(this.fs)) if (k === p || k.startsWith(p + '/')) delete this.fs[k];
        return this.ok(id);
      }
      case F.st_rename: {
        const a = str(c, 1), b = str(c, 2);
        for (const k of Object.keys(this.fs)) if (k === a || k.startsWith(a + '/')) { this.fs[b + k.slice(a.length)] = this.fs[k]; delete this.fs[k]; }
        return this.ok(id);
      }
      case F.app_lock_req: return this.send(id, F.app_lock_res, enc().bool(1, !!this.app).finish());
      case F.app_start: this.app = str(c, 1); this.status = 'تم فتح ' + this.app; return this.ok(id);
      case F.app_load_file: this.status = 'تحميل: ' + str(c, 1).split('/').pop(); return this.ok(id);
      case F.app_btn_press: this.status = '▶ ' + (str(c, 1) || 'إرسال'); return this.ok(id);
      case F.app_btn_release: this.status = 'جاهز'; return this.ok(id);
      case F.app_exit: this.app = null; this.status = ''; return this.ok(id);
      case F.alert: this.status = '🔔 تنبيه!'; setTimeout(() => (this.status = ''), 1500); return this.ok(id);
      case F.set_dt: return this.ok(id);
      case F.desk_locked_req: return this.err(id, 1);
      case F.desk_unlock: return this.ok(id);
      case F.gui_stream_start: this.streaming = true; this.ok(id); this.iv = setInterval(() => this.tick(), 200); return;
      case F.gui_stream_stop: this.streaming = false; clearInterval(this.iv); return this.ok(id);
      case F.gui_input: {
        const key = first(c, 1, 0), type = first(c, 2, 0);
        if (type === 2 || type === 4) {
          if (key === 0) this.menu = (this.menu + this.items.length - 1) % this.items.length;
          if (key === 1) this.menu = (this.menu + 1) % this.items.length;
          if (key === 4) this.status = 'فتح ' + this.items[this.menu];
          if (key === 5) this.status = '';
        }
        this.ok(id); this.tick(); return;
      }
      case F.gpio_get_otg: return this.send(id, F.gpio_get_otg_res, enc().uint(1, this.otg ? 1 : 0).finish());
      case F.gpio_set_otg: this.otg = !!first(c, 1, 0); return this.ok(id);
      case F.reboot: return;
      default: return this.err(id, 3);
    }
  }

  // Render a fake 128x64 screen (menu list) into Flipper's page-based 1bpp layout.
  tick() {
    if (!this.streaming) return;
    const c = document.createElement('canvas'); c.width = 128; c.height = 64;
    const g = c.getContext('2d');
    g.fillStyle = '#fff'; g.fillRect(0, 0, 128, 64); g.fillStyle = '#000'; g.font = '10px monospace'; g.textBaseline = 'top';
    if (this.status) { g.fillText(this.status.replace(/[^\x20-\x7e]/g, '').slice(0, 20) || 'OK', 4, 28); }
    else {
      for (let i = -1; i <= 1; i++) {
        const idx = (this.menu + i + this.items.length) % this.items.length, y = 10 + (i + 1) * 16;
        if (i === 0) { g.fillRect(0, y - 2, 120, 14); g.fillStyle = '#fff'; }
        g.fillText(this.items[idx], 6, y); g.fillStyle = '#000';
      }
      g.fillRect(124, 4 + this.menu * 7, 3, 6);
    }
    const px = g.getImageData(0, 0, 128, 64).data, data = new Uint8Array(1024);
    for (let y = 0; y < 64; y++) for (let x = 0; x < 128; x++) if (px[(y * 128 + x) * 4] < 128) data[(y >> 3) * 128 + x] |= 1 << (y & 7);
    const fr = enc().bytes(1, data).finish();
    this.onData(frame(enc().msg(F.gui_frame, fr).finish()));
  }
}
