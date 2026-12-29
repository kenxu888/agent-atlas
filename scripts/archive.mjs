import { writeFileSync } from "node:fs";
import { deflateRawSync, gzipSync, inflateRawSync } from "node:zlib";

const crcTable = Uint32Array.from({ length: 256 }, (_, value) => {
  for (let bit = 0; bit < 8; bit++) {
    value = (value >>> 1) ^ ((value & 1) ? 0xedb88320 : 0);
  }
  return value;
});

export function crc32(data) {
  let crc = 0xffffffff;
  for (const byte of Buffer.isBuffer(data) ? data : Buffer.from(data)) {
    crc = crcTable[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

// A fixed, DOS-compatible default keeps identical inputs reproducible across time zones.
const epoch = Date.UTC(1980, 0, 1);

function* files(entries) {
  const seen = new Set();
  for (const { name, data, mode = 0o644, mtime = epoch } of entries) {
    if (typeof name !== "string" || /[\\:\0]/.test(name) ||
        name.split("/").some(part => !part || part === "." || part === "..")) {
      throw new Error("Invalid archive path");
    }
    if (seen.has(name)) throw new Error("Duplicate archive entry: " + name);
    seen.add(name);
    if (!Number.isInteger(mode) || mode < 0 || mode > 0o777) throw new Error("Invalid file mode");
    const date = new Date(mtime);
    if (!Number.isFinite(date.getTime())) throw new Error("Invalid modification time");
    yield { name, data: Buffer.isBuffer(data) ? data : Buffer.from(data), mode, date };
  }
}

const localSignature = 0x04034b50;
const centralSignature = 0x02014b50;
const endSignature = 0x06054b50;
const utf8 = 1 << 11;

export function createZipBuffer(entries) {
  const parts = [];
  const directory = [];
  let offset = 0;
  let count = 0;
  for (const { name, data, mode, date } of files(entries)) {
    const path = Buffer.from(name);
    if (++count >= 0xffff || path.length > 0xffff || data.length >= 0xffffffff) {
      throw new Error("Entry exceeds classic ZIP limits");
    }
    const compressed = deflateRawSync(data);
    const body = compressed.length < data.length ? compressed : data;
    const year = date.getUTCFullYear();
    if (year < 1980 || year > 2107) throw new Error("Date outside DOS range");

    const local = Buffer.alloc(30);
    local.writeUInt32LE(localSignature, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(utf8, 6);
    local.writeUInt16LE(body === data ? 0 : 8, 8);
    local.writeUInt16LE(date.getUTCHours() << 11 | date.getUTCMinutes() << 5 | date.getUTCSeconds() >> 1, 10);
    local.writeUInt16LE((year - 1980) << 9 | (date.getUTCMonth() + 1) << 5 | date.getUTCDate(), 12);
    local.writeUInt32LE(crc32(data), 14);
    local.writeUInt32LE(body.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(path.length, 26);
    parts.push(local, path, body);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(centralSignature, 0);
    central.writeUInt16LE((3 << 8) | 20, 4); // Unix creator, ZIP 2.0
    local.copy(central, 6, 4, 30);
    central.writeUInt32LE(((0o100000 | mode) << 16) >>> 0, 38);
    central.writeUInt32LE(offset, 42);
    directory.push(central, path);
    offset += local.length + path.length + body.length;
    if (offset >= 0xffffffff) throw new Error("Archive exceeds classic ZIP limits");
  }
  const end = Buffer.alloc(22);
  end.writeUInt32LE(endSignature, 0);
  end.writeUInt16LE(count, 8);
  end.writeUInt16LE(count, 10);
  end.writeUInt32LE(directory.reduce((sum, part) => sum + part.length, 0), 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, ...directory, end]);
}

export function writeZipFile(outputPath, entries) {
  writeFileSync(outputPath, createZipBuffer(entries));
}

// Read the single-disk, comment-free ZIP format written above. Cross-check both
// headers before trusting offsets, without decompressing anything during listing.
export function listZipEntries(buffer) {
  const end = buffer.length - 22;
  if (end < 0 || buffer.readUInt32LE(end) !== endSignature || buffer.readUInt32LE(end + 4) !== 0 ||
      buffer.readUInt16LE(end + 20) !== 0) throw new Error("Invalid ZIP end record");
  const count = buffer.readUInt16LE(end + 10);
  const start = buffer.readUInt32LE(end + 16);
  if (count !== buffer.readUInt16LE(end + 8) || start + buffer.readUInt32LE(end + 12) !== end) {
    throw new Error("Invalid ZIP directory size");
  }
  const entries = [];
  let cursor = start;
  for (let i = 0; i < count; i++) {
    if (cursor + 46 > end || buffer.readUInt32LE(cursor) !== centralSignature) {
      throw new Error("Invalid ZIP directory entry");
    }
    const flags = buffer.readUInt16LE(cursor + 8);
    const method = buffer.readUInt16LE(cursor + 10);
    const compressedSize = buffer.readUInt32LE(cursor + 20);
    const nameLength = buffer.readUInt16LE(cursor + 28);
    const nameEnd = cursor + 46 + nameLength;
    const offset = buffer.readUInt32LE(cursor + 42);
    if (flags !== utf8 || (method !== 0 && method !== 8)) throw new Error("Unsupported ZIP entry");
    if (nameEnd > end || offset + 30 > start || buffer.readUInt32LE(offset) !== localSignature ||
        !buffer.subarray(offset + 4, offset + 28).equals(buffer.subarray(cursor + 6, cursor + 30))) {
      throw new Error("Invalid ZIP local header");
    }
    const name = buffer.subarray(cursor + 46, nameEnd);
    const dataOffset = offset + 30 + nameLength + buffer.readUInt16LE(offset + 28);
    if (dataOffset + compressedSize > start || !name.equals(buffer.subarray(offset + 30, offset + 30 + nameLength))) {
      throw new Error("Invalid ZIP local entry");
    }
    entries.push({
      name: name.toString("utf8"), flags, method, compressedSize, dataOffset,
      size: buffer.readUInt32LE(cursor + 24),
      crc32: buffer.readUInt32LE(cursor + 16),
      mode: buffer.readUInt16LE(cursor + 40) & 0o777
    });
    cursor = nameEnd + buffer.readUInt16LE(cursor + 30) + buffer.readUInt16LE(cursor + 32);
  }
  if (cursor !== end) throw new Error("Invalid ZIP directory length");
  return entries;
}

export function extractZipEntry(buffer, name) {
  const entry = listZipEntries(buffer).find(item => item.name === name);
  if (!entry) throw new Error("Missing ZIP entry: " + name);
  const { dataOffset, compressedSize, size, method } = entry;
  const body = buffer.subarray(dataOffset, dataOffset + compressedSize);
  const data = method === 8 ? inflateRawSync(body, { maxOutputLength: Math.max(1, size) }) : Buffer.from(body);
  if (data.length !== size || crc32(data) !== entry.crc32) throw new Error("ZIP size or CRC mismatch: " + name);
  return data;
}

function tarHeader({ name, data, date, mode }) {
  const header = Buffer.alloc(512);
  const path = Buffer.from(name);
  if (path.length <= 100) {
    path.copy(header);
  } else {
    const slash = path.lastIndexOf(0x2f, 155);
    if (slash < 1 || path.length - slash - 1 > 100) throw new Error("Path too long for USTAR: " + name);
    path.copy(header, 345, 0, slash);
    path.copy(header, 0, slash + 1);
  }
  function octal(offset, width, value) {
    const digits = value.toString(8);
    if (value < 0 || digits.length > width) throw new Error("Value outside USTAR range");
    header.write(digits.padStart(width, "0"), offset, "ascii");
  }
  octal(100, 7, mode);
  octal(108, 7, 0);
  octal(116, 7, 0);
  octal(124, 11, data.length);
  octal(136, 11, Math.floor(date.getTime() / 1000));
  header.fill(0x20, 148, 156);
  header.write("0", 156);
  header.write("ustar\0", 257);
  header.write("00", 263);
  header.write("root", 265);
  header.write("root", 297);
  octal(329, 7, 0);
  octal(337, 7, 0);
  octal(148, 6, header.reduce((sum, byte) => sum + byte, 0));
  header[154] = 0;
  return header;
}

export function createTarGzBuffer(entries) {
  const parts = [];
  for (const entry of files(entries)) {
    parts.push(tarHeader(entry), entry.data, Buffer.alloc((512 - entry.data.length % 512) % 512));
  }
  parts.push(Buffer.alloc(1024));
  return gzipSync(Buffer.concat(parts));
}

export function writeTarGzFile(outputPath, entries) {
  writeFileSync(outputPath, createTarGzBuffer(entries));
}
