import { execFileSync } from "node:child_process";
import {
  type AllowlistEntry,
  key,
  requireEvidence,
  validateAllowlist,
} from "./level-dependency-policy.ts";

export interface ProductAllowlist {
  readonly schema: "vize.product-dependency-allowlist";
  readonly version: 1;
  readonly baselineRevision: string;
  readonly root: string;
  readonly entries: readonly AllowlistEntry[];
}

export const initialGlyphProductAllowlist: ProductAllowlist = {
  schema: "vize.product-dependency-allowlist",
  version: 1,
  baselineRevision: "d9bab8d2708f66e53606b5ad29e42f2a471de51d",
  root: "vize_formatter",
  entries: [
    {
      from: "vize_formatter",
      to: "vize_compiler_sfc",
      rename: null,
      target: null,
      optional: false,
      workspace: true,
      roots: ["vize_formatter"],
      issue: 6851,
      reason: "Remove Glyph's legacy SFC compiler dependency after its L1 formatting route lands.",
    },
  ],
};

export const initialPatinaProductAllowlist: ProductAllowlist = {
  schema: "vize.product-dependency-allowlist",
  version: 1,
  baselineRevision: "b7515d2e7ccc8589eb6cd8366a21c515c0656f51",
  root: "vize_linter",
  entries: [
    [
      "vize_typechecker_generator",
      "vize_parser",
      "Remove Patina's inherited Canon-to-Armature path.",
    ],
    [
      "vize_typechecker_generator",
      "vize_atelier_core",
      "Remove Patina's inherited Canon-to-Atelier Core path.",
    ],
    [
      "vize_typechecker_generator",
      "vize_compiler_sfc",
      "Remove Patina's inherited Canon-to-Atelier SFC path.",
    ],
    [
      "vize_typechecker_generator",
      "vize_semantic",
      "Remove Patina's inherited Canon-to-Croquis path.",
    ],
    ["vize_typechecker_generator", "vize_ast", "Remove Patina's inherited Canon-to-Relief path."],
    ["vize_linter", "vize_parser", "Remove Patina's direct legacy Armature dependency."],
    ["vize_linter", "vize_compiler_jsx", "Remove Patina's direct legacy Atelier JSX dependency."],
    ["vize_linter", "vize_compiler_sfc", "Remove Patina's direct legacy Atelier SFC dependency."],
    ["vize_linter", "vize_semantic", "Remove Patina's direct legacy Croquis dependency."],
    ["vize_linter", "vize_ast", "Remove Patina's direct legacy Relief dependency."],
    [
      "vize_linter_rule",
      "vize_parser",
      "Remove the Patina rule API's direct legacy Armature dependency.",
    ],
    [
      "vize_linter_rule",
      "vize_compiler_jsx",
      "Remove the Patina rule API's direct legacy Atelier JSX dependency.",
    ],
    [
      "vize_linter_rule",
      "vize_compiler_sfc",
      "Remove the Patina rule API's direct legacy Atelier SFC dependency.",
    ],
    [
      "vize_linter_rule",
      "vize_semantic",
      "Remove the Patina rule API's direct legacy Croquis dependency.",
    ],
    [
      "vize_linter_rule",
      "vize_ast",
      "Remove the Patina rule API's direct legacy Relief dependency.",
    ],
    [
      "vize_linter_builtin_rules",
      "vize_parser",
      "Remove the Patina built-in rules' direct legacy Armature dependency.",
    ],
    [
      "vize_linter_builtin_rules",
      "vize_compiler_sfc",
      "Remove the Patina built-in rules' direct legacy Atelier SFC dependency.",
    ],
    [
      "vize_linter_builtin_rules",
      "vize_semantic",
      "Remove the Patina built-in rules' direct legacy Croquis dependency.",
    ],
    [
      "vize_linter_builtin_rules",
      "vize_ast",
      "Remove the Patina built-in rules' direct legacy Relief dependency.",
    ],
  ].map(([from, to, reason]) => ({
    from,
    to,
    rename: null,
    target: null,
    optional: false,
    workspace: true,
    roots: ["vize_linter"],
    issue: 6851,
    reason,
  })),
};

