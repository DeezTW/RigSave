// Decryption of SCS "ScsC" files (save game, profile, info): AES-256-CBC + zlib.
import crypto from 'node:crypto';
import zlib from 'node:zlib';

const SII_KEY = Buffer.from([
  0x2a, 0x5f, 0xcb, 0x17, 0x91, 0xd2, 0x2f, 0xb6, 0x02, 0x45, 0xb3, 0xd8, 0x36, 0x9e, 0xd0, 0xb2,
  0xc2, 0x73, 0x71, 0x56, 0x3f, 0xbf, 0x1f, 0x3c, 0x9e, 0xdf, 0x6b, 0x11, 0x82, 0x5a, 0x5d, 0x0a,
]);

export const SIGNATURE_ENCRYPTED = 'ScsC';
export const SIGNATURE_BINARY = 'BSII';
export const SIGNATURE_TEXT = 'SiiN';
export const SIGNATURE_3NK = '3nK';

export function detectFormat(buf) {
  if (!buf || buf.length < 4) return 'unknown';
  const sig = buf.subarray(0, 4).toString('latin1');
  if (sig === SIGNATURE_ENCRYPTED) return 'encrypted';
  if (sig === SIGNATURE_BINARY) return 'binary';
  if (sig === SIGNATURE_TEXT) return 'text';
  if (sig.startsWith(SIGNATURE_3NK)) return '3nk';
  // UTF-8 BOM + SiiNunit
  if (buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf && buf.subarray(3, 7).toString('latin1') === SIGNATURE_TEXT) return 'text';
  return 'unknown';
}

// Header: signature(4) HMAC(32) IV(16) data size(4), then encrypted zlib stream
export function decrypt(buf) {
  if (detectFormat(buf) !== 'encrypted') throw new Error('Not an encrypted SII file');

  const iv = buf.subarray(36, 52);
  const size = buf.readUInt32LE(52);
  const decipher = crypto.createDecipheriv('aes-256-cbc', SII_KEY, iv);
  decipher.setAutoPadding(false);
  const decrypted = Buffer.concat([decipher.update(buf.subarray(56)), decipher.final()]);
  const inflated = zlib.inflateSync(decrypted);

  if (inflated.length !== size) throw new Error(`Decrypted size mismatch (${inflated.length} / ${size})`);
  return inflated;
}
