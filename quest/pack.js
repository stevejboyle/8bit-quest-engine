// Reads and writes .qpkg files. A package is a plain zip archive of one game's .quest files, with main.quest at the top.
// Any zip tool can open one or make one. Works in browsers and in Node, with no libraries.
export const ENTRY = 'main.quest';
const LIMIT = 40 * 1024 * 1024; // unpacked, so a damaged or hostile file can't fill the memory

export class PackError extends Error { plain = true; }

const CRC = Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n; });
const crc32 = (bytes) => { let c = ~0; for (const b of bytes) c = CRC[(c ^ b) & 255] ^ (c >>> 8); return ~c >>> 0; };

const tooLarge = () => new PackError('This package is damaged: a file in it is larger than it claims.');

// Runs bytes through a compression stream, giving up if more than `max` come out.
async function pipe(bytes, stream, max = Infinity) {
  const out = [];
  let size = 0;
  const reader = new Blob([bytes]).stream().pipeThrough(stream).getReader();
  for (let r; !(r = await reader.read()).done;) {
    size += r.value.length;
    if (size > max) { reader.cancel().catch(() => {}); throw tooLarge(); }
    out.push(r.value);
  }
  return new Uint8Array(await new Blob(out).arrayBuffer());
}

// Node before 20.12 can't stream a zip's kind of compression, but has its own zlib. A browser never asks for that.
const zlib = () => { const name = 'node:zlib'; return globalThis.process?.versions?.node ? import(name) : null; };
async function deflate(raw) {
  let stream;
  try { stream = new CompressionStream('deflate-raw'); } catch (e) { const z = await zlib(); if (!z) throw e; return new Uint8Array(z.deflateRawSync(raw)); }
  return pipe(raw, stream);
}
async function inflate(data, size) {
  let stream;
  try { stream = new DecompressionStream('deflate-raw'); } catch (e) {
    const z = await zlib();
    if (!z) throw e;
    try { return new Uint8Array(z.inflateRawSync(data, { maxOutputLength: Math.max(1, size) })); } catch (x) { throw x.code === 'ERR_BUFFER_TOO_LARGE' ? tooLarge() : x; }
  }
  return pipe(data, stream, size);
}

// The title in a game's main file.
export const titleOf = (files) => /^game\s+"([^"]+)"/m.exec(files[ENTRY] ?? '')?.[1].trim() || '';
export const fileName = (title) => `${title.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '') || 'game'}.qpkg`;

// Takes { name: text } and returns the bytes of a package.
export async function writePack(files, date = new Date()) {
  const enc = new TextEncoder(), body = [], index = [];
  const time = date.getHours() << 11 | date.getMinutes() << 5 | date.getSeconds() >> 1;
  const day = Math.max(0, date.getFullYear() - 1980) << 9 | date.getMonth() + 1 << 5 | date.getDate();
  let at = 0;
  for (const [name, text] of Object.entries(files)) {
    const title = enc.encode(name), raw = enc.encode(text);
    let data = raw, method = 0;
    try { data = await deflate(raw); method = 8; } catch { /* an old browser: store it as it is */ }
    // The fields that the file's own header and the index at the end have in common.
    const common = (v, o) => {
      v.setUint16(o, 20, true); v.setUint16(o + 2, 0x800, true); v.setUint16(o + 4, method, true); v.setUint16(o + 6, time, true); v.setUint16(o + 8, day, true);
      v.setUint32(o + 10, crc32(raw), true); v.setUint32(o + 14, data.length, true); v.setUint32(o + 18, raw.length, true); v.setUint16(o + 22, title.length, true);
    };
    const head = new DataView(new ArrayBuffer(30)), entry = new DataView(new ArrayBuffer(46));
    head.setUint32(0, 0x04034b50, true); common(head, 4);
    entry.setUint32(0, 0x02014b50, true); entry.setUint16(4, 20, true); common(entry, 6); entry.setUint32(42, at, true);
    body.push(head, title, data);
    index.push(entry, title);
    at += 30 + title.length + data.length;
  }
  const size = index.reduce((n, p) => n + p.byteLength, 0), count = Object.keys(files).length, end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, count, true); end.setUint16(10, count, true); end.setUint32(12, size, true); end.setUint32(16, at, true);
  return new Uint8Array(await new Blob([...body, ...index, end]).arrayBuffer());
}

// Takes the bytes of a package and returns { name: text }.
export async function readPack(bytes) {
  bytes = new Uint8Array(bytes);
  const v = new DataView(bytes.buffer), files = {}, dec = new TextDecoder();
  const damaged = () => new PackError('This package is damaged.');
  let end = bytes.length - 22;
  while (end >= 0 && v.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw new PackError('This isn\'t a quest package. A .qpkg is a zip archive of .quest files.');
  try {
    let at = v.getUint32(end + 16, true), total = 0;
    for (let i = v.getUint16(end + 10, true); i > 0; i--) {
      if (v.getUint32(at, true) !== 0x02014b50) throw damaged();
      const flags = v.getUint16(at + 8, true), method = v.getUint16(at + 10, true), crc = v.getUint32(at + 16, true), packed = v.getUint32(at + 20, true), size = v.getUint32(at + 24, true);
      const long = v.getUint16(at + 28, true), from = v.getUint32(at + 42, true), name = dec.decode(bytes.subarray(at + 46, at + 46 + long)).replaceAll('\\', '/');
      at += 46 + long + v.getUint16(at + 30, true) + v.getUint16(at + 32, true);
      // Macs add hidden companions to every file they zip. Those and anything that isn't a script are passed over.
      if (!name.endsWith('.quest') || name.split('/').some((p) => p.startsWith('.') || p === '__MACOSX')) continue;
      if (flags & 1) throw new PackError('This package has a password. Make it again without one.');
      if (method !== 0 && method !== 8) throw new PackError('This package uses a kind of compression that isn\'t supported. Make it again as an ordinary zip.');
      if ((total += size) > LIMIT) throw new PackError('This package is too big.');
      const start = from + 30 + v.getUint16(from + 26, true) + v.getUint16(from + 28, true), data = bytes.subarray(start, start + packed);
      const raw = method ? await inflate(data, size) : data;
      if (raw.length !== size || crc32(raw) !== crc) throw damaged();
      Object.defineProperty(files, name, { value: dec.decode(raw), enumerable: true, configurable: true, writable: true });
    }
  } catch (e) { throw e.plain ? e : damaged(); }
  // Zipping a folder puts everything one level down, so start from wherever main.quest is.
  const mains = Object.keys(files).filter((n) => n === ENTRY || n.endsWith('/' + ENTRY)).sort((a, b) => a.split('/').length - b.split('/').length);
  if (!mains.length) throw new PackError('This package has no main.quest, so there is nothing to start.');
  const base = mains[0].slice(0, -ENTRY.length);
  return Object.fromEntries(Object.entries(files).filter(([n]) => n.startsWith(base)).map(([n, t]) => [n.slice(base.length), t]));
}
