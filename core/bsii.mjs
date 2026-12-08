// Binary SII (BSII) to text SII decoder.
// Output is identical to SII_Decrypt (TheLazyTomcat/SII_Decrypt), with support for format v3 and value type 0x32.

const LB = '\r\n';
const DECODE_TABLE = '0123456789abcdefghijklmnopqrstuvwxyz_';

const f32 = new DataView(new ArrayBuffer(4));

class Reader {
  constructor(buf) {
    this.buf = buf;
    this.view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
    this.pos = 0;
  }
  get eof() { return this.pos >= this.buf.length; }
  u8() { return this.view.getUint8(this.pos++); }
  u16() { const v = this.view.getUint16(this.pos, true); this.pos += 2; return v; }
  i16() { const v = this.view.getInt16(this.pos, true); this.pos += 2; return v; }
  u32() { const v = this.view.getUint32(this.pos, true); this.pos += 4; return v; }
  i32() { const v = this.view.getInt32(this.pos, true); this.pos += 4; return v; }
  u64() { const v = this.view.getBigUint64(this.pos, true); this.pos += 8; return v; }
  i64() { const v = this.view.getBigInt64(this.pos, true); this.pos += 8; return v; }
  f32() { const v = this.view.getFloat32(this.pos, true); this.pos += 4; return v; }
  bytes(n) {
    if (this.pos + n > this.buf.length) throw new Error('Unexpected end of data');
    const v = this.buf.subarray(this.pos, this.pos + n); this.pos += n; return v;
  }
}

export function isBinarySII(buf) {
  return buf && buf.length >= 13 && buf.readUInt32LE(0) === 0x49495342;
}

// Strings with non ASCII characters have all non printable bytes escaped
function readString(r) {
  const bytes = r.bytes(r.u32());
  let nonASCII = false;
  for (const b of bytes) if (b > 127) { nonASCII = true; break; }

  let s = '';
  for (const b of bytes) {
    if (nonASCII && (b < 32 || b > 127)) s += '\\x' + b.toString(16).padStart(2, '0');
    else s += String.fromCharCode(b);
  }
  return s;
}

const LIMITED = /^[0-9a-zA-Z_]+$/;
export function formatString(s) {
  return s.length > 0 && LIMITED.test(s) ? s : '"' + s + '"';
}

function decodeEncoded(value) {
  value &= ~(1n << 63n);
  let s = '';
  while (value !== 0n) {
    const idx = Number(value % 38n);
    value /= 38n;
    if (idx < 1 || idx > DECODE_TABLE.length) throw new Error('Character index out of bounds');
    s += DECODE_TABLE[idx - 1];
  }
  return s;
}

function formatEncoded(v) { return v !== 0n ? decodeEncoded(v) : '""'; }

function readID(r, version) {
  const length = r.u8();

  if (length === 0xff) {
    let value = r.u64();

    if (version < 2 && (value >> 32n) === 0n)
      return '_nameless.' + ((value >> 16n) & 0xffffn).toString(16).toUpperCase().padStart(4, '0') + '.' + (value & 0xffffn).toString(16).toUpperCase().padStart(4, '0');

    if (value === 0n) return '_nameless.0';

    let res = '';
    while (value !== 0n) {
      const part = value & 0xffffn;
      res = '.' + ((value & ~0xffffn) !== 0n ? part.toString(16).padStart(4, '0') : part.toString(16)) + res;
      value >>= 16n;
    }
    return '_nameless' + res;
  }

  const parts = [];
  for (let i = 0; i < length; i++) parts.push(r.u64());
  if (length === 0) return 'null';

  try {
    return parts.map(decodeEncoded).join('.');
  } catch {
    return 'null';
  }
}

function singleToHex(v) {
  f32.setFloat32(0, v, true);
  return f32.getUint32(0, true).toString(16).padStart(8, '0');
}

export function formatSingle(v) {
  if (Number.isNaN(v)) return '&' + singleToHex(v);
  if (v - Math.trunc(v) !== 0 || v >= 1e7 || !Number.isFinite(v)) return '&' + singleToHex(v);
  return v === 0 ? '0' : v.toFixed(0);
}

const vec2 = r => { const a = r.f32(), b = r.f32(); return `(${formatSingle(a)}, ${formatSingle(b)})`; };
const vec3 = r => { const a = r.f32(), b = r.f32(), c = r.f32(); return `(${formatSingle(a)}, ${formatSingle(b)}, ${formatSingle(c)})`; };
const vec3i = r => { const a = r.i32(), b = r.i32(), c = r.i32(); return `(${a}, ${b}, ${c})`; };
const vec4 = r => { const a = r.f32(), b = r.f32(), c = r.f32(), d = r.f32(); return `(${formatSingle(a)}; ${formatSingle(b)}, ${formatSingle(c)}, ${formatSingle(d)})`; };

