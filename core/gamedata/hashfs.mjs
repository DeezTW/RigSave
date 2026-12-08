// Read-only access to SCS HashFS v2 archives (.scs), format per sk-zk/TruckLib.HashFs.
// Only plain files and directory listings are supported (no packed textures).
import fs from 'node:fs';
import zlib from 'node:zlib';
import { hashPath } from './cityhash.mjs';

const MAGIC = 0x23534353; // "SCS#"
const PLAIN = 128;
const DIRECTORY = 129;

export class HashFsArchive {
  constructor(file) {
    this.file = file;
    this.fd = fs.openSync(file, 'r');
    this.entries = new Map();

    const hdr = this._read(0, 64);
    if (hdr.readUInt32LE(0) !== MAGIC) throw new Error('Not a HashFS archive: ' + file);
    this.version = hdr.readUInt16LE(4);
    this.salt = hdr.readUInt16LE(6);
    if (this.version !== 2) throw new Error(`Unsupported HashFS version ${this.version}: ${file}`);

    const entryTableLength = hdr.readUInt32LE(16);
    const metadataTableLength = hdr.readUInt32LE(24);
    const entryTableStart = Number(hdr.readBigUInt64LE(28));
    const metadataTableStart = Number(hdr.readBigUInt64LE(36));

    const et = zlib.inflateSync(this._read(entryTableStart, entryTableLength));
    const mt = zlib.inflateSync(this._read(metadataTableStart, metadataTableLength));

    for (let i = 0; i < et.length; i += 16) {
      const hash = et.readBigUInt64LE(i);
      const metaIndex = et.readUInt32LE(i + 8);
      const metaCount = et.readUInt16LE(i + 12);

      let pos = metaIndex * 4;
      const firstType = mt[pos + 3];
      pos += metaCount * 4;
      if (firstType !== PLAIN && firstType !== DIRECTORY) continue;

      const b = mt.subarray(pos, pos + 16);
      this.entries.set(hash, {
        dir: firstType === DIRECTORY,
        compressedSize: b[0] | (b[1] << 8) | (b[2] << 16) | ((b[3] & 0x0f) << 24),
        compressed: (b[3] & 0x10) !== 0,
        size: b[4] | (b[5] << 8) | (b[6] << 16) | ((b[7] & 0x0f) << 24),
        offset: b.readUInt32LE(12) * 16,
      });
    }
  }

  _read(offset, length) {
    const buf = Buffer.alloc(length);
    fs.readSync(this.fd, buf, 0, length, offset);
    return buf;
  }

  _entry(path) {
    return this.entries.get(hashPath(path.replace(/\/+$/, ''), this.salt));
  }

  exists(path) { return !!this._entry(path); }

  readFile(path) {
    const e = this._entry(path);
    if (!e || e.dir) return null;
    const data = this._read(e.offset, e.compressedSize);
    return e.compressed ? zlib.inflateSync(data) : data;
  }

  // Returns { dirs: [], files: [] } or null
  listDir(path) {
    const e = this._entry(path);
    if (!e || !e.dir) return null;
    let data = this._read(e.offset, e.compressedSize);
    if (e.compressed) data = zlib.inflateSync(data);

    const count = data.readUInt32LE(0);
    const lens = data.subarray(4, 4 + count);
    let p = 4 + count;
    const dirs = [], files = [];
    for (const l of lens) {
      const name = data.subarray(p, p + l).toString('utf8');
      p += l;
      if (name.startsWith('/')) dirs.push(name.slice(1));
      else files.push(name);
    }
    return { dirs, files };
  }

  close() {
    if (this.fd !== null) fs.closeSync(this.fd);
    this.fd = null;
  }
}
