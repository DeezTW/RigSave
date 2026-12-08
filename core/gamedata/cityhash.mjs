// CityHash64 (port of TruckLib.HashFs CityHash.cs), used by SCS HashFS archives for path hashes.
const M = (1n << 64n) - 1n;
const K0 = 0xc3a5c85c97cb3127n;
const K1 = 0xb492b66fbe98f273n;
const K2 = 0x9ae16a3b2f90404fn;
const K3 = 0xc949d7c7509e6557n;

const add = (...a) => a.reduce((x, y) => (x + y) & M, 0n);
const mul = (a, b) => (a * b) & M;
const rot = (v, s) => (s === 0 ? v : ((v >> BigInt(s)) | (v << BigInt(64 - s))) & M);
const rot1 = (v, s) => ((v >> BigInt(s)) | (v << BigInt(64 - s))) & M;
const shiftMix = v => v ^ (v >> 47n);

function hash128to64(u, v) {
  const kMul = 0x9ddfea08eb382d69n;
  let a = mul(u ^ v, kMul);
  a ^= a >> 47n;
  let b = mul(v ^ a, kMul);
  b ^= b >> 47n;
  return mul(b, kMul);
}

export function cityHash64(buf) {
  const len = BigInt(buf.length);
  const f64 = p => buf.readBigUInt64LE(Number(p));
  const f32 = p => BigInt(buf.readUInt32LE(Number(p)));

  if (len <= 16n) {
    if (len > 8n) {
      const a = f64(0), b = f64(len - 8n);
      return hash128to64(a, rot1(add(b, len), Number(len))) ^ b;
    }
    if (len >= 4n) {
      const a = f32(0);
      return hash128to64(add(len, (a << 3n) & M), f32(len - 4n));
    }
    if (len > 0n) {
      const a = BigInt(buf[0]), b = BigInt(buf[Number(len >> 1n)]), c = BigInt(buf[Number(len - 1n)]);
      const y = (a + (b << 8n)) & 0xffffffffn;
      const z = (len + (c << 2n)) & 0xffffffffn;
      return mul(shiftMix(mul(y, K2) ^ mul(z, K3)), K2);
    }
    return K2;
  }

  if (len <= 32n) {
    const a = mul(f64(0), K1), b = f64(8), c = mul(f64(len - 8n), K2), d = mul(f64(len - 16n), K0);
    return hash128to64(add(rot((a - b) & M, 43), rot(c, 30), d), add(a, rot(b ^ K3, 20), (-c) & M, len));
  }

  if (len <= 64n) {
    let z = f64(24);
    let a = add(f64(0), mul(add(len, f64(len - 16n)), K0));
    let b = rot(add(a, z), 52);
    let c = rot(a, 37);
    a = add(a, f64(8));
    c = add(c, rot(a, 7));
    a = add(a, f64(16));
    const vf = add(a, z);
    const vs = add(b, rot(a, 31), c);
    a = add(f64(16), f64(len - 32n));
    z = f64(len - 8n);
    b = rot(add(a, z), 52);
    c = rot(a, 37);
    a = add(a, f64(len - 24n));
    c = add(c, rot(a, 7));
    a = add(a, f64(len - 16n));
    const wf = add(a, z);
    const ws = add(b, rot(a, 31), c);
    const r = shiftMix(add(mul(add(vf, ws), K2), mul(add(wf, vs), K0)));
    return mul(shiftMix(add(mul(r, K0), vs)), K2);
  }

  const weak = (w, x, y, z, a, b) => {
    a = add(a, w);
    b = rot(add(b, a, z), 21);
    const c = a;
    a = add(a, x, y);
    b = add(b, rot(a, 44));
    return [add(a, z), add(b, c)];
  };
  const weakAt = (p, a, b) => weak(f64(p), f64(p + 8n), f64(p + 16n), f64(p + 24n), a, b);

  let x = f64(len - 40n);
  let y = add(f64(len - 16n), f64(len - 56n));
  let z = hash128to64(add(f64(len - 48n), len), f64(len - 24n));
  let v = weakAt(len - 64n, len, z);
  let w = weakAt(len - 32n, add(y, K1), x);
  x = add(mul(x, K1), f64(0));

  let pos = 0n;
  let n = (len - 1n) & ~63n;
  do {
    x = mul(rot(add(x, y, v[0], f64(pos + 8n)), 37), K1);
    y = mul(rot(add(y, v[1], f64(pos + 48n)), 42), K1);
    x ^= w[1];
    y = add(y, v[0], f64(pos + 40n));
    z = mul(rot(add(z, w[0]), 33), K1);
    v = weakAt(pos, mul(v[1], K1), add(x, w[0]));
    w = weakAt(pos + 32n, add(z, w[1]), add(y, f64(pos + 16n)));
    [z, x] = [x, z];
    pos += 64n;
    n -= 64n;
  } while (n !== 0n);

  return hash128to64(add(hash128to64(v[0], w[0]), mul(shiftMix(y), K1), z), add(hash128to64(v[1], w[1]), x));
}

export function hashPath(path, salt = 0) {
  if (path !== '' && path.startsWith('/')) path = path.slice(1);
  if (salt !== 0) path = String(salt) + path;
  return cityHash64(Buffer.from(path, 'utf8'));
}
