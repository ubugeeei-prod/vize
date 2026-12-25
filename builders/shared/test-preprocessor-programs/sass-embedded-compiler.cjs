// Test-only stand-in for the Dart Sass `--embedded` compiler. It speaks the
// part of the embedded protocol a string compile uses and compiles with the
// Sass stand-in installed beside it.
"use strict";

const path = require("node:path");

const sass = require(path.join(__dirname, "index.cjs"));

function varint(value) {
  const bytes = [];
  while (value > 0x7f) {
    bytes.push((value & 0x7f) | 0x80);
    value = Math.floor(value / 128);
  }
  bytes.push(value);
  return Buffer.from(bytes);
}

const bytesField = (field, payload) =>
  Buffer.concat([varint((field << 3) | 2), varint(payload.length), payload]);
const varintField = (field, value) => Buffer.concat([varint(field << 3), varint(value)]);

function readVarint(buffer, offset) {
  let value = 0;
  let scale = 1;
  let byte;
  do {
    if (offset >= buffer.length) return null;
    byte = buffer[offset++];
    value += (byte & 0x7f) * scale;
    scale *= 128;
  } while (byte & 0x80);
  return [value, offset];
}

function fields(buffer) {
  const out = new Map();
  let offset = 0;
  while (offset < buffer.length) {
    const [key, next] = readVarint(buffer, offset);
    let value;
    if ((key & 7) === 0) {
      [value, offset] = readVarint(buffer, next);
    } else {
      const [length, start] = readVarint(buffer, next);
      value = buffer.subarray(start, start + length);
      offset = start + length;
    }
    out.set(key >>> 3, [...(out.get(key >>> 3) ?? []), value]);
  }
  return out;
}

const field = (message, number) => message.get(number)?.[0];

function respond(request) {
  const input = fields(field(request, 2));
  const options = {
    syntax: field(input, 3) === 1 ? "indented" : "scss",
    url: new URL(field(input, 2).toString("utf8")),
  };
  try {
    const { css } = sass.compileString(field(input, 1).toString("utf8"), options);
    return bytesField(2, bytesField(1, Buffer.from(css)));
  } catch (error) {
    const start = Buffer.concat([
      varintField(2, error.span.start.line),
      varintField(3, error.span.start.column),
    ]);
    return bytesField(
      3,
      Buffer.concat([
        bytesField(1, Buffer.from(error.sassMessage)),
        bytesField(2, bytesField(2, start)),
      ]),
    );
  }
}

let pending = Buffer.alloc(0);
process.stdin.on("data", (chunk) => {
  pending = Buffer.concat([pending, chunk]);
  for (;;) {
    const length = readVarint(pending, 0);
    if (length === null || pending.length < length[1] + length[0]) return;
    const packet = pending.subarray(length[1], length[1] + length[0]);
    pending = pending.subarray(length[1] + length[0]);
    const [id, body] = readVarint(packet, 0);
    const response = respond(fields(field(fields(packet.subarray(body)), 2)));
    const outbound = Buffer.concat([varint(id), bytesField(2, response)]);
    process.stdout.write(Buffer.concat([varint(outbound.length), outbound]));
  }
});
