'use strict';
// Build a binary, baseline-dependent delta. Existing archive data is represented
// only by copy ranges. The sole payload literals are the caller's explicit edits.
const fs = require('node:fs');
const crypto = require('node:crypto');
const path = require('node:path');
const { TextDecoder } = require('node:util');

const CHUNK_BYTES = 1024 * 1024;
const MAX_HEADER = 128 * 1024 * 1024;
const MAX_ENTRY = 0xffffffff;
const decoder = new TextDecoder('utf8', { fatal: true });
const hash = () => crypto.createHash('sha256');
const assert = (condition, message) => { if (!condition) throw new Error(message); };
const posInt = n => Number.isSafeInteger(n) && n >= 0;
const aligned = n => Math.ceil(n / 4) * 4;
const utf8 = x => Buffer.from(x, 'utf8');

function readExact(fd, offset, size) {
  const out = Buffer.alloc(size);
  let i = 0;
  while (i < size) {
    const n = fs.readSync(fd, out, i, size - i, offset + i);
    if (!n) throw new Error('Unexpected end of archive');
    i += n;
  }
  return out;
}
function streamRange(fd, start, length, consume) {
  const buffer = Buffer.allocUnsafe(Math.min(CHUNK_BYTES, length));
  for (let at = start, remaining = length; remaining > 0;) {
    const n = fs.readSync(fd, buffer, 0, Math.min(buffer.length, remaining), at);
    if (!n) throw new Error('Unexpected end of archive');
    consume(buffer.subarray(0, n));
    at += n;
    remaining -= n;
  }
}
function writeExact(fd, buffer) {
  for (let i = 0; i < buffer.length;) {
    const n = fs.writeSync(fd, buffer, i, buffer.length - i, null);
    if (!n) throw new Error('Incomplete archive write');
    i += n;
  }
}

// JSON byte spans retain source spelling, arbitrary whitespace, property ordering,
// unknown metadata, and Unicode names. Only selected value spans may be edited.
function parseSpans(bytes) {
  decoder.decode(bytes); // Reject corrupt UTF-8 rather than silently normalizing it.
  let i = 0;
  const ws = () => { while ([9, 10, 13, 32].includes(bytes[i])) i++; };
  function string() {
    const start = i++;
    while (i < bytes.length) {
      const c = bytes[i++];
      if (c === 34) return { start, end: i, type: 'scalar', value: JSON.parse(bytes.toString('utf8', start, i)) };
      if (c === 92) i++;
    }
    throw new Error('Unterminated JSON string in archive header');
  }
  function value(depth) {
    assert(depth <= 512, 'Archive header nesting too deep');
    ws();
    const start = i, c = bytes[i];
    if (c === 34) return string();
    if (c === 123) {
      i++; ws();
      const fields = new Map();
      if (bytes[i] !== 125) while (true) {
        assert(bytes[i] === 34, 'Expected JSON property name');
        const key = string().value;
        assert(!fields.has(key), 'Duplicate archive header property');
        ws(); assert(bytes[i++] === 58, 'Expected JSON colon');
        fields.set(key, value(depth + 1));
        ws();
        if (bytes[i] === 125) break;
        assert(bytes[i++] === 44, 'Expected JSON comma');
        ws();
      }
      assert(bytes[i++] === 125, 'Unclosed JSON object');
      return { start, end: i, type: 'object', fields };
    }
    if (c === 91) {
      i++; ws();
      const items = [];
      if (bytes[i] !== 93) while (true) {
        items.push(value(depth + 1)); ws();
        if (bytes[i] === 93) break;
        assert(bytes[i++] === 44, 'Expected JSON array comma');
        ws();
      }
      assert(bytes[i++] === 93, 'Unclosed JSON array');
      return { start, end: i, type: 'array', items };
    }
    while (i < bytes.length && ![9, 10, 13, 32, 44, 93, 125].includes(bytes[i])) i++;
    assert(i > start, 'Expected JSON value');
    return { start, end: i, type: 'scalar', value: JSON.parse(bytes.toString('utf8', start, i)) };
  }
  const root = value(0);
  ws(); assert(i === bytes.length, 'Trailing data in JSON header');
  return root;
}

