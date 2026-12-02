/*
MIT License

Copyright (c) 2023 Jixun Wu

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
*/

const zlib = require("zlib");

const SHIFTS = [1, 1, 2, 2, 2, 2, 2, 2, 1, 2, 2, 2, 2, 2, 2, 1];
const STATE_SHIFTS = [26, 20, 14, 8, 58, 52, 46, 40];
const SBOXES = [
  [14,0,4,15,13,7,1,4,2,14,15,2,11,13,8,1,3,10,10,6,6,12,12,11,5,9,9,5,0,3,7,8,4,15,1,12,14,8,8,2,13,4,6,9,2,1,11,7,15,5,12,11,9,3,7,14,3,10,10,0,5,6,0,13],
  [15,3,1,13,8,4,14,7,6,15,11,2,3,8,4,15,9,12,7,0,2,1,13,10,12,6,0,9,5,11,10,5,0,13,14,8,7,10,11,1,10,3,4,15,13,4,1,2,5,11,8,6,12,7,6,12,9,0,3,5,2,14,15,9],
  [10,13,0,7,9,0,14,9,6,3,3,4,15,6,5,10,1,2,13,8,12,5,7,14,11,12,4,11,2,15,8,1,13,1,6,10,4,13,9,0,8,6,15,9,3,8,0,7,11,4,1,15,2,14,12,3,5,11,10,5,14,2,7,12],
  [7,13,13,8,14,11,3,5,0,6,6,15,9,0,10,3,1,4,2,7,8,2,5,12,11,1,12,10,4,14,15,9,10,3,6,15,9,0,0,6,12,10,11,10,7,13,13,8,15,9,1,4,3,5,14,11,5,12,2,7,8,2,4,14],
  [2,14,12,11,4,2,1,12,7,4,10,7,11,13,6,1,8,5,5,0,3,15,15,10,13,3,0,9,14,8,9,6,4,11,2,8,1,12,11,7,10,1,13,14,7,2,8,13,15,6,9,15,12,0,5,9,6,10,3,4,0,5,14,3],
  [12,10,1,15,10,4,15,2,9,7,2,12,6,9,8,5,0,6,13,1,3,13,4,14,14,0,7,11,5,3,11,8,9,4,14,3,15,2,5,12,2,9,8,5,12,15,3,10,7,11,0,14,4,1,10,7,1,6,13,0,11,8,6,13],
  [4,13,11,0,2,11,14,7,15,4,0,9,8,1,13,10,3,14,12,3,9,5,7,12,5,2,10,15,6,8,1,6,1,6,4,11,11,13,13,8,12,1,3,4,7,10,14,7,10,9,15,5,6,0,8,15,0,14,5,2,9,3,2,12],
  [13,1,2,15,8,13,4,8,6,10,15,3,11,7,1,4,10,12,9,5,3,6,14,11,5,0,0,14,12,9,7,2,7,2,11,1,4,14,1,7,9,4,12,10,14,8,2,13,0,15,6,12,10,9,13,0,15,3,3,5,5,6,8,11],
];
const PBOX = [15,6,19,20,28,11,27,16,0,14,22,25,4,17,30,9,1,7,23,13,31,26,2,8,18,12,29,5,21,10,3,24];
const IP = [57,49,41,33,25,17,9,1,59,51,43,35,27,19,11,3,61,53,45,37,29,21,13,5,63,55,47,39,31,23,15,7,56,48,40,32,24,16,8,0,58,50,42,34,26,18,10,2,60,52,44,36,28,20,12,4,62,54,46,38,30,22,14,6];
const IP_INV = [39,7,47,15,55,23,63,31,38,6,46,14,54,22,62,30,37,5,45,13,53,21,61,29,36,4,44,12,52,20,60,28,35,3,43,11,51,19,59,27,34,2,42,10,50,18,58,26,33,1,41,9,49,17,57,25,32,0,40,8,48,16,56,24];
const KEY_PERMUTATION = [56,48,40,32,24,16,8,0,57,49,41,33,25,17,9,1,58,50,42,34,26,18,10,2,59,51,43,35,62,54,46,38,30,22,14,6,61,53,45,37,29,21,13,5,60,52,44,36,28,20,12,4,27,19,11,3];
const KEY_COMPRESSION = [13,16,10,23,0,4,2,27,14,5,20,9,22,18,11,3,25,7,15,6,26,19,12,1,45,56,35,41,51,59,34,44,55,49,37,52,48,53,43,60,38,57,50,46,54,40,33,36];
const KEY_EXPANSION = [31,0,1,2,3,4,3,4,5,6,7,8,7,8,9,10,11,12,11,12,13,14,15,16,15,16,17,18,19,20,19,20,21,22,23,24,23,24,25,26,27,28,27,28,29,30,31,0];
const MASK32 = 0xffffffffn;
const MASK64 = 0xffffffffffffffffn;
const QMC_MAGIC = Buffer.from([0x98,0x25,0xb0,0xac,0xe3,0x02,0x83,0x68,0xe8,0xfc,0x6c]);
const QMC_KEY = [
  0xc3,0x4a,0xd6,0xca,0x90,0x67,0xf7,0x52,0xd8,0xa1,0x66,0x62,0x9f,0x5b,0x09,0x00,
  0xc3,0x5e,0x95,0x23,0x9f,0x13,0x11,0x7e,0xd8,0x92,0x3f,0xbc,0x90,0xbb,0x74,0x0e,
  0xc3,0x47,0x74,0x3d,0x90,0xaa,0x3f,0x51,0xd8,0xf4,0x11,0x84,0x9f,0xde,0x95,0x1d,
  0xc3,0xc6,0x09,0xd5,0x9f,0xfa,0x66,0xf9,0xd8,0xf0,0xf7,0xa0,0x90,0xa1,0xd6,0xf3,
  0xc3,0xf3,0xd6,0xa1,0x90,0xa0,0xf7,0xf0,0xd8,0xf9,0x66,0xfa,0x9f,0xd5,0x09,0xc6,
  0xc3,0x1d,0x95,0xde,0x9f,0x84,0x11,0xf4,0xd8,0x51,0x3f,0xaa,0x90,0x3d,0x74,0x47,
  0xc3,0x0e,0x74,0xbb,0x90,0xbc,0x3f,0x92,0xd8,0x7e,0x11,0x13,0x9f,0x23,0x95,0x5e,
  0xc3,0x00,0x09,0x5b,0x9f,0x62,0x66,0xa1,0xd8,0x52,0xf7,0x67,0x90,0xca,0xd6,0x4a,
];

