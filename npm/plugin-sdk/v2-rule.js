// Experimental plugin API v2 lint rules. A rule is plain data plus handlers:
// its visitor keys are the static record selection and its fact tokens the
// static demands, so the host plans, caches and admits it without running it.
// The handlers compile into one host callback per document. See README.md.
import { RECORD_KEYS } from "./v2-records.js";

const FACT_GROUPS = {
  templateScopes: "templateScopes",
  bindings: "bindings",
  bindingInitializers: "binding-initializers",
  undefinedRefs: "undefined-refs",
  componentUsages: "component-usages",
  reactivity: "reactivity",
  provideInject: "provide-inject",
  raceConditions: "race-conditions",
  unusedBindings: "unused-bindings",
  componentSignature: "component-signature",
  propTypes: "prop-types",
  emitTypes: "emit-types",
  slotTypes: "slot-types",
  reactivityClasses: "reactivity-classes",
  componentReferences: "component-references",
};
const LEVELS = ["off", "warn", "error"];
const FIXABLE = ["none", "safe", "unsafe"];
const FRAGMENT = Symbol.for("vize.plugin.lint-fragment");
const RULE = Symbol.for("vize.plugin.lint-rule");
const RULE_FIELDS = [
  "defaultLevel",
  "docs",
  "facts",
  "fixable",
  "id",
  "messages",
  "options",
  "run",
  "use",
  "visit",
];
const FRAGMENT_FIELDS = ["facts", "messages", "options", "visit"];
const NO_DATA = Object.freeze({});

/** Record kind tokens by namespace and visitor key. */
export const records = Object.freeze(
  Object.fromEntries(
    Object.entries(RECORD_KEYS).map(([namespace, keys]) => [
      namespace,
      Object.freeze(
        Object.fromEntries(
          Object.entries(keys).map(([key, kind]) => [
            key,
            Object.freeze({ kind, is: (node) => node?.kind === kind }),
          ]),
        ),
      ),
    ]),
  ),
);

/** Native fact group tokens. */
export const facts = Object.freeze(
  Object.fromEntries(
    Object.entries(FACT_GROUPS).map(([key, group]) => [key, Object.freeze({ group })]),
  ),
);

/** Define a reusable fragment: its messages, facts, option defaults and visitor. */
export function defineFragment(definition) {
  const where = "defineFragment";
  object(definition, where);
  known(definition, FRAGMENT_FIELDS, where);
  const { handlers, kinds } = visitor(definition.visit, where);
  return Object.freeze({
    [FRAGMENT]: true,
    messages: messages(definition.messages ?? {}, where, true),
    facts: demands(definition.facts ?? {}, where),
    options: data(definition.options ?? {}, `${where} options`),
    kinds,
    visit: handlers,
  });
}

/** Define one lint rule; its handlers compile into one host callback per document. */
export function defineRule(definition) {
  object(definition, "defineRule");
  const where = `lint rule ${typeof definition.id === "string" ? definition.id : "?"}`;
  known(definition, RULE_FIELDS, where);
  if (typeof definition.id !== "string" || !/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/.test(definition.id))
    throw new TypeError(`${where}: id must be kebab-case`);
  const used = definition.use ?? [];
  if (!Array.isArray(used) || used.some((fragment) => fragment?.[FRAGMENT] !== true))
    throw new TypeError(`${where}: use must list defineFragment results`);
  const own = visitor(definition.visit, where);
  if (definition.run !== undefined && typeof definition.run !== "function")
    throw new TypeError(`${where}: run must be a function`);
  const parts = [...used, { messages: messages(definition.messages, where, false) }];
  const rule = {
    id: definition.id,
    docs: text(definition.docs ?? "", `${where} docs`),
    defaultLevel: oneOf(definition.defaultLevel ?? "off", LEVELS, `${where} defaultLevel`),
    fixable: oneOf(definition.fixable ?? "none", FIXABLE, `${where} fixable`),
    messages: merge(
      parts.map((part) => part.messages),
      where,
      "message",
    ),
    facts: merge(
      [...used.map((part) => part.facts), demands(definition.facts ?? {}, where)],
      where,
      "fact",
    ),
    options: Object.assign(
      {},
      ...used.map((part) => part.options),
      data(definition.options ?? {}, `${where} options`),
    ),
    kinds: [...new Set([...used.flatMap((part) => part.kinds), ...own.kinds])],
  };
  if (rule.kinds.length === 0) throw new TypeError(`${where}: visit must select a record kind`);
  const visits = [...used.map((part) => part.visit), own.handlers];
  rule.run = compile(rule, visits, definition.run);
  // Handler code is part of the plan fingerprint: the compiled callback is shared code.
  const sources = visits.flatMap((handlers) =>
    handlers.flatMap(([kind, { enter, exit }]) => [kind, String(enter), String(exit)]),
  );
  if (definition.run !== undefined) sources.push(String(definition.run));
  return Object.freeze({
    [RULE]: true,
    ...rule,
    messages: Object.freeze(rule.messages),
    options: Object.freeze(rule.options),
    kinds: Object.freeze(rule.kinds),
    sources: Object.freeze(sources),
  });
}

