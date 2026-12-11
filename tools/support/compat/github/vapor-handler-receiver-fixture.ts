// Original Vapor CSR Rust/API codegen regression. A later change cannot
// reuse a receipt for this source, input, oracle and integration test.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";

type ReadFile = (side: "base" | "head", path: string) => Buffer | null;

export const VAPOR_HANDLER_RECEIVER_CASE = {
  id: "compiler/vapor/setup-handler-receiver-14720",
  state: "active",
  adapter: "compiler-vapor-inline-handler-render-rust-api-v1",
  targets: ["vapor-csr"],
  provenance: "https://github.com/ubugeeei-prod/vize/issues/14720",
  scope:
    "Exact development render code from the public SFC adapter; no generic SSR, native L4, or mounted runtime credit.",
  sources: [
    {
      path: "crates/vize_atelier_sfc/src/compile_script/inline/compiler/render.rs",
      beforeSha256: "12d7cb50a0aa01de2390e2d0596fecc021353309575218956b77de017061ea3e",
      afterSha256: "5a9e6a0aa43f561b6498fe4397e5796702673fc6cd532dd99ba89aa471d91c09",
    },
    {
      path: "crates/vize_atelier_sfc/src/compile_template/vapor.rs",
      beforeSha256: "f720f0ee143804b1c579a898ee2b5780fd4c431c0b36182915e30ea71361d9eb",
      afterSha256: "450241991b00dede03d003fb6ceb7a50560e555eafe9bd4519fbccfe47d67d74",
    },
    {
      path: "crates/vize_atelier_vapor/src/compile.rs",
      beforeSha256: "5f22fc547e22379f0b75121de481d376f3c2f85d9d6f8e6a6d46e09f9c80c8a2",
      afterSha256: "f7658141d7acaafd03047591d7aa67d20e720be728021344787f020dcc74105e",
    },
    {
      path: "crates/vize_atelier_vapor/src/compile/inner.rs",
      beforeSha256: "19c5cead6cfb6eb88dc06fc68af2c27e13941597bcae2dc897b904408d84762a",
      afterSha256: "237bf5fc08a7759727bce51a8b08fd7ff42068510fcf996c6d74f4219bc1b448",
    },
    {
      path: "crates/vize_atelier_vapor/src/generate/class_name.rs",
      beforeSha256: "c6b0c40c4e24726a3f48564928607a3cf54f082ffc5c6c6bff10bb27132671e2",
      afterSha256: "183cd7e57a9563ec549c85eac134cfc96545c190876ddbf911cc6596d89a0461",
    },
    {
      path: "crates/vize_atelier_vapor/src/generate/context.rs",
      beforeSha256: "bc7cebccfa878c41f02351bb609d0c0590fe19b34dcf34b6724e2d5c4dcbb3b5",
      afterSha256: "b62c2e2b0455a9d148c2bdb735731d5aca1af0960d416bc1f0831489d27c8127",
    },
    {
      path: "crates/vize_atelier_vapor/src/generate/entry.rs",
      beforeSha256: "4bd90847e10633d0bcf091c08ffb07c8093d97883a4d173c6f237eae4d1db000",
      afterSha256: "16a3fd7a7f70ca0fde16eba554d3b70d53b6121df02a858e837231073a9ac6c0",
    },
    {
      path: "crates/vize_atelier_vapor/src/generate/expression.rs",
      beforeSha256: "f805efa7f5213c8389bd6781bf21e64758d44ad52e12a49b75a6f7c36bdd5a41",
      afterSha256: "47df059d36d8b72e7d23bfb29a0aedf6cf1bdb503c3420492c9a58dbb02f8eb0",
    },
    {
      path: "crates/vize_atelier_vapor/src/generate/expression_retained.rs",
      beforeSha256: "00ffc1b2b94a020f3bc04f79b71fe5e87dcb541323db4d02004dd22f28757272",
      afterSha256: "4924f7ea5119a0b986fb32864b47344cf9a227ba0a183540fff27bd66899bcdd",
    },
  ],
  input: {
    path: "tests/_fixtures/differential/compiler/vapor-receiver-14720/Probe.vue.txt",
    sha256: "7d7c21a736fbaf7ef1712d902623352ed242f2abb38efbbd1f2bd7f0afa42500",
  },
  reference: {
    path: "tests/_fixtures/differential/compiler/vapor-receiver-14720/render.expected.txt",
    sha256: "682214d7d489b524190320836a42739bb339e736fd9dde6a3f188d2fcc37b4e7",
  },
  witness: {
    path: "crates/vize_atelier_sfc/tests/vapor_setup_handler_receiver.rs",
    sha256: "3cb5605e549f35c6faf04f55d9ef83235acb441810bd1ba3e5afa7ab30e0d087",
    package: "vize_atelier_sfc",
    target: "vapor_setup_handler_receiver",
    selector: "vapor_dev_calls_the_setup_function_with_its_setup_state_as_receiver",
  },
} as const;

function pinned(read: ReadFile, side: "base" | "head", path: string, expected: string): void {
  const bytes = read(side, path);
  assert(
    bytes !== null && createHash("sha256").update(bytes).digest("hex") === expected,
    `missing/stale Vapor handler receiver ${side} evidence: ${path}`,
  );
}

export function newVaporHandlerReceiverCases(
  previous: unknown,
  current: unknown,
  read: ReadFile,
  compilerPaths: readonly string[],
): string[] {
  const approved = VAPOR_HANDLER_RECEIVER_CASE;
  if (previous !== undefined) {
    assert.deepEqual(previous, [approved], "unknown historical Vapor handler receiver case");
    assert.deepEqual(current, previous, "historical Vapor handler receiver case is immutable");
    return [];
  }
  if (current === undefined) return [];
  assert.deepEqual(current, [approved], "one closed Vapor handler receiver case is required");

  for (const source of approved.sources) {
    pinned(read, "base", source.path, source.beforeSha256);
    pinned(read, "head", source.path, source.afterSha256);
  }
  pinned(read, "head", approved.input.path, approved.input.sha256);
  pinned(read, "head", approved.reference.path, approved.reference.sha256);
  pinned(read, "head", approved.witness.path, approved.witness.sha256);
  const expectedPaths: string[] = approved.sources.map((source) => source.path);
  assert.deepEqual(
    [...compilerPaths].sort(),
    expectedPaths,
    "Vapor handler receiver source closure",
  );
  return [approved.id];
}
