import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { readTarGz } from "../../../../support/archive/tar.ts";
import { git } from "../../../../support/release/native-runtime/authority.ts";
import { fileImage, image } from "../../../../support/release/native-runtime/custody.ts";
import { consumer, output, save, type Products } from "./common.ts";

/** Reconstructs the exact archived app source, independently of the producer checkout. */
export function reconstructConsumer(products: Products) {
  const archive = path.join(output, "source.tar.gz");
  const actualArchive = fileImage(archive);
  assert.equal(actualArchive.bytes, products.sourceArchive.bytes);
  assert.equal(actualArchive.sha256, products.sourceArchive.sha256);
  const directory = "tools/fixtures/native-runtime-consumer";
  const prefix = `source/${directory}/`;
  const expected = git(["ls-tree", "-r", "--name-only", products.source, "--", directory])
    .toString()
    .trim()
    .split("\n")
    .map((file) => file.slice(directory.length + 1))
    .sort();
  const actual: string[] = [];
  mkdirSync(consumer);
  for (const member of readTarGz(readFileSync(archive))) {
    if (!member.name.startsWith(prefix) || member.kind === "directory") continue;
    const file = member.name.slice(prefix.length);
    assert.equal(member.kind, "file");
    assert(file && !path.posix.isAbsolute(file) && !file.split("/").includes(".."));
    assert.equal(path.posix.normalize(file), file);
    assert(!actual.includes(file), "one archived consumer source member required");
    assert.deepEqual(
      image(member.data),
      image(git(["show", `${products.source}:${directory}/${file}`])),
    );
    const destination = path.join(consumer, file);
    mkdirSync(path.dirname(destination), { recursive: true });
    writeFileSync(destination, member.data, { flag: "wx", mode: member.mode & 0o777 });
    actual.push(file);
  }
  assert.deepEqual(actual.sort(), expected, "complete immutable archived consumer source required");
  save(path.join(output, "consumer-source-reconstruction.json"), {
    source: products.source,
    archive: products.sourceArchive,
    gzipCrcAndTarChecksums: true,
    files: actual,
    reconstructedOutsideCheckout: true,
  });
}