function vec8(r, version) {
  const v = new Array(8).fill(0);
  if (version === 1) {
    for (let i = 0; i < 3; i++) v[i] = r.f32();
    for (let i = 4; i < 8; i++) v[i] = r.f32();
  } else {
    for (let i = 0; i < 8; i++) v[i] = r.f32();
    // Position is stored relative to a sector, its offset is packed in 4th value
    const coef = Math.trunc(v[3]);
    v[0] = Math.fround(v[0] + ((((coef & 0xfff) - 2048) << 9) | 0));
    v[2] = Math.fround(v[2] + (((((coef >> 12) & 0xfff) - 2048) << 9) | 0));
  }
  return `(${formatSingle(v[0])}, ${formatSingle(v[1])}, ${formatSingle(v[2])}) (${formatSingle(v[4])}; ${formatSingle(v[5])}, ${formatSingle(v[6])}, ${formatSingle(v[7])})`;
}

const u16 = v => (v !== 0xffff ? String(v) : 'nil');
const u32 = v => (v !== 0xffffffff ? String(v) : 'nil');
const u64 = v => ((v & 0xffffffffn) !== 0xffffffffn && (v >> 32n) !== 0xffffffffn ? v.toString() : 'nil');
const bool = v => (v !== 0 ? 'true' : 'false');

function ordinal(field, v) {
  const s = field.ordinals?.get(v);
  if (s === undefined) throw new Error(`No match found for ordinal value ${v} in field ${field.name}`);
  return formatString(s);
}

function decodeValue(r, version, field, out) {
  const name = field.name;
  const value = s => { out.push(' ', name, ': ', s, LB); };
  const array = read => {
    const count = r.u32();
    out.push(' ', name, ': ', String(count), LB);
    for (let i = 0; i < count; i++) out.push(' ', name, '[', String(i), ']: ', read(), LB);
  };

  switch (field.type) {
    case 0x01: return value(formatString(readString(r)));
    case 0x02: return array(() => formatString(readString(r)));
    case 0x03: return value(formatEncoded(r.u64()));
    case 0x04: return array(() => formatEncoded(r.u64()));
    case 0x05: return value(formatSingle(r.f32()));
    case 0x06: return array(() => formatSingle(r.f32()));
    case 0x07: return value(vec2(r));
    case 0x08: return array(() => vec2(r));
    case 0x09: return value(vec3(r));
    case 0x0a: return array(() => vec3(r));
    case 0x11: return value(vec3i(r));
    case 0x12: return array(() => vec3i(r));
    case 0x17: return value(vec4(r));
    case 0x18: return array(() => vec4(r));
    case 0x19: return value(vec8(r, version));
    case 0x1a: return array(() => vec8(r, version));
    case 0x25: return value(String(r.i32()));
    case 0x26: return array(() => String(r.i32()));
    case 0x27: return value(u32(r.u32()));
    case 0x2f: return value(String(r.u32()));
    case 0x28: return array(() => u32(r.u32()));
    case 0x29: return value(String(r.i16()));
    case 0x2a: return array(() => String(r.i16()));
    case 0x2b: return value(u16(r.u16()));
    case 0x2c: return array(() => u16(r.u16()));
    case 0x31: return value(r.i64().toString());
    case 0x32: return array(() => r.i64().toString());
    case 0x33: return value(u64(r.u64()));
    case 0x34: return array(() => u64(r.u64()));
    case 0x35: return value(bool(r.u8()));
    case 0x36: return array(() => bool(r.u8()));
    case 0x37: return value(ordinal(field, r.u32()));
    case 0x38: return array(() => ordinal(field, r.u32()));
    case 0x39: case 0x3b: case 0x3d: return value(readID(r, version));
    case 0x3a: case 0x3c: case 0x3e: return array(() => readID(r, version));
    default:
      throw new Error(`Unsupported value type 0x${field.type.toString(16)} in field ${name}`);
  }
}

export function decodeBSII(buf) {
  if (!isBinarySII(buf)) throw new Error('Not a binary SII file');

  const r = new Reader(buf);
  r.u32();
  const version = r.u32();
  const structures = new Map();
  const out = ['SiiNunit', LB, '{', LB];

  while (!r.eof) {
    const blockType = r.u32();

    if (blockType === 0) {
      // Structure definition, invalid structure marks end of data
      if (r.u8() === 0) break;

      const id = r.u32();
      const structure = { name: readString(r), fields: [] };

      for (;;) {
        const type = r.u32();
        if (type === 0) break;
        const field = { type, name: readString(r) };
        if (type === 0x37) {
          const count = r.u32();
          field.ordinals = new Map();
          for (let i = 0; i < count; i++) {
            const ord = r.u32();
            field.ordinals.set(ord, readString(r));
          }
        }
        structure.fields.push(field);
      }
      structures.set(id, structure);
    } else {
      const structure = structures.get(blockType);
      if (!structure) throw new Error(`Unknown structure ID (${blockType})`);

      out.push(structure.name, ' : ', readID(r, version), ' {', LB);
      for (const field of structure.fields) decodeValue(r, version, field, out);
      out.push('}', LB, LB);
    }
  }

  out.push('}');
  return out.join('');
}
