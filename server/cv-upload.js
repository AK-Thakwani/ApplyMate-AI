import { inflateRawSync } from "node:zlib";

const maxExpandedBytes = 32 * 1024 * 1024;

// Inspect DOCX directory metadata before invoking the document parser.
function checkDocx(buffer) {
  const last = buffer.length - 22;
  let footer = -1;
  for (let offset = last; offset >= Math.max(0, last - 65535); offset--) {
    if (buffer.readUInt32LE(offset) === 0x06054b50 && offset + 22 + buffer.readUInt16LE(offset + 20) === buffer.length) {
      footer = offset;
      break;
    }
  }
  if (footer < 0 || buffer.readUInt16LE(footer + 4) || buffer.readUInt16LE(footer + 6)) return false;
  const count = buffer.readUInt16LE(footer + 10);
  if (count < 1 || count > 500 || count !== buffer.readUInt16LE(footer + 8)) return false;
  let offset = buffer.readUInt32LE(footer + 16);
  const end = offset + buffer.readUInt32LE(footer + 12);
  if (end !== footer) return false;
  let expanded = 0;
  let hasDocument = false;
  const names = new Set();
  for (let index = 0; index < count; index++) {
    if (offset + 46 > end || buffer.readUInt32LE(offset) !== 0x02014b50 || (buffer.readUInt16LE(offset + 8) & 1)) return false;
    const size = buffer.readUInt32LE(offset + 24);
    const compressedSize = buffer.readUInt32LE(offset + 20);
    const method = buffer.readUInt16LE(offset + 10);
    const local = buffer.readUInt32LE(offset + 42);
    if (local + 30 > end || buffer.readUInt32LE(local) !== 0x04034b50 ||
        buffer.readUInt16LE(local + 8) !== method) return false;
    const dataStart = local + 30 + buffer.readUInt16LE(local + 26) + buffer.readUInt16LE(local + 28);
    if (dataStart + compressedSize > end || ![0, 8].includes(method)) return false;
    expanded += size;
    const nameEnd = offset + 46 + buffer.readUInt16LE(offset + 28);
    if (expanded > maxExpandedBytes || nameEnd > end) return false;
    const name = buffer.toString("utf8", offset + 46, nameEnd);
    if (names.has(name) || name.split(/[\\/]/).includes("..")) return false;
    if (method === 0 && size !== compressedSize) return false;
    if (method === 8) {
      try {
        const bytes = buffer.subarray(dataStart, dataStart + compressedSize);
        if (inflateRawSync(bytes, {maxOutputLength: Math.max(1, size)}).length !== size) return false;
      } catch {
        return false;
      }
    }
    names.add(name);
    if (name === "word/document.xml") hasDocument = true;
    offset = nameEnd + buffer.readUInt16LE(offset + 30) + buffer.readUInt16LE(offset + 32);
  }
  return offset === end && hasDocument && names.has("[Content_Types].xml");
}

export function identifyCv(buffer, filename) {
  if (/\.pdf$/i.test(filename) && buffer.subarray(0, 5).toString("ascii") === "%PDF-") return "pdf";
  if (/\.docx$/i.test(filename) && buffer.length > 22 &&
      buffer.readUInt32LE(0) === 0x04034b50 && checkDocx(buffer)) return "docx";
  return null;
}