function readHeader(fd, archiveSize) {
  assert(archiveSize >= 16, 'Truncated ASAR');
  const prefix = readExact(fd, 0, 16);
  const pickleSize = prefix.readUInt32LE(4);
  const jsonSize = prefix.readUInt32LE(12);
  assert(prefix.readUInt32LE(0) === 4 &&
    pickleSize >= 8 && pickleSize <= MAX_HEADER &&
    jsonSize <= MAX_HEADER - 8 &&
    prefix.readUInt32LE(8) === pickleSize - 4 &&
    pickleSize === 8 + aligned(jsonSize) &&
    8 + pickleSize <= archiveSize, 'Invalid ASAR pickle lengths');
  const json = readExact(fd, 16, jsonSize);
  return { json, prefix, root: parseSpans(json), dataOffset: 8 + pickleSize,
    padding: pickleSize - 8 - jsonSize };
}

function findPacked(root, bodySize) {
  const packed = [], targets = new Map();
  function visit(node, prefix, inheritedUnpacked) {
    const files = node.fields?.get('files');
    assert(files?.type === 'object', 'Invalid ASAR files tree');
    for (const [segment, entry] of files.fields) {
      assert(segment.length && !segment.includes('/') && !segment.includes('\\') &&
        segment !== '.' && segment !== '..' && !segment.includes('\0'), 'Invalid ASAR entry component');
      assert(entry.type === 'object', 'Invalid ASAR entry');
      const f = entry.fields, name = prefix + segment;
      const unpacked = inheritedUnpacked || f.get('unpacked')?.value === true;
      const isDir = f.has('files'), isLink = f.has('link');
      assert(!(isDir && isLink), 'Ambiguous ASAR entry');
      if (isDir) {
        assert(!f.has('offset') && !f.has('size'), 'Directory unexpectedly has packed extent');
        visit(entry, name + '/', unpacked);
        continue;
      }
      if (isLink || unpacked) {
        assert(!f.has('offset'), 'Unexpected offset on an unpacked entry or link');
        continue;
      }
      const size = f.get('size')?.value, offsetText = f.get('offset')?.value;
      assert(posInt(size) && size <= MAX_ENTRY &&
        typeof offsetText === 'string' && /^(0|[1-9]\d*)$/.test(offsetText), 'Invalid ASAR packed file size/offset');
      const offset = Number(offsetText);
      assert(posInt(offset) && size <= bodySize - offset, 'Packed extent leaves archive body');
      const row = { name, size, offset, fields: f, ordinal: packed.length, edits: [], newSize: size };
      packed.push(row);
      targets.set(name, row);
    }
  }
  visit(root, '', false);
  // Empty files can share an insertion boundary. Sort them before an occupied
  // extent at the same offset, and retain original metadata order among empties.
  packed.sort((a, b) => a.offset - b.offset || Number(a.size > 0) - Number(b.size > 0) || a.ordinal - b.ordinal);
  let cursor = 0;
  for (const row of packed) {
    assert(row.offset >= cursor, 'Overlapping ASAR packed extents');
    cursor = row.offset + row.size;
  }
  return { packed, targets };
}

function validateEdits(row, edits) {
  assert(Array.isArray(edits), 'Expected sorted array of file edits');
  let cursor = 0, delta = 0;
  const normalized = [];
  for (const part of edits) {
    const { at, end, data } = part || {};
    assert(posInt(at) && posInt(end) && at >= cursor && end >= at && end <= row.size &&
      Buffer.isBuffer(data), 'Invalid or overlapping byte edit');
    delta += data.length - (end - at);
    assert(Number.isSafeInteger(delta), 'File size overflow');
    cursor = end;
    if (end !== at || data.length) normalized.push({ at, end, data });
  }
  const size = row.size + delta;
  assert(posInt(size) && size <= MAX_ENTRY, 'Edited entry is too large');
  row.edits = normalized;
  row.newSize = size;
}
function visitContents(row, fd, bodyOffset, edits, consume) {
  const start = bodyOffset + row.offset;
  let cursor = 0;
  for (const { at, end, data } of edits) {
    if (cursor < at) streamRange(fd, start + cursor, at - cursor, consume);
    consume(data);
    cursor = end;
  }
  if (cursor < row.size) streamRange(fd, start + cursor, row.size - cursor, consume);
}

function digestContents(row, fd, bodyOffset, blockSize, edits, trailingEmptyBlock) {
  const entire = hash(), blocks = [];
  let block = hash(), used = 0;
  visitContents(row, fd, bodyOffset, edits, bytes => {
    entire.update(bytes);
    for (let i = 0; i < bytes.length;) {
      const n = Math.min(blockSize - used, bytes.length - i);
      block.update(bytes.subarray(i, i + n));
      used += n; i += n;
      if (used === blockSize) {
        blocks.push(block.digest('hex'));
        block = hash(); used = 0;
      }
    }
  });
  if (used || trailingEmptyBlock) blocks.push(block.digest('hex'));
  return { full: entire.digest('hex'), blocks };
}

