// Run admitted plugin lint jobs. The native host sends every job in one
// request, so callbacks cross the process boundary once per lint run; each
// rule then runs once per document over host-owned, immutable records.
import { VizePluginPlanError, deepFreeze } from "./plugin-canonical.js";
import { callbackKey } from "./plugin-plan.js";

const LINT_CAPABILITIES = ["lint.plugin-v1", "lint.rule"];

/** Execute `request.jobs` against the plan this process resolved itself. */
export function runPluginLintJobs(resolved, request) {
  if (resolved === undefined)
    throw new VizePluginPlanError("plan-stale", "plan", "vite.config.* no longer lists plugins");
  if (request?.digest !== resolved.digest)
    throw new VizePluginPlanError(
      "plan-stale",
      "plan",
      `the lint request was planned for ${request?.digest}, but vite.config.* now resolves to ${resolved.digest}`,
    );
  return { digest: resolved.digest, jobs: request.jobs.map((job) => runJob(resolved, job)) };
}

function runJob(resolved, job) {
  const plugin = resolved.plan.plugins.find((candidate) => candidate.name === job.plugin);
  const capability = plugin?.capabilities.find(
    (candidate) => candidate.id === job.capability && candidate.key === job.key,
  );
  if (!capability || !LINT_CAPABILITIES.includes(capability.id))
    throw new VizePluginPlanError(
      "plan-stale",
      `${job.plugin} ${job.capability} ${job.key}`,
      "is not a lint capability of the resolved plan",
    );
  const run = resolved.callbacks.get(
    callbackKey(plugin.name, capability.id, capability.key, "run"),
  );
  const where = `${plugin.name} ${capability.key}`;
  const started = process.hrtime.bigint();
  const documents = job.documents.map(({ file, batch }) => {
    try {
      return {
        file,
        // v1 plugins keep their exact string-in, string-out packets.
        reports:
          capability.id === "lint.plugin-v1"
            ? run(batch)
            : runRule(
                run,
                plugin,
                capability.data,
                typeof batch === "string" ? JSON.parse(batch) : batch,
              ),
      };
    } catch (error) {
      if (error instanceof VizePluginPlanError) throw error;
      throw new VizePluginPlanError(
        "rule-failed",
        where,
        `${file}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  });
  return {
    capability: capability.id,
    documents,
    jsNs: Number(process.hrtime.bigint() - started),
    key: capability.key,
    plugin: plugin.name,
  };
}

function runRule(run, plugin, rule, batch) {
  deepFreeze(batch);
  const where = `${plugin.name}/${rule.id}`;
  const byId = new Map(batch.nodes.map((node) => [node.id, node]));
  const reports = [];
  const refuse = (message) => {
    throw new VizePluginPlanError("report-invalid", where, message);
  };
  const context = Object.freeze({
    file: batch.file,
    nodes: batch.nodes,
    parents: batch.parents,
    options: plugin.options,
    ruleOptions: rule.options,
    facts(name) {
      if (!rule.demands.includes(name)) refuse(`fact group \`${name}\` was not demanded`);
      return new Map(batch.facts[name]);
    },
    *ancestors(node, kind) {
      if (!rule.visit.includes(kind)) refuse(`ancestors of kind ${kind} need ${kind} in visit`);
      for (let id = batch.parents[node.id]; id !== undefined && id !== -1; id = batch.parents[id]) {
        const found = byId.get(id);
        if (found && found.kind === kind) yield found;
      }
    },
    report(report) {
      if (report === null || typeof report !== "object") refuse("a report needs an object");
      if (!Object.hasOwn(rule.messages, report.messageId))
        refuse(`undeclared message id \`${report.messageId}\``);
      const data = report.data ?? undefined;
      if (
        data !== undefined &&
        (data === null ||
          typeof data !== "object" ||
          Object.values(data).some(
            (value) => !["string", "number", "boolean"].includes(typeof value),
          ))
      )
        refuse("report data values must be strings, numbers or booleans");
      const fix = report.fix ?? undefined;
      if (fix !== undefined && rule.fixable === "none")
        refuse('fixes need fixable "safe" or "unsafe"');
      if (fix !== undefined && typeof fix !== "string" && !Array.isArray(fix))
        refuse("a fix is replacement text or a list of edits");
      const severity = report.severity ?? undefined;
      if (severity !== undefined && severity !== "warn")
        refuse('a report severity can only lower the configured level to "warn"');
      reports.push({
        ...(data === undefined ? {} : { data: { ...data } }),
        ...(Array.isArray(fix)
          ? {
              edits: fix.map((edit) => {
                if (edit === null || typeof edit !== "object" || typeof edit.text !== "string")
                  refuse("an edit needs a target and replacement text");
                return { ...target(edit, byId, refuse), text: edit.text };
              }),
            }
          : fix === undefined
            ? {}
            : { fix }),
        messageId: report.messageId,
        ...target(report, byId, refuse),
        ...(severity === undefined ? {} : { severity }),
      });
    },
  });
  const returned = run(context);
  if (returned !== undefined) refuse("a rule returns nothing; report through context.report");
  return reports;
}

/**
 * A report or edit target: a visited record, optionally narrowed to one
 * static attribute, one interpolation part, or a UTF-16 range of the
 * target's `value`. The native host maps it to authored bytes.
 */
function target(value, byId, refuse) {
  const node = value.node;
  if (!node || byId.get(node.id) !== node) refuse("a report needs a visited node");
  const attribute = value.attribute ?? undefined;
  const part = value.part ?? undefined;
  const range = value.range ?? undefined;
  if (
    attribute !== undefined &&
    (typeof attribute !== "string" || !node.attrs?.some(([name]) => name === attribute))
  )
    refuse("attribute must name a static attribute of the reported node");
  if (
    part !== undefined &&
    (!Number.isSafeInteger(part) ||
      part < 0 ||
      attribute !== undefined ||
      !Array.isArray(node.parts) ||
      part >= node.parts.length)
  )
    refuse("part must name a part of the reported interpolation");
  if (range !== undefined) {
    const text = part === undefined ? node.value : node.parts[part].value;
    if (
      attribute !== undefined ||
      typeof text !== "string" ||
      !Array.isArray(range) ||
      range.length !== 2 ||
      !range.every(Number.isSafeInteger) ||
      range[0] < 0 ||
      range[0] > range[1] ||
      range[1] > text.length
    )
      refuse("range must be [start, end] within the target's value");
  }
  return {
    ...(attribute === undefined ? {} : { attribute }),
    node: node.id,
    ...(part === undefined ? {} : { part }),
    ...(range === undefined ? {} : { range: [range[0], range[1]] }),
  };
}
