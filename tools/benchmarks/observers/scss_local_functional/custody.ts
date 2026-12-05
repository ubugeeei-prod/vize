import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { Commands, hash, physical, save, successful, type Image } from "./protocol.ts";

export type Pin = { path: string; sha256: string };
export async function inventory(
  commands: Commands,
  root: string,
  head: string,
  label: string,
  env: NodeJS.ProcessEnv,
) {
  const git = async (...argv: string[]) =>
    successful(
      await commands.run(
        `${label}-git-${++index}`,
        "git",
        ["--no-replace-objects", ...argv],
        root,
        env,
        120_000,
      ),
    );
  let index = 0;
  assert.equal((await git("rev-parse", "HEAD")).toString().trim(), head);
  assert.equal((await git("status", "--porcelain", "--untracked-files=no")).length, 0);
  const tree = (await git("rev-parse", "HEAD^{tree}")).toString().trim();
  const rows = (await git("ls-tree", "-rz", "HEAD"))
    .toString()
    .split("\0")
    .filter(Boolean)
    .map((line) => {
      const match = /^(\d+) (blob|commit) ([a-f0-9]{40})\t([\s\S]+)$/.exec(line);
      assert(match);
      const [, mode, type, oid, relative] = match;
      if (mode === "160000")
        return { path: relative!, mode, type, oid, gitlinkReferenceOnly: true };
      const file = path.join(root, relative!),
        stat = fs.lstatSync(file);
      assert(mode === "120000" ? stat.isSymbolicLink() : stat.isFile() && !stat.isSymbolicLink());
      const bytes = mode === "120000" ? Buffer.from(fs.readlinkSync(file)) : physical(file);
      assert.equal(
        createHash("sha1").update(`blob ${bytes.length}\0`).update(bytes).digest("hex"),
        oid,
        relative,
      );
      return { path: relative!, mode, type, oid, bytes: bytes.length, sha256: hash(bytes) };
    });
  const receipt = { head, tree, rows };
  save(path.join(commands.out, label + ".json"), receipt);
  return receipt;
}
export function pinFiles(root: string, pins: Pin[]): void {
  for (const pin of pins)
    assert.equal(hash(physical(path.join(root, pin.path))), pin.sha256, pin.path);
}
export function payloadInventory(root: string) {
  const rows: { path: string; mode: number; sha256?: string; target?: string; bytes?: number }[] =
    [];
  function visit(directory: string): void {
    for (const entry of fs
      .readdirSync(directory, { withFileTypes: true })
      .sort((a, b) => a.name.localeCompare(b.name))) {
      const file = path.join(directory, entry.name),
        relative = path.relative(root, file),
        stat = fs.lstatSync(file);
      if (stat.isSymbolicLink()) {
        const target = fs.readlinkSync(file);
        assert(fs.realpathSync(file).startsWith(root + path.sep));
        rows.push({ path: relative, mode: stat.mode & 0o777, target });
      } else if (stat.isDirectory()) visit(file);
      else {
        const bytes = physical(file);
        rows.push({
          path: relative,
          mode: stat.mode & 0o777,
          bytes: bytes.length,
          sha256: hash(bytes),
        });
      }
    }
  }
  visit(root);
  return rows;
}
export function retainedBytes(images: Image[]): void {
  for (const image of images)
    for (const file of [image.original, image.copy]) {
      const bytes = physical(file);
      assert.equal(bytes.length, image.bytes);
      assert.equal(hash(bytes), image.sha256);
    }
}
export function sceneNames(cases: {
  comparisons: { id: string; values: unknown }[];
  edge: { id: string };
}): string[] {
  const ids = cases.comparisons.filter((row) => row.values !== null).map((row) => row.id);
  assert.equal(ids.length, 12);
  ids.push(cases.edge.id);
  assert.equal(new Set(ids).size, 13);
  return ids.flatMap((id) =>
    [false, true].flatMap((scoped) => [false, true].map((trim) => `${id}-${scoped}-${trim}.vue`)),
  );
}
export function validateScenes(
  rows: unknown,
  cases: {
    comparisons: { id: string; body: string; values: unknown }[];
    edge: { id: string; body: string };
  },
): void {
  assert(Array.isArray(rows));
  assert.equal(rows.length, 52);
  assert.deepEqual(
    rows.map((row) => row.name),
    sceneNames(cases),
  );
  const bodies = [...cases.comparisons.filter((row) => row.values !== null), cases.edge];
  for (const [index, row] of rows.entries()) {
    const scoped = index % 4 >= 2,
      trim = Boolean(index % 2),
      body = bodies[Math.floor(index / 4)]!.body;
    assert.deepEqual(
      Object.keys(row).sort(),
      ["css", "cssMap", "filename", "name", "scopedScss", "source", "stylesOnly", "trim"].sort(),
    );
    assert.equal(
      row.source,
      `<template>雪😀</template>\r\n<style lang='scss'${scoped ? " scoped" : ""}>\r\n${body}</style>`,
    );
    assert.equal(row.filename, row.name);
    assert.equal(row.trim, trim);
    assert.equal(row.stylesOnly, true);
    assert.equal(row.scopedScss, true);
    assert.equal(typeof row.css, "string");
    assert(row.cssMap && typeof row.cssMap === "object");
  }
}