/** The manifest data and callback `api.lint.rule` records; `options` are canonical data. */
export function lowerRule(plugin, rule, options) {
  if (rule?.[RULE] !== true)
    throw new TypeError(`${plugin}: api.lint.rule needs a defineRule result`);
  if (options !== undefined) {
    const where = `${plugin} ${rule.id} options`;
    data(options, where);
    for (const [key, value] of Object.entries(options)) {
      if (!Object.hasOwn(rule.options, key))
        throw new TypeError(`${where}: \`${key}\` is not one of the rule's options`);
      const fallback = rule.options[key];
      if (fallback !== null && value !== undefined && shape(value) !== shape(fallback))
        throw new TypeError(`${where}: \`${key}\` must be ${shape(fallback)} like its default`);
    }
  }
  return {
    data: {
      defaultLevel: rule.defaultLevel,
      demands: [...new Set(Object.values(rule.facts).map((token) => token.group))],
      docs: rule.docs,
      fixable: rule.fixable,
      id: rule.id,
      messages: { ...rule.messages },
      options: { ...rule.options, ...options },
      visit: [...rule.kinds],
    },
    run: rule.run,
    sources: rule.sources,
  };
}

function compile(rule, visits, batch) {
  const enter = Object.create(null);
  const exit = Object.create(null);
  for (const handlers of visits) {
    for (const [kind, handler] of handlers) {
      if (handler.enter) enter[kind] = chain(enter[kind], handler.enter);
      if (handler.exit) exit[kind] = chain(exit[kind], handler.exit);
    }
  }
  const exits = Object.keys(exit).length > 0;
  const templates = Object.entries(rule.messages).map(([id, template]) => [
    id,
    placeholders(template),
  ]);
  const required = new Map(templates);
  return function run(host) {
    const walk = { stopped: false, current: undefined, skipEnd: -1, ends: undefined };
    const context = createContext(host, rule, required, walk);
    const nodes = host.nodes;
    const stack = exits ? [] : undefined;
    for (let index = 0; index < nodes.length && !walk.stopped; index++) {
      const node = nodes[index];
      if (stack) {
        const ends = subtreeEnds(host, walk);
        while (stack.length > 0 && ends[stack[stack.length - 1].id] <= node.id)
          callExit(exit, stack.pop(), context);
      }
      if (node.id < walk.skipEnd) continue;
      const handler = enter[node.kind];
      if (handler !== undefined) {
        walk.current = node;
        guarded(handler(node, context), rule);
        walk.current = undefined;
      }
      if (stack && exit[node.kind] !== undefined) stack.push(node);
    }
    while (stack && stack.length > 0 && !walk.stopped) callExit(exit, stack.pop(), context);
    if (batch !== undefined) guarded(batch(context), rule);
  };
}