export const initialCanonProductAllowlist: ProductAllowlist = {
  schema: "vize.product-dependency-allowlist",
  version: 1,
  baselineRevision: "d858ffb3bd9e0bfeae7b64bb3afd577426ff2dc1",
  root: "vize_typechecker",
  entries: [
    ["vize_typechecker", "vize_parser", "Remove Canon's direct legacy Armature dependency."],
    [
      "vize_typechecker",
      "vize_atelier_core",
      "Remove Canon's direct legacy Atelier Core dependency.",
    ],
    [
      "vize_typechecker",
      "vize_compiler_jsx",
      "Remove Canon's direct legacy Atelier JSX dependency.",
    ],
    [
      "vize_typechecker",
      "vize_compiler_sfc",
      "Remove Canon's direct legacy Atelier SFC dependency.",
    ],
    ["vize_typechecker", "vize_semantic", "Remove Canon's direct legacy Croquis dependency."],
    ["vize_typechecker", "vize_ast", "Remove Canon's direct legacy Relief dependency."],
    [
      "vize_typechecker_generator",
      "vize_parser",
      "Remove Canon's Armature path through the document generator.",
    ],
    [
      "vize_typechecker_generator",
      "vize_atelier_core",
      "Remove Canon's Atelier Core path through the document generator.",
    ],
    [
      "vize_typechecker_generator",
      "vize_compiler_sfc",
      "Remove Canon's Atelier SFC path through the document generator.",
    ],
    [
      "vize_typechecker_generator",
      "vize_semantic",
      "Remove Canon's Croquis path through the document generator.",
    ],
    [
      "vize_typechecker_generator",
      "vize_ast",
      "Remove Canon's Relief path through the document generator.",
    ],
    [
      "vize_typechecker_projector",
      "vize_parser",
      "Remove Canon's Armature path through the per-file projection.",
    ],
    [
      "vize_typechecker_projector",
      "vize_atelier_core",
      "Remove Canon's Atelier Core path through the per-file projection.",
    ],
    [
      "vize_typechecker_projector",
      "vize_compiler_sfc",
      "Remove Canon's Atelier SFC path through the per-file projection.",
    ],
    [
      "vize_typechecker_projector",
      "vize_semantic",
      "Remove Canon's Croquis path through the per-file projection.",
    ],
    [
      "vize_typechecker_projector",
      "vize_ast",
      "Remove Canon's Relief path through the per-file projection.",
    ],
  ].map(([from, to, reason]) => ({
    from,
    to,
    rename: null,
    target: null,
    optional: false,
    workspace: true,
    roots: ["vize_typechecker"],
    issue: 6851,
    reason,
  })),
};

