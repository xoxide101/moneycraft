// Content fingerprints for a scanned document: SHA-256 where Web Crypto is
// available, plus a CRC-32 that always is. The same file always produces the
// same marks, so one receipt cannot quietly become two expenses.
//
// Nothing here is security-sensitive: the hash identifies a file the person
// already chose, and it is compared only with other attachments in these books.

const CRC_TABLE = new Uint32Array(256);
for (let index = 0; index < 256; index += 1) {
  let value = index;
  for (let bit = 0; bit < 8; bit += 1) {
    value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
  }
  CRC_TABLE[index] = value >>> 0;
}

/** CRC-32 of some bytes, as 8 lowercase hex characters. */
export function crc32(bytes) {
  const data = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes || []);
  let value = 0xffffffff;
  for (let index = 0; index < data.length; index += 1) {
    value = (value >>> 8) ^ CRC_TABLE[(value ^ data[index]) & 0xff];
  }
  return ((value ^ 0xffffffff) >>> 0).toString(16).padStart(8, '0');
}

/** SHA-256 of some bytes, or null when this browser has no Web Crypto. */
export async function sha256(bytes) {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) return null;
  try {
    const digest = await subtle.digest('SHA-256', bytes);
    return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
  } catch {
    return null;
  }
}

/**
 * The marks stored on an attachment row, read from a File or Blob. Both are
 * returned: SHA-256 is the reliable identity, CRC-32 is the fallback for a
 * browser (or an older row) that has no hash.
 */
export async function fileFingerprint(file) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  return { size: bytes.length, crc32: crc32(bytes), sha256: await sha256(bytes) };
}

/**
 * Whether two fingerprints describe the same document. SHA-256 decides when
 * both sides carry one; a CRC-32 only counts together with the exact byte
 * length, so a collision on its own cannot hide a different file.
 */
export function sameDocument(left, right) {
  if (!left || !right) return false;
  if (left.sha256 && right.sha256) return String(left.sha256) === String(right.sha256);
  const size = Number(left.size);
  return Boolean(
    left.crc32 &&
      right.crc32 &&
      size > 0 &&
      size === Number(right.size) &&
      left.crc32 === right.crc32,
  );
}

/** The first live row whose fingerprint matches, or null. */
export function findDuplicate(rows, fingerprint, { exceptId = null } = {}) {
  if (!fingerprint) return null;
  return (
    (rows || []).find(
      (row) => row && !row.deleted && row.id !== exceptId && sameDocument(row, fingerprint),
    ) || null
  );
}
