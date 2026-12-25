// Region-only Rust consumers have no authored-language CLI adapter. These
// registrations pin their actual input and required Rust regression tests.
// Registration is not execution evidence or whole-product native acceptance.
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { rustPackageDirectory } from "../../repository-layout.ts";
import { roleFolderPath } from "../../role-move-source.ts";

const checkout = fileURLToPath(new URL("../../../../", import.meta.url));
// A record made before the role folders names a package by its old crate name.
const packageDirectory = (name: string): string =>
  rustPackageDirectory(checkout, name) ?? roleFolderPath(`crates/${name}`);

type ReadFile = (side: "base" | "head", path: string) => Buffer | null;
interface Registration {
  id: string;
  state: "active";
  adapter: "l2-region-consumer-v1";
  fixture: { path: string; sha256: string };
  sources: { path: string; before: string | null; after: string }[];
  tests: { package: string; target: "lib"; selector: string; source: string; sha256: string }[];
}

// A later source change cannot reuse a receipt from this correction. Each
// digest identifies the complete reviewed input/source/test closure.
export const levelConsumerDigests: Readonly<Record<string, string>> = {
  compiler: "5d207bdff1888e0598097a13ef42b3e80fca5d1c0b13134615db3766b622736c",
  linter: "cb961f41b066d5c09012a7be1a766dd082a9b8dd9d0cf1c932ad79e03c44dd11",
  typechecker: "b2e4c6e8dc216b29021feb3bef5b93f75fced3960fe1f302c987fa797f505db7",
};

const hash = (bytes: Buffer | string) => createHash("sha256").update(bytes).digest("hex");
const require = (condition: unknown, message: string): void => {
  if (!condition) throw new Error(`invalid level consumer fixture: ${message}`);
};

function pinned(read: ReadFile, side: "base" | "head", path: string, expected: string) {
  const bytes = read(side, path);
  require(bytes !== null && hash(bytes) === expected, `${side} source/input identity: ${path}`);
  return bytes!.toString("utf8");
}

export function newLevelConsumerCases(
  product: string,
  previous: unknown,
  current: unknown,
  read: ReadFile,
): { ids: string[]; sources: Set<string> } {
  const result = { ids: [] as string[], sources: new Set<string>() };
  if (previous === undefined && current === undefined) return result;
  require(Array.isArray(current) && current.length === 1, "one registered case is required");
  require(previous === undefined ||
    (Array.isArray(previous) && previous.length === 1), "historical cases must be retained");
  const rows = current as Registration[];
  const row = rows[0]!;
  require(hash(JSON.stringify(row)) ===
    levelConsumerDigests[product], "unregistered input/source/test closure");
  if (previous !== undefined) {
    require(JSON.stringify(previous) ===
      JSON.stringify(current), "historical registration changed");
    return result;
  }
  pinned(read, "head", row.fixture.path, row.fixture.sha256);
  for (const source of row.sources) {
    if (source.before === null) {
      require(read("base", source.path) === null, `unexpected baseline source: ${source.path}`);
    } else {
      pinned(read, "base", source.path, source.before);
    }
    pinned(read, "head", source.path, source.after);
    result.sources.add(source.path);
  }
  for (const test of row.tests) {
    const text = pinned(read, "head", test.source, test.sha256);
    const name = test.selector.split("::").at(-1)!;
    require(text.includes(`fn ${name}(`) &&
      text.includes("#[test]"), `missing Rust test: ${test.selector}`);
    require(text.includes(
      row.fixture.path.replace("tests/", "/../../tests/"),
    ), `test does not consume the pinned input: ${test.selector}`);
    require(read("head", `${packageDirectory(test.package)}/Cargo.toml`) !==
      null, `missing test package: ${test.package}`);
  }
  result.ids.push(row.id);
  return result;
}
