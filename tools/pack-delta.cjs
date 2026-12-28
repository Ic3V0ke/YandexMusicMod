// Encode independently reviewed first-party delta operations. No base data is read or executed.
// Usage: node pack-delta.cjs manifest.json delta.gz
"use strict";
const fs = require("node:fs");
const zlib = require("node:zlib");
const path = require("node:path");
const assert = require("node:assert/strict");
const [srcArg, outArg, ...extra] = process.argv.slice(2);
assert(srcArg && outArg && !extra.length, "usage: node pack-delta.cjs manifest.json delta.gz");
const src = path.resolve(srcArg), out = path.resolve(outArg);
const manifest = JSON.parse(fs.readFileSync(src, "utf8"));
const variants = Array.isArray(manifest) ? manifest : manifest.versions;
assert(Array.isArray(variants) && variants.length > 0 && variants.length <= 16);
const maxArchive = 256 * 1024 * 1024, maxLiteral = 4 * 1024 * 1024;
const maxLiterals = 64 * 1024 * 1024, maxOps = 500000;
const count = n => { const b = Buffer.alloc(4); b.writeUInt32LE(n); return b; };
const i64 = n => { const b = Buffer.alloc(8); b.writeBigInt64LE(BigInt(n)); return b; };
const goodInt = n => Number.isSafeInteger(n) && n >= 0;
const sha = s => { assert(typeof s === "string" && /^[a-f0-9]{64}$/i.test(s), "invalid SHA"); return Buffer.from(s, "hex"); };
const parts = [Buffer.from("YVDEL203", "ascii"), count(variants.length)];
let literals = 0, operations = 0;
const olds = new Set(), news = [];
for (const v of variants) {
  const old = sha(v.oldSha), next = sha(v.newSha), oldHex = old.toString("hex"), nextHex = next.toString("hex");
  assert(oldHex !== nextHex && !olds.has(oldHex), "duplicate or no-op baseline");
  olds.add(oldHex); news.push(nextHex);
  assert(goodInt(v.oldSize) && v.oldSize > 0 && v.oldSize <= maxArchive);
  assert(goodInt(v.newSize) && v.newSize > 0 && v.newSize <= maxArchive);
  assert(Array.isArray(v.ops) && v.ops.length > 0);
  operations += v.ops.length;
  assert(operations <= maxOps);
  parts.push(old, next, i64(v.oldSize), i64(v.newSize), count(v.ops.length));
  let size = 0;
  for (const op of v.ops) {
    if (Array.isArray(op.copy) && op.copy.length === 2 && !Object.hasOwn(op, "literal")) {
      const [offset, len] = op.copy;
      assert(goodInt(offset) && goodInt(len) && len > 0 && offset <= v.oldSize - len, "copy outside base");
      parts.push(Buffer.from([0]), i64(offset), count(len)); size += len;
    } else {
      assert(typeof op.literal === "string" && !Object.hasOwn(op, "copy"), "invalid operation");
      const literal = Buffer.from(op.literal, "base64");
      assert(literal.toString("base64") === op.literal && literal.length > 0 && literal.length <= maxLiteral, "invalid literal");
      literals += literal.length;
      assert(literals <= maxLiterals, "literal limit");
      parts.push(Buffer.from([1]), count(literal.length), literal); size += literal.length;
    }
    assert(size <= v.newSize, "output extends beyond length");
  }
  assert(size === v.newSize, "output length mismatch");
}
for (const n of news) assert(!olds.has(n), "ambiguous old/new digest");
const payload = zlib.gzipSync(Buffer.concat(parts), { level: 9 });
fs.writeFileSync(out, payload, { flag: "wx" }); // Never replace an existing release resource.
console.log(JSON.stringify({ variants: variants.length, operations, literals, compressedBytes: payload.length }));