function callExit(exit, node, context) {
  guarded(exit[node.kind](node, context));
}

function chain(first, next) {
  if (first === undefined) return next;
  return (node, context) => {
    guarded(first(node, context));
    guarded(next(node, context));
  };
}

function guarded(result, rule) {
  if (result !== undefined)
    throw new TypeError(
      `${rule ? `${rule.id}: ` : ""}handlers return nothing; report through context.report`,
    );
  return result;
}

function createContext(host, rule, required, walk) {
  let parts;
  const tables = Object.create(null);
  const factTables = {};
  for (const [name, token] of Object.entries(rule.facts)) {
    Object.defineProperty(factTables, name, {
      enumerable: true,
      get: () => (tables[name] ??= host.facts(token.group)),
    });
  }
  const options = host.ruleOptions ?? rule.options;
  const target = (value, where) => {
    const node = value?.node;
    if (node !== null && typeof node === "object" && typeof node.kind !== "string") {
      parts ??= partOwners(host.nodes);
      const owner = parts.get(node);
      if (owner === undefined)
        throw new TypeError(
          `${rule.id}: ${where} names an interpolation part of no visited record`,
        );
      if (value.attribute !== undefined)
        throw new TypeError(`${rule.id}: ${where} cannot name an attribute of a part`);
      return { node: owner[0], part: owner[1], range: value.range };
    }
    return { node, attribute: value?.attribute, range: value?.range };
  };
  return Object.freeze({
    file: host.file,
    nodes: host.nodes,
    options,
    facts: Object.freeze(factTables),
    report(report) {
      if (report === null || typeof report !== "object")
        throw new TypeError(`${rule.id}: report needs an object`);
      const names = required.get(report.messageId);
      if (names === undefined)
        throw new TypeError(`${rule.id}: undeclared message id \`${report.messageId}\``);
      const data = report.data ?? NO_DATA;
      for (const name of names) {
        if (data === null || typeof data !== "object" || !Object.hasOwn(data, name))
          throw new TypeError(`${rule.id}: message \`${report.messageId}\` needs data \`${name}\``);
      }
      const fix = Array.isArray(report.fix)
        ? report.fix.map((edit) => ({ ...target(edit, "an edit"), text: edit?.text }))
        : report.fix;
      host.report({
        ...target(report, "a report"),
        messageId: report.messageId,
        data: report.data,
        fix,
        severity: report.severity,
      });
    },
    ancestors(node, kind) {
      if (typeof kind?.kind !== "string" || !rule.kinds.includes(kind.kind))
        throw new TypeError(
          `${rule.id}: ancestors of kind ${kind?.kind} need that kind selected in visit (\`true\` selects it without a handler)`,
        );
      return host.ancestors(node, kind.kind);
    },
    skip() {
      const current = walk.current;
      if (current === undefined) throw new TypeError(`${rule.id}: skip is only valid in a handler`);
      walk.skipEnd = Math.max(walk.skipEnd, subtreeEnds(host, walk)[current.id]);
    },
    stop() {
      walk.stopped = true;
    },
  });
}

/** Page order puts every descendant after its owner, so one reverse pass finds subtree ends. */
function subtreeEnds(host, walk) {
  if (walk.ends !== undefined) return walk.ends;
  const parents = host.parents;
  if (!Array.isArray(parents))
    throw new TypeError("exit handlers and skip need a Vize host that sends record parents");
  const ends = new Int32Array(parents.length);
  for (let id = parents.length - 1; id >= 0; id--) {
    if (ends[id] < id + 1) ends[id] = id + 1;
    const parent = parents[id];
    if (parent >= 0 && ends[parent] < ends[id]) ends[parent] = ends[id];
  }
  return (walk.ends = ends);
}

function partOwners(nodes) {
  const owners = new Map();
  for (const node of nodes) {
    if (Array.isArray(node.parts))
      node.parts.forEach((part, index) => owners.set(part, [node, index]));
  }
  return owners;
}

