// Minimal protobuf encoder/decoder for the Flipper Zero RPC protocol.
// Field numbers follow github.com/flipperdevices/flipperzero-protobuf (dev branch).

export class Writer {
  constructor() { this.buf = []; }
  varint(v) {
    let n = BigInt(v);
    if (n < 0n) n += 1n << 64n;
    do {
      let b = Number(n & 0x7fn);
      n >>= 7n;
      if (n) b |= 0x80;
      this.buf.push(b);
    } while (n);
    return this;
  }
  tag(field, wire) { return this.varint((field << 3) | wire); }
  uint(field, v) { if (v) this.tag(field, 0).varint(v); return this; }
  bool(field, v) { if (v) this.tag(field, 0).varint(1); return this; }
  bytes(field, u8) {
    if (u8 == null) return this;
    this.tag(field, 2).varint(u8.length);
    for (const b of u8) this.buf.push(b);
    return this;
  }
  // Always emit, even when empty (needed for empty sub-messages in a oneof).
  msg(field, u8) { this.tag(field, 2).varint(u8.length); for (const b of u8) this.buf.push(b); return this; }
  str(field, s) { if (s) this.bytes(field, new TextEncoder().encode(s)); return this; }
  finish() { return Uint8Array.from(this.buf); }
}

export const enc = () => new Writer();

// Reads a varint from u8 at pos. Returns [value(Number), newPos] or null if incomplete.
export function readVarint(u8, pos) {
  let result = 0n, shift = 0n;
  while (pos < u8.length) {
    const b = u8[pos++];
    result |= BigInt(b & 0x7f) << shift;
    if (!(b & 0x80)) return [Number(result), pos];
    shift += 7n;
    if (shift > 70n) throw new Error('varint too long');
  }
  return null;
}

// Decode a message into { fieldNumber: [values...] }. Varints -> Number, length-delimited -> Uint8Array.
export function decode(u8) {
  const out = {};
  let pos = 0;
  while (pos < u8.length) {
    const t = readVarint(u8, pos);
    if (!t) throw new Error('truncated tag');
    const [key, p1] = t; pos = p1;
    const field = key >>> 3, wire = key & 7;
    let val;
    if (wire === 0) { const r = readVarint(u8, pos); [val, pos] = r; }
    else if (wire === 2) {
      const r = readVarint(u8, pos); const len = r[0]; pos = r[1];
      val = u8.subarray(pos, pos + len); pos += len;
    } else if (wire === 5) { val = new DataView(u8.buffer, u8.byteOffset + pos, 4).getUint32(0, true); pos += 4; }
    else if (wire === 1) { val = Number(new DataView(u8.buffer, u8.byteOffset + pos, 8).getBigUint64(0, true)); pos += 8; }
    else throw new Error('unsupported wire type ' + wire);
    (out[field] ||= []).push(val);
  }
  return out;
}

export const first = (m, f, d) => (m[f] && m[f].length ? m[f][0] : d);
export const str = (m, f) => { const v = first(m, f); return v ? new TextDecoder().decode(v) : ''; };

// Main message field numbers (flipper.proto)
export const F = {
  empty: 4, stop_session: 19,
  ping_req: 5, ping_res: 6,
  reboot: 31,
  devinfo_req: 32, devinfo_res: 33,
  get_dt_req: 35, get_dt_res: 36, set_dt: 37,
  alert: 38,
  pbver_req: 39, pbver_res: 40,
  power_req: 44, power_res: 45,
  st_info_req: 28, st_info_res: 29,
  st_stat_req: 24, st_stat_res: 25,
  st_list_req: 7, st_list_res: 8,
  st_read_req: 9, st_read_res: 10,
  st_write: 11, st_delete: 12, st_mkdir: 13,
  st_md5_req: 14, st_md5_res: 15,
  st_rename: 30,
  app_start: 16, app_lock_req: 17, app_lock_res: 18,
  app_exit: 47, app_load_file: 48, app_btn_press: 49, app_btn_release: 50,
  app_get_error_req: 63, app_get_error_res: 64,
  app_state: 58,
  gui_stream_start: 20, gui_stream_stop: 21, gui_frame: 22, gui_input: 23,
  gpio_get_otg: 72, gpio_get_otg_res: 73, gpio_set_otg: 74,
  desk_locked_req: 66, desk_unlock: 67, desk_sub: 68, desk_unsub: 69, desk_status: 70,
};

export const STATUS = {
  0: 'OK', 1: 'خطأ غير معروف', 2: 'تعذّر فك الأمر', 3: 'غير مدعوم في هذا الإصدار', 4: 'الجهاز مشغول (تطبيق آخر يعمل)',
  5: 'الذاكرة غير جاهزة', 6: 'الملف موجود مسبقاً', 7: 'الملف غير موجود', 8: 'معامل غير صالح', 9: 'الوصول مرفوض',
  10: 'اسم غير صالح', 11: 'خطأ داخلي في الذاكرة', 12: 'غير مدعوم', 13: 'الملف مفتوح مسبقاً',
  14: 'انقطع الأمر المتعدد', 15: 'معاملات ناقصة', 16: 'تعذّر تشغيل التطبيق', 17: 'تطبيق آخر يعمل على الجهاز',
  18: 'المجلد ليس فارغاً', 19: 'الشاشة الافتراضية تعمل مسبقاً', 20: 'الشاشة الافتراضية لا تعمل',
  21: 'التطبيق لا يعمل أو لا يدعم التحكم عن بعد', 22: 'فشل تنفيذ الأمر داخل التطبيق',
};

// Encode a Main envelope. content is the encoded sub-message bytes.
export function encodeMain(commandId, field, content, hasNext = false) {
  return enc().uint(1, commandId).bool(3, hasNext).msg(field, content || new Uint8Array()).finish();
}

export function decodeMain(u8) {
  const m = decode(u8);
  const res = { commandId: first(m, 1, 0), status: first(m, 2, 0), hasNext: !!first(m, 3, 0), field: 0, content: new Uint8Array() };
  for (const k of Object.keys(m)) {
    const f = +k;
    if (f > 3) { res.field = f; res.content = m[k][0] instanceof Uint8Array ? m[k][0] : new Uint8Array(); }
  }
  return res;
}

// Prefix a message with its varint length (stream framing).
export function frame(u8) {
  const w = enc().varint(u8.length);
  const out = new Uint8Array(w.buf.length + u8.length);
  out.set(w.buf, 0); out.set(u8, w.buf.length);
  return out;
}

// Storage File message
export function decodeFile(u8) {
  const m = decode(u8);
  return { type: first(m, 1, 0), name: str(m, 2), size: first(m, 3, 0), data: first(m, 4, new Uint8Array()) };
}
export function encodeFile({ type = 0, name = '', size = 0, data } = {}) {
  return enc().uint(1, type).str(2, name).uint(3, size).bytes(4, data && data.length ? data : null).finish();
}