function pushValueChange(list, node, value, bytes) {
  const content = utf8(JSON.stringify(value));
  if (!bytes.subarray(node.start, node.end).equals(content)) {
    list.push({ at: node.start, end: node.end, data: content });
  }
}
const digestString = node => typeof node?.value === 'string' && /^[0-9a-fA-F]{64}$/.test(node.value);
function updateIntegrity(row, fd, hdr, edits) {
  const existing = row.fields.get('integrity');
  if (!existing) return; // Preserve integrity-free legacy archives.
  const f = existing.fields, oldFull = f?.get('hash'), oldBlockSize = f?.get('blockSize')?.value;
  const oldBlocks = f?.get('blocks');
  assert(f?.get('algorithm')?.value === 'SHA256' && digestString(oldFull) &&
    posInt(oldBlockSize) && oldBlockSize > 0 && oldBlockSize <= MAX_ENTRY &&
    oldBlocks?.type === 'array' && oldBlocks.items.every(digestString), 'Unsupported ASAR integrity metadata');
  const legacyCount = Math.floor(row.size / oldBlockSize) + 1;
  const modernCount = Math.ceil(row.size / oldBlockSize);
  const oldCount = oldBlocks.items.length;
  assert(oldCount === legacyCount || oldCount === modernCount, 'Invalid ASAR integrity block count');
  // The bundled asar 3.x writer records its trailing empty digest on exact
  // multiples. If the original exact-size record shows no such digest, respect
  // the newer producer's convention instead.
  const trailingEmpty = oldCount === legacyCount;
  const before = digestContents(row, fd, hdr.dataOffset, oldBlockSize, [], trailingEmpty);
  assert(before.full === oldFull.value.toLowerCase() &&
    before.blocks.every((d, i) => d === oldBlocks.items[i].value.toLowerCase()) &&
    before.blocks.length === oldCount, 'Original edited entry integrity mismatch');
  const after = digestContents(row, fd, hdr.dataOffset, oldBlockSize, row.edits, trailingEmpty);
  if (oldFull.value.toLowerCase() !== after.full) pushValueChange(edits, oldFull, after.full, hdr.json);
  const unchangedCount = Math.min(oldCount, after.blocks.length);
  for (let i = 0; i < unchangedCount; i++) {
    const item = oldBlocks.items[i];
    if (item.value.toLowerCase() !== after.blocks[i]) pushValueChange(edits, item, after.blocks[i], hdr.json);
  }
  if (after.blocks.length < oldCount) {
    edits.push({ at: unchangedCount ? oldBlocks.items[unchangedCount - 1].end : oldBlocks.start + 1,
      end: oldBlocks.items[oldCount - 1].end, data: Buffer.alloc(0) });
  } else if (after.blocks.length > oldCount) {
    const at = oldCount ? oldBlocks.items[oldCount - 1].end : oldBlocks.start + 1;
    const inserted = (oldCount ? ',' : '') + after.blocks.slice(oldCount).map(x => JSON.stringify(x)).join(',');
    edits.push({ at, end: at, data: utf8(inserted) });
  }
}