export const initialMaestroProductAllowlist: ProductAllowlist = {
  schema: "vize.product-dependency-allowlist",
  version: 1,
  baselineRevision: "d858ffb3bd9e0bfeae7b64bb3afd577426ff2dc1",
  root: "vize_language_server",
  entries: [
    ["vize_typechecker", "vize_parser", "Remove Maestro's inherited Canon-to-Armature path."],
    [
      "vize_typechecker",
      "vize_atelier_core",
      "Remove Maestro's inherited Canon-to-Atelier Core path.",
    ],
    [
      "vize_typechecker",
      "vize_compiler_jsx",
      "Remove Maestro's inherited Canon-to-Atelier JSX path.",
    ],
    [
      "vize_typechecker",
      "vize_compiler_sfc",
      "Remove Maestro's inherited Canon-to-Atelier SFC path.",
    ],
    ["vize_typechecker", "vize_semantic", "Remove Maestro's inherited Canon-to-Croquis path."],
    ["vize_typechecker", "vize_ast", "Remove Maestro's inherited Canon-to-Relief path."],
    [
      "vize_typechecker_session",
      "vize_atelier_core",
      "Remove Maestro's Atelier Core path through the checker session.",
    ],
    [
      "vize_typechecker_session",
      "vize_compiler_sfc",
      "Remove Maestro's Atelier SFC path through the checker session.",
    ],
    [
      "vize_typechecker_generator",
      "vize_parser",
      "Remove Maestro's Armature path through the document generator.",
    ],
    [
      "vize_typechecker_generator",
      "vize_atelier_core",
      "Remove Maestro's Atelier Core path through the document generator.",
    ],
    [
      "vize_typechecker_generator",
      "vize_compiler_sfc",
      "Remove Maestro's Atelier SFC path through the document generator.",
    ],
    [
      "vize_typechecker_generator",
      "vize_semantic",
      "Remove Maestro's Croquis path through the document generator.",
    ],
    [
      "vize_typechecker_generator",
      "vize_ast",
      "Remove Maestro's Relief path through the document generator.",
    ],
    [
      "vize_typechecker_projector",
      "vize_parser",
      "Remove Maestro's Armature path through the per-file projection.",
    ],
    [
      "vize_typechecker_projector",
      "vize_atelier_core",
      "Remove Maestro's Atelier Core path through the per-file projection.",
    ],
    [
      "vize_typechecker_projector",
      "vize_compiler_sfc",
      "Remove Maestro's Atelier SFC path through the per-file projection.",
    ],
    [
      "vize_typechecker_projector",
      "vize_semantic",
      "Remove Maestro's Croquis path through the per-file projection.",
    ],
    [
      "vize_typechecker_projector",
      "vize_ast",
      "Remove Maestro's Relief path through the per-file projection.",
    ],
    [
      "vize_formatter",
      "vize_compiler_sfc",
      "Remove Maestro's inherited Glyph-to-Atelier SFC path.",
    ],
    [
      "vize_incremental",
      "vize_semantic",
      "Remove Maestro's inherited Incremental-to-Croquis path.",
    ],
    ["vize_incremental", "vize_ast", "Remove Maestro's inherited Incremental-to-Relief path."],
    ["vize_language_server", "vize_parser", "Remove Maestro's direct legacy Armature dependency."],
    [
      "vize_language_server",
      "vize_compiler_jsx",
      "Remove Maestro's direct legacy Atelier JSX dependency.",
    ],
    [
      "vize_language_server",
      "vize_compiler_sfc",
      "Remove Maestro's direct legacy Atelier SFC dependency.",
    ],
    ["vize_language_server", "vize_semantic", "Remove Maestro's direct legacy Croquis dependency."],
    [
      "vize_language_server",
      "vize_semantic_project",
      "Remove Maestro's direct legacy Croquis CF dependency.",
    ],
    ["vize_language_server", "vize_ast", "Remove Maestro's direct legacy Relief dependency."],
    ["vize_gallery", "vize_semantic", "Remove Maestro's inherited Musea-to-Croquis path."],
    ["vize_linter", "vize_parser", "Remove Maestro's inherited Patina-to-Armature path."],
    ["vize_linter", "vize_compiler_jsx", "Remove Maestro's inherited Patina-to-Atelier JSX path."],
    ["vize_linter", "vize_compiler_sfc", "Remove Maestro's inherited Patina-to-Atelier SFC path."],
    ["vize_linter", "vize_semantic", "Remove Maestro's inherited Patina-to-Croquis path."],
    ["vize_linter", "vize_ast", "Remove Maestro's inherited Patina-to-Relief path."],
    [
      "vize_linter_rule",
      "vize_parser",
      "Remove Maestro's inherited Patina rule API-to-Armature path.",
    ],
    [
      "vize_linter_rule",
      "vize_compiler_jsx",
      "Remove Maestro's inherited Patina rule API-to-Atelier JSX path.",
    ],
    [
      "vize_linter_rule",
      "vize_compiler_sfc",
      "Remove Maestro's inherited Patina rule API-to-Atelier SFC path.",
    ],
    [
      "vize_linter_rule",
      "vize_semantic",
      "Remove Maestro's inherited Patina rule API-to-Croquis path.",
    ],
    ["vize_linter_rule", "vize_ast", "Remove Maestro's inherited Patina rule API-to-Relief path."],
    [
      "vize_linter_builtin_rules",
      "vize_parser",
      "Remove Maestro's inherited Patina built-in rules-to-Armature path.",
    ],
    [
      "vize_linter_builtin_rules",
      "vize_compiler_sfc",
      "Remove Maestro's inherited Patina built-in rules-to-Atelier SFC path.",
    ],
    [
      "vize_linter_builtin_rules",
      "vize_semantic",
      "Remove Maestro's inherited Patina built-in rules-to-Croquis path.",
    ],
    [
      "vize_linter_builtin_rules",
      "vize_ast",
      "Remove Maestro's inherited Patina built-in rules-to-Relief path.",
    ],
  ].map(([from, to, reason]) => ({
    from,
    to,
    rename: null,
    target: null,
    optional: false,
    workspace: true,
    roots: ["vize_language_server"],
    issue: 6851,
    reason,
  })),
};

