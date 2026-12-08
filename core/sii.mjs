// Text SII document model.
// Blocks keep their original lines; only edited blocks are re-serialized, so unknown data is always preserved.
import fs from 'node:fs';
import { detectFormat, decrypt } from './crypto.mjs';
import { isBinarySII, decodeBSII, formatSingle, formatString } from './bsii.mjs';

const LB = '\r\n';

export function readSiiFile(path) {
  const raw = fs.readFileSync(path);
  return decodeSiiBuffer(raw);
}

export function decodeSiiBuffer(raw) {
  let buf = raw;
  const format = detectFormat(buf);

  if (format === 'encrypted') buf = decrypt(buf);
  else if (format === '3nk') throw new Error('3nK encoded files are not supported');
  else if (format === 'unknown') throw new Error('Unknown file format');

  if (isBinarySII(buf)) return decodeBSII(buf);

  let text = buf.toString('utf8');
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  return text;
}

const HEADER = /^([\w.]+)\s*:\s*(\S+)\s*\{\s*$/;
const FIELD = /^\s*([\w.]+)(?:\[(\d*)\])?\s*:\s?(.*)$/;

export class Block {
  constructor(type, id, lines) {
    this.type = type;
    this.id = id;
    this.lines = lines;
    this.dirty = false;
    this._fields = null;
  }

  // Ordered list of fields: { key, value } or { key, items: [] }
  get fields() {
    if (!this._fields) this._fields = parseFields(this.lines);
    return this._fields;
  }

  _find(key) {
    return this.fields.find(f => f.key === key);
  }

  has(key) {
    return !!this._find(key);
  }

  get(key) {
    const f = this._find(key);
    if (!f) return undefined;
    return f.items ? String(f.items.length) : f.value;
  }

  getArray(key) {
    const f = this._find(key);
    if (!f) return [];
    if (f.items) return f.items.slice();
    // "key: 0" without items is an empty array
    return [];
  }

  set(key, value) {
    const f = this._find(key);
    const v = String(value);
    if (f) {
      if (f.items === undefined && f.value === v) return;
      delete f.items;
      f.value = v;
    } else {
      this.fields.push({ key, value: v });
    }
    this.dirty = true;
  }

  setArray(key, items) {
    const f = this._find(key);
    const list = items.map(String);
    if (f) {
      delete f.value;
      f.items = list;
    } else {
      this.fields.push({ key, items: list });
    }
    this.dirty = true;
  }

  getNumber(key, def = 0) {
    const v = this.get(key);
    return v === undefined ? def : parseNumber(v, def);
  }

  getString(key) {
    const v = this.get(key);
    return v === undefined ? undefined : unquote(v);
  }

  setFloat(key, num) { this.set(key, formatSingle(Math.fround(num))); }

  setStringValue(key, s) { this.set(key, formatString(s)); }

  toText() {
    const body = this.dirty ? serializeFields(this.fields) : this.lines;
    return `${this.type} : ${this.id} {${LB}${body.length ? body.join(LB) + LB : ''}}`;
  }

  // After writing to disk, the serialized form becomes the new original
  commit() {
    if (!this.dirty) return;
    this.lines = serializeFields(this.fields);
    this.dirty = false;
  }

  clone(newId) {
    const b = new Block(this.type, newId, this.dirty ? serializeFields(this.fields) : this.lines.slice());
    return b;
  }
}

function parseFields(lines) {
  const fields = [];
  const index = new Map();

  for (const line of lines) {
    if (!line.trim()) continue;
    const m = FIELD.exec(line);
    if (!m) {
      // Keep unparsable lines untouched as pseudo fields
      fields.push({ key: '\u0000' + fields.length, raw: line });
      continue;
    }

    const [, key, idx, value] = m;

    if (idx === undefined) {
      const f = { key, value };
      fields.push(f);
      index.set(key, f);
    } else {
      let f = index.get(key);
      if (!f) {
        f = { key, items: [] };
        fields.push(f);
        index.set(key, f);
      }
      if (!f.items) {
        // count line "key: N" followed by items
        delete f.value;
        f.items = [];
      }
      if (idx === '') f.items.push(value);
      else f.items[Number(idx)] = value;
    }
  }

  // Count lines of arrays declared as "key: N" with N > 0 always have items; "key: 0" stays scalar until set as array
  for (const f of fields) if (f.items) for (let i = 0; i < f.items.length; i++) if (f.items[i] === undefined) f.items[i] = '';
  return fields;
}

function serializeFields(fields) {
  const out = [];
  for (const f of fields) {
    if (f.raw !== undefined) out.push(f.raw);
    else if (f.items) {
      out.push(` ${f.key}: ${f.items.length}`);
      f.items.forEach((v, i) => out.push(` ${f.key}[${i}]: ${v}`));
    } else out.push(` ${f.key}: ${f.value}`);
  }
  return out;
}

export function unquote(v) {
  if (v === undefined || v === null) return v;
  v = v.trim();
  if (v.length >= 2 && v.startsWith('"') && v.endsWith('"')) return v.slice(1, -1);
  return v;
}

const fview = new DataView(new ArrayBuffer(4));
export function parseNumber(v, def = 0) {
  if (v === undefined || v === null) return def;
  v = String(v).trim();
  if (v === 'nil' || v === '') return def;
  if (v.startsWith('&')) {
    fview.setUint32(0, parseInt(v.slice(1), 16), true);
    return fview.getFloat32(0, true);
  }
  const n = Number(v);
  return Number.isNaN(n) ? def : n;
}

export class SiiDocument {
  constructor(text) {
    this.blocks = [];
    this.byId = new Map();
    this._parse(text);
  }

  _parse(text) {
    const lines = text.split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (line.startsWith(' ') || line.startsWith('\t')) continue;
      const m = HEADER.exec(line);
      if (!m) continue;

      const body = [];
      i++;
      while (i < lines.length && !lines[i].startsWith('}')) {
        body.push(lines[i]);
        i++;
      }
      const block = new Block(m[1], m[2], body);
      if (this.byId.has(block.id)) throw new Error('Duplicate block id ' + block.id);
      this.blocks.push(block);
      this.byId.set(block.id, block);
    }
  }

  addBlock(block, afterId) {
    if (this.byId.has(block.id)) throw new Error('Duplicate block id ' + block.id);
    if (afterId && this.byId.has(afterId)) {
      const idx = this.blocks.indexOf(this.byId.get(afterId));
      this.blocks.splice(idx + 1, 0, block);
    } else {
      this.blocks.push(block);
    }
    this.byId.set(block.id, block);
    block.dirty = true;
    return block;
  }

  removeBlock(id) {
    const b = this.byId.get(id);
    if (!b) return;
    this.blocks.splice(this.blocks.indexOf(b), 1);
    this.byId.delete(id);
  }

  get(id) {
    return id && id !== 'null' ? this.byId.get(id) : undefined;
  }

  first(type) {
    return this.blocks.find(b => b.type === type);
  }

  ofType(type) {
    return this.blocks.filter(b => b.type === type);
  }

  get dirtyCount() {
    return this.blocks.reduce((n, b) => n + (b.dirty ? 1 : 0), 0);
  }

  // New unique nameless id
  newNamelessId() {
    if (this._nextNameless === undefined) {
      let max = 0n;
      for (const id of this.byId.keys()) {
        if (!id.startsWith('_nameless.')) continue;
        const v = BigInt('0x' + id.slice(10).split('.').map((p, i, a) => (i === 0 ? p : p.padStart(4, '0'))).join(''));
        if (v > max) max = v;
      }
      this._nextNameless = max + 0x10n;
    }
    const v = this._nextNameless;
    this._nextNameless += 0x10n;

    const groups = [];
    let t = v;
    while (t > 0n) { groups.unshift(t & 0xffffn); t >>= 16n; }
    return '_nameless.' + groups.map((g, i) => (i === 0 ? g.toString(16) : g.toString(16).padStart(4, '0'))).join('.');
  }

  toText() {
    const out = ['SiiNunit', '{'];
    const parts = [out.join(LB)];
    for (const b of this.blocks) parts.push(b.toText() + LB);
    return parts.join(LB) + LB + '}';
  }
}