function buildDelta(baseAsar, destAsar, fileEdits) {
  assert(fileEdits instanceof Map && fileEdits.size > 0, 'Expected nonempty Map of explicit file edits');
  assert(path.resolve(baseAsar).toLowerCase() !== path.resolve(destAsar).toLowerCase(),
    'Destination must not overwrite baseline');
  const fd = fs.openSync(baseAsar, 'r');
  let outFd;
  try {
    const original = fs.fstatSync(fd);
    assert(original.isFile() && posInt(original.size), 'Invalid baseline archive');
    const oldSize = original.size;
    const hdr = readHeader(fd, oldSize);
    const { packed, targets } = findPacked(hdr.root, oldSize - hdr.dataOffset);
    for (const [name, changes] of fileEdits) {
      const row = targets.get(name);
      assert(row, 'Edit target is missing or is not a regular packed file');
      validateEdits(row, changes);
    }
    const headerEdits = [];
    let offsetDelta = 0;
    for (const row of packed) {
      if (row.edits.length) {
        updateIntegrity(row, fd, hdr, headerEdits);
        if (row.newSize !== row.size) pushValueChange(headerEdits, row.fields.get('size'), row.newSize, hdr.json);
      }
      if (offsetDelta) {
        const n = row.offset + offsetDelta;
        assert(posInt(n), 'Rebased packed offset is invalid');
        pushValueChange(headerEdits, row.fields.get('offset'), String(n), hdr.json);
      }
      offsetDelta += row.newSize - row.size;
      assert(Number.isSafeInteger(offsetDelta), 'Archive size overflow');
    }
    headerEdits.sort((a, b) => a.at - b.at || a.end - b.end);
    let jsonSize = hdr.json.length, previous = 0;
    for (const e of headerEdits) {
      assert(e.at >= previous && e.end >= e.at && e.end <= hdr.json.length, 'Overlapping header byte edits');
      // Numeric offsets/sizes, integrity digests, and separators only. The
      // existing archive never contributes a literal name or a full header.
      assert(/^[\dabcdef",]*$/.test(e.data.toString('ascii')) &&
        e.data.every(x => (x >= 48 && x <= 57) || (x >= 97 && x <= 102) || x === 34 || x === 44),
        'Unexpected header literal');
      jsonSize += e.data.length - (e.end - e.at);
      previous = e.end;
    }
    assert(posInt(jsonSize) && jsonSize <= MAX_HEADER - 8, 'Edited ASAR header is too large');
    const newDataOffset = 16 + aligned(jsonSize);
    const newSize = oldSize + offsetDelta + newDataOffset - hdr.dataOffset;
    assert(posInt(newSize), 'Invalid final ASAR size');

    const ops = [];
    let produced = 0;
    function copy(at, length) {
      if (!length) return;
      assert(posInt(at) && posInt(length) && length <= oldSize - at, 'Invalid copy range');
      const prev = ops[ops.length - 1]?.copy;
      if (prev && prev[0] + prev[1] === at) prev[1] += length;
      else ops.push({ copy: [at, length] });
      produced += length;
    }
    function literal(data) {
      if (!data.length) return;
      ops.push({ literal: data.toString('base64') });
      produced += data.length;
    }
    const newPrefix = Buffer.alloc(16);
    newPrefix.writeUInt32LE(4, 0);
    newPrefix.writeUInt32LE(newDataOffset - 8, 4);
    newPrefix.writeUInt32LE(newDataOffset - 12, 8);
    newPrefix.writeUInt32LE(jsonSize, 12);
    // Prefix words unchanged can be copied; the others are unsigned lengths.
    for (let i = 0; i < 16; i += 4) {
      const next = newPrefix.subarray(i, i + 4);
      if (next.equals(hdr.prefix.subarray(i, i + 4))) copy(i, 4);
      else literal(next);
    }
    previous = 0;
    for (const e of headerEdits) {
      copy(16 + previous, e.at - previous); literal(e.data); previous = e.end;
    }
    copy(16 + previous, hdr.json.length - previous);
    const newPad = newDataOffset - 16 - jsonSize;
    const preserved = Math.min(hdr.padding, newPad);
    copy(16 + hdr.json.length, preserved);
    literal(Buffer.alloc(newPad - preserved));

    previous = hdr.dataOffset;
    for (const row of packed) {
      const start = hdr.dataOffset + row.offset;
      for (const edit of row.edits) {
        copy(previous, start + edit.at - previous); literal(edit.data);
        previous = start + edit.end;
      }
    }
    copy(previous, oldSize - previous);
    assert(produced === newSize, 'Delta length calculation mismatch');

    // File contents are streamed in bounded chunks. Never replace or write the
    // source. Existing destinations are rejected by exclusive creation.
    const oldDigest = hash();
    streamRange(fd, 0, oldSize, x => oldDigest.update(x));
    outFd = fs.openSync(destAsar, 'wx');
    const newDigest = hash();
    for (const op of ops) {
      const emit = x => { writeExact(outFd, x); newDigest.update(x); };
      if (op.copy) streamRange(fd, op.copy[0], op.copy[1], emit);
      else emit(Buffer.from(op.literal, 'base64'));
    }
    assert(fs.fstatSync(outFd).size === newSize, 'Staging output length mismatch');
    const current = fs.fstatSync(fd);
    assert(current.size === original.size && current.mtimeMs === original.mtimeMs &&
      current.ctimeMs === original.ctimeMs, 'Baseline changed during delta build');
    fs.fsyncSync(outFd);
    return { ops, oldSha: oldDigest.digest('hex'), newSha: newDigest.digest('hex'), oldSize, newSize };
  } finally {
    if (outFd !== undefined) fs.closeSync(outFd);
    fs.closeSync(fd);
  }
}

module.exports = { buildDelta };