function visitor(visit, where) {
  object(visit, `${where} visit`);
  const handlers = [];
  const kinds = [];
  for (const [namespace, keys] of Object.entries(visit)) {
    const table = RECORD_KEYS[namespace];
    if (table === undefined)
      throw new TypeError(`${where}: unknown visitor namespace \`${namespace}\``);
    object(keys, `${where} visit.${namespace}`);
    for (const [key, handler] of Object.entries(keys)) {
      const kind = table[key];
      if (kind === undefined)
        throw new TypeError(`${where}: unknown visitor key \`${namespace}.${key}\``);
      kinds.push(kind);
      if (handler === true) continue;
      if (typeof handler === "function") handlers.push([kind, { enter: handler }]);
      else if (
        handler !== null &&
        typeof handler === "object" &&
        Object.keys(handler).every((name) => name === "enter" || name === "exit") &&
        [handler.enter, handler.exit].every((fn) => fn === undefined || typeof fn === "function")
      )
        handlers.push([kind, { enter: handler.enter, exit: handler.exit }]);
      else
        throw new TypeError(
          `${where}: visit.${namespace}.${key} must be a handler, { enter, exit } or true`,
        );
    }
  }
  return { handlers, kinds };
}

function messages(value, where, allowEmpty) {
  object(value, `${where} messages`);
  const entries = Object.entries(value);
  if (!allowEmpty && entries.length === 0)
    throw new TypeError(`${where}: messages must declare at least one message id`);
  for (const [id, template] of entries) {
    if (!/^[A-Za-z][A-Za-z0-9_-]*$/.test(id))
      throw new TypeError(`${where}: message id \`${id}\` is invalid`);
    if (typeof template !== "string" || template === "")
      throw new TypeError(`${where}: message \`${id}\` must be a non-empty string`);
  }
  return Object.freeze({ ...value });
}

function demands(value, where) {
  object(value, `${where} facts`);
  const known = new Set(Object.values(FACT_GROUPS));
  for (const [name, token] of Object.entries(value)) {
    if (!known.has(token?.group))
      throw new TypeError(`${where}: facts.${name} must be a fact token such as facts.bindings`);
  }
  return Object.freeze({ ...value });
}

function merge(tables, where, noun) {
  const merged = {};
  for (const table of tables) {
    for (const [name, value] of Object.entries(table)) {
      const previous = merged[name];
      const same =
        previous === value || (previous?.group !== undefined && previous.group === value?.group);
      if (previous !== undefined && !same)
        throw new TypeError(
          `${where}: ${noun} \`${name}\` is declared twice with different values`,
        );
      merged[name] = value;
    }
  }
  return merged;
}

/** `{name}` placeholders, read exactly like the host's renderer. */
function placeholders(template) {
  const names = [];
  let rest = template;
  for (let open = rest.indexOf("{"); open !== -1; open = rest.indexOf("{")) {
    const close = rest.indexOf("}", open + 1);
    if (close === -1) break;
    names.push(rest.slice(open + 1, close));
    rest = rest.slice(close + 1);
  }
  return names;
}

function data(value, where) {
  if (value === null || typeof value !== "object" || Array.isArray(value))
    throw new TypeError(`${where} must be an object`);
  return value;
}

function shape(value) {
  return value === null ? "null" : Array.isArray(value) ? "an array" : `a ${typeof value}`;
}

function object(value, where) {
  if (value === null || typeof value !== "object" || Array.isArray(value))
    throw new TypeError(`${where} must be an object`);
}

function known(value, fields, where) {
  for (const key of Object.keys(value)) {
    if (!fields.includes(key)) throw new TypeError(`${where}: unknown field \`${key}\``);
  }
}

function text(value, where) {
  if (typeof value !== "string") throw new TypeError(`${where} must be a string`);
  return value;
}

function oneOf(value, allowed, where) {
  if (!allowed.includes(value))
    throw new TypeError(`${where} must be one of ${allowed.join(", ")}`);
  return value;
}
