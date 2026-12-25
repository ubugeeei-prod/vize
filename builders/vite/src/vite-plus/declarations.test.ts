import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { emitDeclarations } from "./declarations.ts";
import { createOwnedScratch } from "./owned-scratch.ts";

const metadata = { config: {}, options: {} };
const killedProgram = fileURLToPath(
  new URL("./test-programs/owned-scratch-and-kill.ts", import.meta.url),
);

async function withProject(run: (project: string) => Promise<void>): Promise<void> {
  const project = fs.mkdtempSync(path.join(os.tmpdir(), "vite-plus declarations 日本語-"));
  try {
    await run(project);
  } finally {
    fs.rmSync(project, { recursive: true, force: true });
  }
}

function write(project: string, file: string, value: unknown): string {
  const target = path.join(project, file);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, typeof value === "string" ? value : JSON.stringify(value));
  return target;
}

function referencedProject(project: string) {
  return {
    root: write(project, "tsconfig.json", {
      references: [{ path: "./a" }, { path: "./b/tsconfig.json", prepend: false }],
    }),
    a: write(project, "a/tsconfig.json", { references: [{ path: "../b" }] }),
    b: write(project, "b/tsconfig.json", '{ // cycle\n "references": [{ "path": "../a" }], }'),
  };
}

void test("declaration map wrappers live in one private directory that the emit removes", async () => {
  await withProject(async (project) => {
    const { root, a, b } = referencedProject(project);
    let scratch = "";
    await emitDeclarations(
      { tsconfig: root, declarationMap: true, declarationDir: path.join(project, "out") },
      metadata,
      async (args) => {
        scratch = path.dirname(args[2]);
        const file = (index: number) => path.join(scratch, `tsconfig-${index}.json`);
        assert.deepEqual(args, [
          "--declaration",
          "--tsconfig",
          file(0),
          "--declaration-dir",
          path.join(project, "out"),
        ]);
        if (process.platform !== "win32")
          assert.deepEqual(
            [scratch, file(0)].map((entry) => fs.statSync(entry).mode & 0o777),
            [0o700, 0o600],
          );
        const compilerOptions = { declaration: true, declarationMap: true };
        assert.deepEqual(
          fs
            .readdirSync(scratch)
            .sort()
            .map((name) => JSON.parse(fs.readFileSync(path.join(scratch, name), "utf8"))),
          [
            {
              extends: root,
              compilerOptions,
              references: [{ path: file(1) }, { path: file(2), prepend: false }],
            },
            { extends: a, compilerOptions, references: [{ path: file(2) }] },
            { extends: b, compilerOptions, references: [{ path: file(1) }] },
          ],
        );
        return 0;
      },
    );
    assert.equal(fs.existsSync(scratch), false);
  });
});

void test("a failed emit and an invalid reference remove the directory too", async () => {
  await withProject(async (project) => {
    const { root } = referencedProject(project);
    let scratch = "";
    await assert.rejects(
      emitDeclarations({ tsconfig: root, declarationMap: false }, metadata, async (args) => {
        scratch = path.dirname(args[2]);
        return 130;
      }),
      { message: "Vize declaration generation failed (exit 130)" },
    );
    assert.equal(fs.existsSync(scratch), false);

    const invalid = write(project, "b/tsconfig.json", "not a config");
    const before = ownedScratches();
    await assert.rejects(
      emitDeclarations({ tsconfig: root, declarationMap: true }, metadata, async () => 0),
      { message: `Invalid TypeScript config: ${invalid}` },
    );
    assert.deepEqual(ownedScratches(), before);
  });
});

void test("an emit without the override reads the authored tsconfig and writes nothing", async () => {
  await withProject(async (project) => {
    const { root } = referencedProject(project);
    const before = ownedScratches();
    await emitDeclarations({ tsconfig: root }, metadata, async (args) => {
      assert.deepEqual(args, ["--declaration", "--tsconfig", root]);
      assert.deepEqual(ownedScratches(), before);
      return 0;
    });
  });
});

void test("a killed task's directory is removed by the next task; a live one stays", async () => {
  await withProject(async (base) => {
    const child = spawnSync(process.execPath, ["--experimental-strip-types", killedProgram, base], {
      encoding: "utf8",
    });
    assert.equal(child.signal, process.platform === "win32" ? null : "SIGKILL");
    const abandoned = child.stdout;
    assert.deepEqual(fs.readdirSync(abandoned), ["tsconfig-0.json"]);
    const host = path.basename(abandoned).split("-")[2];
    const live = path.join(base, `.vize-vp-${host}-${process.ppid}-abcdef`);
    const foreign = path.join(base, `.vize-vp-00000000-${child.pid}-abcdef`);
    const prefix = path.join(base, `.vize-vp-${host}-${child.pid}`);
    const preserved = [
      live,
      foreign,
      prefix,
      `${prefix}-backup-abcdef`,
      `${prefix}-abcde`,
      `${prefix}-abcdefg`,
      `${prefix}.0-abcdef`,
      `${prefix}-abc.de`,
    ];
    for (const directory of preserved) fs.mkdirSync(directory);
    const scratch = await createOwnedScratch(base);
    assert.deepEqual(
      fs.readdirSync(base).sort(),
      [...preserved, scratch].map((entry) => path.basename(entry)).sort(),
    );
  });
});

void test("an abandoned directory that cannot be removed never fails the task", async (t) => {
  if (process.platform === "win32" || process.getuid?.() === 0) return t.skip("needs modes");
  await withProject(async (base) => {
    const child = spawnSync(process.execPath, ["--experimental-strip-types", killedProgram, base], {
      encoding: "utf8",
    });
    const abandoned = child.stdout;
    fs.chmodSync(abandoned, 0o500);
    try {
      const scratch = await createOwnedScratch(base);
      assert.deepEqual(fs.readdirSync(abandoned), ["tsconfig-0.json"]);
      assert.deepEqual(fs.readdirSync(scratch), []);
    } finally {
      fs.chmodSync(abandoned, 0o700);
    }
  });
});

/** This process's entries: a concurrent task may own others in the same directory. */
function ownedScratches(): string[] {
  return fs
    .readdirSync(os.tmpdir())
    .filter((name) => name.startsWith(".vize-vp-") && name.split("-")[3] === String(process.pid));
}
