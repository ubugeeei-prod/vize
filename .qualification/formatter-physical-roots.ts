/** Physical ownership before corpus/provider creation, traversal or copying. */
import assert from "node:assert/strict";
import { lstatSync, mkdirSync, realpathSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";

function canonicalArgument(value: string) {
  assert(
    isAbsolute(value) && value === resolve(value) && !value.includes("\0"),
    "physical root must be a normalized absolute path",
  );
}
function relativeChild(root: string, owner: string) {
  canonicalArgument(root);
  canonicalArgument(owner);
  const child = relative(owner, root);
  assert(
    !isAbsolute(child) && child !== ".." && !child.startsWith(`..${sep}`),
    "physical root escapes its declared owner",
  );
  return child;
}
function actualDirectory(root: string) {
  const info = lstatSync(root);
  assert(
    info.isDirectory() && !info.isSymbolicLink(),
    "corpus/provider root and owned parents must be actual non-symlink directories",
  );
}
function missing(root: string) {
  try {
    lstatSync(root);
    return false;
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") return true;
    throw error;
  }
}

export function assertPhysicalFormatterDirectory(root: string, owner: string = dirname(root)) {
  const child = relativeChild(root, owner);
  actualDirectory(owner);
  const canonicalOwner = realpathSync(owner);
  let current = owner;
  for (const part of child ? child.split(sep) : []) {
    current = join(current, part);
    actualDirectory(current);
  }
  actualDirectory(root);
  const canonical = realpathSync(root);
  assert.equal(
    canonical,
    resolve(canonicalOwner, child),
    "physical root escaped canonical containment",
  );
  return canonical;
}

export function assertPhysicalFormatterFile(file: string, owner: string) {
  const child = relativeChild(file, owner);
  assert(child, "file must stay below its declared physical owner");
  assertPhysicalFormatterDirectory(dirname(file), owner);
  const info = lstatSync(file);
  assert(
    info.isFile() && !info.isSymbolicLink(),
    "owned input metadata must be a regular non-symlink file",
  );
  const canonical = realpathSync(file);
  assert.equal(
    canonical,
    resolve(realpathSync(owner), child),
    "file escaped canonical containment",
  );
  return canonical;
}

/** Pure preflight: detects existing/dangling links and never creates a path. */
export function assertFreshFormatterDirectory(root: string, owner: string = dirname(root)) {
  const child = relativeChild(root, owner);
  assert(child, "new directory must be a strict child of its owner");
  assertPhysicalFormatterDirectory(owner, owner);
  assert(missing(root), "fresh physical directory required; existing roots/links are refused");
  let current = owner;
  for (const part of child.split(sep).slice(0, -1)) {
    current = join(current, part);
    if (missing(current)) break;
    assertPhysicalFormatterDirectory(current, owner);
  }
}

export function createPhysicalFormatterDirectory(root: string, owner: string = dirname(root)) {
  assertFreshFormatterDirectory(root, owner);
  const child = relativeChild(root, owner);
  let current = owner;
  const parts = child.split(sep);
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i]!;
    current = join(current, part);
    if (i === parts.length - 1 || missing(current)) mkdirSync(current);
    assertPhysicalFormatterDirectory(current, owner);
  }
  return assertPhysicalFormatterDirectory(root, owner);
}