const bit = (index) => 1n << BigInt(index < 32 ? 31 - index : 95 - index);
const join = (hi, lo) => ((hi & MASK32) << 32n) | (lo & MASK32);

function map64(value, table) {
  const middle = table.length / 2;
  let low = 0n;
  let high = 0n;
  for (let i = 0; i < middle; i++) {
    if (value & bit(table[i])) low |= bit(i);
    if (value & bit(table[i + middle])) high |= bit(i);
  }
  return join(high, low);
}

function map32(value, table) {
  let result = 0n;
  for (let i = 0; i < table.length; i++) if (value & bit(table[i])) result |= bit(i);
  return result & MASK32;
}

function subkeys(key, encrypt) {
  const value = map64(key.readBigUInt64LE(), KEY_PERMUTATION);
  let c = value & MASK32;
  let d = (value >> 32n) & MASK32;
  const result = [];
  for (let i = 0; i < SHIFTS.length; i++) {
    const shift = BigInt(SHIFTS[i]);
    const right = BigInt(28 - SHIFTS[i]);
    c = ((c << shift) | ((c >> right) & 0xfffffff0n)) & MASK32;
    d = ((d << shift) | ((d >> right) & 0xfffffff0n)) & MASK32;
    result[encrypt ? i : SHIFTS.length - 1 - i] = map64(join(d, c), KEY_COMPRESSION);
  }
  return result;
}

function transformBlock(value, keys) {
  let state = map64(value, IP);
  for (const key of keys) {
    const high = (state >> 32n) & MASK32;
    const low = state & MASK32;
    const expanded = map64(join(high, high), KEY_EXPANSION) ^ key;
    let substituted = 0n;
    for (let i = 0; i < STATE_SHIFTS.length; i++) {
      const index = Number((expanded >> BigInt(STATE_SHIFTS[i])) & 0x3fn);
      substituted = ((substituted << 4n) | BigInt(SBOXES[i][index])) & MASK32;
    }
    state = join(map32(substituted, PBOX) ^ low, high);
  }
  state = ((state >> 32n) | (state << 32n)) & MASK64;
  return map64(state, IP_INV);
}

function transformDesBlocks(data, key, encrypt) {
  if (!Buffer.isBuffer(data) || !Buffer.isBuffer(key) || data.length % 8 || key.length !== 8) {
    throw new Error("Некорректный DES-блок QQ Music");
  }
  const keys = subkeys(key, encrypt);
  for (let i = 0; i < data.length; i += 8) {
    const value = transformBlock(data.readBigUInt64LE(i), keys);
    data.writeBigUInt64LE(value, i);
  }
  return data;
}

function decodeQrc(hex) {
  if (typeof hex !== "string" || !hex.length || hex.length % 16 || !/^[0-9a-f]+$/i.test(hex)) {
    throw new Error("QQ Music вернул некорректный QRC");
  }
  let data = Buffer.from(hex, "hex");
  if (data.subarray(0, QMC_MAGIC.length).equals(QMC_MAGIC)) {
    for (let i = 0; i < data.length; i++) data[i] ^= QMC_KEY[(i > 0x7fff ? i % 0x7fff : i) & 0x7f];
    data = data.subarray(QMC_MAGIC.length);
  }
  transformDesBlocks(data, Buffer.from("!@#)(NHL"), false);
  transformDesBlocks(data, Buffer.from("123ZXC!@"), true);
  transformDesBlocks(data, Buffer.from("!@#)(*$%"), false);
  return zlib.inflateSync(data).toString("utf8");
}

module.exports = { decodeQrc, transformDesBlocks };