export const productPolicies = [
  {
    path: "docs/next/plan/product-dependency-allowlists/vize_formatter.json",
    initial: initialGlyphProductAllowlist,
  },
  {
    path: "docs/next/plan/product-dependency-allowlists/vize_linter.json",
    initial: initialPatinaProductAllowlist,
  },
  {
    path: "docs/next/plan/product-dependency-allowlists/vize_typechecker.json",
    initial: initialCanonProductAllowlist,
  },
  {
    path: "docs/next/plan/product-dependency-allowlists/vize_language_server.json",
    initial: initialMaestroProductAllowlist,
  },
] as const;

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

export function validateProductAllowlist(value: unknown): ProductAllowlist {
  requireEvidence(
    isRecord(value) && value.schema === "vize.product-dependency-allowlist" && value.version === 1,
    "invalid product dependency allowlist schema",
  );
  requireEvidence(
    Object.keys(value).sort().join(",") === "baselineRevision,entries,root,schema,version",
    "unknown or missing product allowlist fields",
  );
  requireEvidence(
    typeof value.baselineRevision === "string" && /^[0-9a-f]{40}$/u.test(value.baselineRevision),
    "missing product allowlist baseline revision",
  );
  requireEvidence(
    typeof value.root === "string" &&
      /^vize_(?:linter|formatter|language_server|typechecker)$/u.test(value.root),
    "invalid protected product root",
  );
  const entries = validateAllowlist({
    schema: "vize.level-dependency-allowlist",
    version: 1,
    baselineRevision: value.baselineRevision,
    entries: value.entries,
  }).entries;
  requireEvidence(
    entries.every((entry) => entry.roots.length === 1 && entry.roots[0] === value.root),
    "product permissions must belong only to their protected root",
  );
  return {
    schema: value.schema,
    version: value.version,
    baselineRevision: value.baselineRevision,
    root: value.root,
    entries,
  };
}

export function assertProductAllowlistRatchet(current: unknown, previous: ProductAllowlist): void {
  const checked = validateProductAllowlist(current);
  requireEvidence(
    checked.baselineRevision === previous.baselineRevision && checked.root === previous.root,
    "product dependency baseline and root must stay fixed",
  );
  const prior = new Set(previous.entries.map(key));
  for (const entry of checked.entries)
    requireEvidence(
      prior.has(key(entry)),
      "product dependency allowlist may only shrink: " + key(entry),
    );
}

export function combineProductAllowlists(policies: readonly ProductAllowlist[]): {
  roots: string[];
  entries: AllowlistEntry[];
} {
  const roots = new Set<string>(),
    entries = new Map<string, AllowlistEntry>();
  for (const input of policies) {
    const policy = validateProductAllowlist(input);
    requireEvidence(!roots.has(policy.root), "duplicate product dependency root: " + policy.root);
    roots.add(policy.root);
    for (const entry of policy.entries) {
      const id = key(entry),
        current = entries.get(id);
      if (current) entries.set(id, { ...current, roots: [...current.roots, policy.root].sort() });
      else entries.set(id, { ...entry, roots: [policy.root] });
    }
  }
  return { roots: [...roots].sort(), entries: [...entries.values()] };
}

export function readBaseProductAllowlist(
  cwd: string,
  base: string | undefined,
  policyPath: string,
  initial: ProductAllowlist,
): ProductAllowlist {
  requireEvidence(
    base !== undefined && /^[0-9a-f]{40}$/u.test(base),
    "expected full product comparison base SHA",
  );
  requireEvidence(
    policyPath === `docs/next/plan/product-dependency-allowlists/${initial.root}.json`,
    "product dependency policy path does not match its root",
  );
  execFileSync("git", ["cat-file", "-e", base + "^{commit}"], { cwd, stdio: "pipe" });
  const present = execFileSync("git", ["ls-tree", "--name-only", base, "--", policyPath], {
    cwd,
    encoding: "utf8",
  }).trim();
  if (!present) return initial;
  return validateProductAllowlist(
    JSON.parse(execFileSync("git", ["show", base + ":" + policyPath], { cwd, encoding: "utf8" })),
  );
}
