import assert from "node:assert/strict";
import { constants } from "node:buffer";
import { createHash } from "node:crypto";
import { Readable } from "node:stream";
import { createGzip, gzipSync } from "node:zlib";
import test from "node:test";
import {
  evidenceTarStream,
  type EvidenceTarObservation,
} from "../tools/benchmarks/scripts/cold-evidence-tar.ts";

function header(name: string, size: number, type = "0"): Buffer {
  const b = Buffer.alloc(512);
  b.write(name);
  b.write("0000644\0", 100);
  b.write("0000000\0", 108);
  b.write("0000000\0", 116);
  b.write(size.toString(8).padStart(11, "0") + "\0", 124);
  b.write("00000000000\0", 136);
  b.fill(32, 148, 156);
  b.write(type, 156);
  b.write("ustar\0", 257);
  b.write("00", 263);
  let checksum = 0;
  for (const byte of b) checksum += byte;
  b.write(checksum.toString(8).padStart(6, "0") + "\0 ", 148);
  return b;
}
function member(name: string, body: Buffer, type = "0"): Buffer {
  return Buffer.concat([
    header(name, body.length, type),
    body,
    Buffer.alloc((512 - (body.length % 512)) % 512),
  ]);
}
const terminal = Buffer.alloc(1024);
async function read(tar: Buffer, observation: EvidenceTarObservation = {}) {
  const rows = [];
  for await (const row of evidenceTarStream(
    Readable.from([gzipSync(tar)]),
    () => true,
    1024 * 1024,
    observation,
  ))
    rows.push(row);
  return rows;
}
function pax(...values: string[]): Buffer {
  return Buffer.from(
    values
      .map((value) => {
        let size = value.length + 3;
        for (;;) {
          const text = `${size} ${value}\n`;
          if (Buffer.byteLength(text) === size) return text;
          size = Buffer.byteLength(text);
        }
      })
      .join(""),
  );
}

test("tar opt-in complete EOF preserves default first-zero behavior and valid retained payloads", async () => {
  const first = member("evidence/one", Buffer.from("first")),
    withTail = Buffer.concat([first, terminal, Buffer.alloc(512, 65)]);
  const old = await read(withTail);
  assert.equal(old.length, 1);
  assert.equal(old[0]!.data!.toString(), "first");
  await assert.rejects(read(withTail, { completeEnd: true }), /nonzero bytes after tar terminator/);
  const complete = await read(Buffer.concat([first, terminal]), { completeEnd: true });
  assert.deepEqual(complete, old);
});

test("tar chunk observation hashes a payload above V8 string capacity with bounded memory and no retained body", async () => {
  const block = Buffer.alloc(64 * 1024, 67),
    count = Math.floor(constants.MAX_STRING_LENGTH / block.length) + 2,
    size = count * block.length;
  assert(size > constants.MAX_STRING_LENGTH);
  const expected = createHash("sha256");
  for (let i = 0; i < count; i++) expected.update(block);
  async function* contents() {
    yield header("evidence/large.stdout", size);
    for (let i = 0; i < count; i++) yield block;
    yield terminal;
  }
  const source = Readable.from(contents()).pipe(createGzip());
  const actual = createHash("sha256");
  let bytes = 0,
    ends = 0,
    rows = 0;
  for await (const row of evidenceTarStream(source, () => false, 0, {
    completeEnd: true,
    onChunk(member, chunk) {
      assert.equal(member.name, "evidence/large.stdout");
      assert(chunk.length <= 64 * 1024);
      actual.update(chunk);
      bytes += chunk.length;
    },
    onEnd(member) {
      assert.equal(member.size, BigInt(size));
      ends++;
    },
  })) {
    assert.equal(row.data, null);
    rows++;
  }
  assert.equal(rows, 1);
  assert.equal(ends, 1);
  assert.equal(bytes, size);
  assert.equal(actual.digest("hex"), expected.digest("hex"));
});

test("tar complete EOF refuses truncated headers bodies padding terminators and corrupt gzip trailers", async () => {
  for (const tar of [
    Buffer.alloc(511),
    header("evidence/a", 3),
    Buffer.concat([header("evidence/a", 3), Buffer.from("abc")]),
    Buffer.concat([member("evidence/a", Buffer.from("abc")), Buffer.alloc(512)]),
  ])
    await assert.rejects(read(tar, { completeEnd: true }));
  const corrupt = gzipSync(Buffer.concat([member("evidence/a", Buffer.from("abc")), terminal]));
  corrupt[corrupt.length - 1] ^= 1;
  await assert.rejects(async () => {
    for await (const _row of evidenceTarStream(Readable.from([corrupt]), () => false, 0, {
      completeEnd: true,
    })) {
    }
  });
});

test("tar strict PAX and GNU long names retain metadata while duplicate keys and dangling extensions refuse", async () => {
  const name = "evidence/" + "n".repeat(180),
    value = Buffer.from("payload");
  for (const extension of [
    member("PaxHeader", pax(`path=${name}`), "x"),
    member("LongName", Buffer.from(name + "\0"), "L"),
  ]) {
    const rows = await read(Buffer.concat([extension, member("short", value), terminal]), {
      completeEnd: true,
    });
    assert.equal(rows[0]!.name, name);
    assert.deepEqual(rows[0]!.data, value);
    await assert.rejects(
      read(Buffer.concat([extension, terminal]), { completeEnd: true }),
      /unattached tar extension/,
    );
  }
  const duplicate = Buffer.concat([
    member("PaxHeader", pax("path=first", "path=second"), "x"),
    member("short", value),
    terminal,
  ]);
  assert.equal((await read(duplicate))[0]!.name, "second");
  await assert.rejects(read(duplicate, { completeEnd: true }), /duplicate PAX key/);
  await assert.rejects(
    read(Buffer.concat([member("LongLink", Buffer.from("target\0"), "K"), terminal]), {
      completeEnd: true,
    }),
    /unattached tar extension/,
  );
});

test("tar payload hooks propagate refusal and report empty files and directories exactly once", async () => {
  const tar = Buffer.concat([
    member("evidence/", Buffer.alloc(0), "5"),
    member("evidence/empty", Buffer.alloc(0)),
    member("evidence/full", Buffer.from("abc")),
    terminal,
  ]);
  const ends: string[] = [];
  let chunks = 0;
  await read(tar, {
    completeEnd: true,
    onChunk(_member, chunk) {
      chunks += chunk.length;
    },
    onEnd(member) {
      ends.push(member.name);
    },
  });
  assert.deepEqual(ends, ["evidence/", "evidence/empty", "evidence/full"]);
  assert.equal(chunks, 3);
  await assert.rejects(
    read(tar, {
      completeEnd: true,
      onChunk() {
        throw new Error("owned refusal");
      },
    }),
    /owned refusal/,
  );
});
