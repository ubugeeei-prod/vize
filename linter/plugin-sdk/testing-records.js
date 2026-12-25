// Unit tests for handlers and fragments: run a rule over hand-built records
// with the host's own lint runtime, skipping only template lowering. Records
// are typed exactly like the host's; reports come back naming them.
import { hostTools, testPlugin } from "./testing.js";

const TREE = Symbol("vize.plugin.record-tree");

/** One record of `kind` with its fields, and the records it owns, in page order. */
export function record(kind, fields, ...children) {
  if (typeof kind?.kind !== "string") throw new TypeError("record needs a record token");
  return { [TREE]: true, kind: kind.kind, fields, children };
}

/**
 * Run `rule` over `roots` (from `record`) with the host lint runtime. Facts
 * are given by the rule's local fact names. Resolves to its reports, whose
 * `node` is the built record and `part` the reported interpolation part.
 */
export async function runRecords(rule, roots, { options, facts = {}, file = "Test.vue" } = {}) {
  const tools = await hostTools();
  const nodes = [];
  const parents = [];
  const visit = (tree, parent) => {
    if (tree?.[TREE] !== true) throw new TypeError("runRecords needs records built by record()");
    const id = nodes.length;
    const node = {
      id,
      ...(parent === -1 ? {} : { parent }),
      kind: tree.kind,
      ...structuredClone(tree.fields),
    };
    nodes.push(node);
    parents.push(parent);
    for (const child of tree.children) visit(child, id);
  };
  for (const root of roots) visit(root, -1);
  const tables = {};
  for (const [name, table] of Object.entries(facts)) {
    const token = rule.facts[name];
    if (token === undefined) throw new TypeError(`runRecords: the rule does not demand ${name}`);
    tables[token.group] = [...table];
  }
  const resolved = tools.resolvePluginPlan([testPlugin(rule, options)], {
    runtime: globalThis.Bun ? "bun" : "node",
  });
  const visited = nodes.filter((node) => rule.kinds.includes(node.kind));
  // As in `vize lint`, a document without a visited record never reaches the rule.
  if (visited.length === 0) return [];
  const batch = JSON.stringify({
    schema: 1,
    plugin: "test",
    file,
    parents,
    nodes: visited,
    facts: tables,
  });
  const response = tools.runPluginLintJobs(resolved, {
    digest: resolved.digest,
    jobs: [
      {
        plugin: "test",
        capability: "lint.rule",
        key: `test/${rule.id}`,
        documents: [{ file, batch }],
      },
    ],
  });
  return response.jobs[0].documents[0].reports.map((report) => {
    const node = nodes[report.node];
    const target = (wire) => ({
      ...(wire.part === undefined
        ? { node: nodes[wire.node] }
        : { node: nodes[wire.node].parts[wire.part] }),
      ...(wire.attribute === undefined ? {} : { attribute: wire.attribute }),
      ...(wire.range === undefined ? {} : { range: wire.range }),
    });
    return {
      messageId: report.messageId,
      ...(report.data === undefined ? {} : { data: report.data }),
      ...target({ ...report, node: node.id }),
      ...(report.fix === undefined ? {} : { fix: report.fix }),
      ...(report.edits === undefined
        ? {}
        : { fix: report.edits.map((edit) => ({ ...target(edit), text: edit.text })) }),
      ...(report.severity === undefined ? {} : { severity: report.severity }),
    };
  });
}
