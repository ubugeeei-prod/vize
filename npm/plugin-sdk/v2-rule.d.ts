import type { FactGroups, TemplateScopeEntry } from "./facts.js";
import type { InterpolationPart, RecordFields, RecordKeys } from "./v2-records.js";

export type * from "./v2-records.js";

/** Canonical plugin data: JSON without non-integer numbers. */
export type PluginData =
  | null
  | boolean
  | number
  | string
  | readonly PluginData[]
  | { readonly [key: string]: PluginData | undefined };

/** Configured severity of a plugin rule. */
export type PluginLintLevel = "off" | "warn" | "error";
/** Whether a rule's fixes are safe to apply automatically. */
export type PluginLintFixable = "none" | "safe" | "unsafe";

/** Every public template record kind. */
export type RecordKind = keyof RecordFields;
/** A visitor namespace: `ui` (portable template records) or `vue` (Vue dialect records). */
export type RecordNamespace = keyof RecordKeys;

/** One immutable public template record of kind `K`. Records of every kind have their own fields. */
export type PluginRecord<K extends RecordKind = RecordKind> = K extends RecordKind
  ? {
      /** Stable within one document, in page order: a record's descendants have larger ids. */
      readonly id: number;
      readonly kind: K;
      /** The owning record's id; absent at the template root. */
      readonly parent?: number;
    } & RecordFields[K]
  : never;

/** Record kinds that carry static attributes. */
export type AttributedKind = {
  [K in RecordKind]: "attrs" extends keyof RecordFields[K] ? K : never;
}[RecordKind];
/** Record kinds whose `value` is authored text. */
export type ValuedKind = {
  [K in RecordKind]: "value" extends keyof RecordFields[K] ? K : never;
}[RecordKind];

declare const recordKind: unique symbol;
/** A typed, value-level name of one record kind (`records.ui.for`). */
export interface RecordToken<K extends RecordKind> {
  readonly kind: K;
  readonly [recordKind]?: K;
  /** Narrow any record to this kind. */
  is(node: PluginRecord): node is PluginRecord<K>;
}
/** Record kind tokens by namespace and visitor key. */
export type RecordTokens = {
  readonly [N in RecordNamespace]: {
    readonly [Key in keyof RecordKeys[N]]: RecordToken<RecordKeys[N][Key] & RecordKind>;
  };
};

declare const factValue: unique symbol;
/** A typed, value-level name of one native fact group (`facts.bindingInitializers`). */
export interface FactToken<Group extends string = string, Value = unknown> {
  readonly group: Group;
  readonly [factValue]?: Value;
}
/** Native fact group tokens. Each one maps record or binding keys to its documented values. */
export interface FactTokens {
  readonly templateScopes: FactToken<
    "templateScopes",
    ReadonlyMap<number, readonly TemplateScopeEntry[]>
  >;
  readonly bindings: FactToken<"bindings", FactGroups["bindings"]>;
  readonly bindingInitializers: FactToken<
    "binding-initializers",
    FactGroups["binding-initializers"]
  >;
  readonly undefinedRefs: FactToken<"undefined-refs", FactGroups["undefined-refs"]>;
  readonly componentUsages: FactToken<"component-usages", FactGroups["component-usages"]>;
  readonly reactivity: FactToken<"reactivity", FactGroups["reactivity"]>;
  readonly provideInject: FactToken<"provide-inject", FactGroups["provide-inject"]>;
  readonly raceConditions: FactToken<"race-conditions", FactGroups["race-conditions"]>;
  readonly unusedBindings: FactToken<"unused-bindings", FactGroups["unused-bindings"]>;
  readonly componentSignature: FactToken<"component-signature", FactGroups["component-signature"]>;
  readonly propTypes: FactToken<"prop-types", FactGroups["prop-types"]>;
  readonly emitTypes: FactToken<"emit-types", FactGroups["emit-types"]>;
  readonly slotTypes: FactToken<"slot-types", FactGroups["slot-types"]>;
  readonly reactivityClasses: FactToken<"reactivity-classes", FactGroups["reactivity-classes"]>;
  readonly componentReferences: FactToken<
    "component-references",
    FactGroups["component-references"]
  >;
}

/** Declared fact demands: local names to fact tokens. */
export type FactDemands = { readonly [name: string]: FactToken };
/** The tables of declared facts, computed once per document when first read. */
export type FactTables<F extends FactDemands> = {
  readonly [Name in keyof F]: F[Name] extends FactToken<string, infer Value> ? Value : never;
};

/** Declared messages: message IDs to templates with `{name}` placeholders. */
export type Messages = { readonly [messageId: string]: string };
/** Values a message placeholder accepts. */
export type MessageValue = string | number | boolean;
/** The placeholder names of one message template. */
export type Placeholders<Template extends string> =
  Template extends `${string}{${infer Name}}${infer Rest}` ? Name | Placeholders<Rest> : never;
/** The `data` a message needs: required exactly when its template has placeholders. */
export type MessageData<Template extends string> = string extends Template
  ? { readonly data?: { readonly [name: string]: MessageValue } }
  : [Placeholders<Template>] extends [never]
    ? { readonly data?: undefined }
    : { readonly data: { readonly [Name in Placeholders<Template>]: MessageValue } };

/** UTF-16 offsets into the target's `value`, as JavaScript string indices. */
export type TextRange = readonly [start: number, end: number];

/** A record or interpolation part a report or an edit can target. */
export type Reportable = PluginRecord | InterpolationPart;

/**
 * Where a report or an edit lands; the host owns every range.
 * - `{ node }` covers the authored span of a record or an interpolation part;
 * - `{ node, attribute }` covers one static attribute of an element, component or slot;
 * - `{ node, range }` covers part of the `value` of a record or part, which must be authored text.
 */
export type Target<N extends Reportable = Reportable> = { readonly node: N } & ([N] extends [
  PluginRecord<AttributedKind>,
]
  ? {
      /** The name of one static attribute of `node`. Defaults to the whole node. */
      readonly attribute?: string;
    }
  : { readonly attribute?: undefined }) &
  ([N] extends [PluginRecord<ValuedKind> | InterpolationPart]
    ? {
        /** A sub-range of `node.value`. Defaults to the whole node. */
        readonly range?: TextRange;
      }
    : { readonly range?: undefined });

/** One replacement over a target. Edits of one fix must not overlap. */
export type Edit =
  | {
      [K in RecordKind]: Target<PluginRecord<K>> & { readonly text: string };
    }[RecordKind]
  | (Target<InterpolationPart> & { readonly text: string });

/** A report's fix: replacement text for the reported target, or explicit edits. */
export type Fix = string | readonly Edit[];

/** One report: a target, a declared message with its data, and an optional fix. */
export type Report<
  M extends Messages,
  X extends PluginLintFixable = "none",
  N extends Reportable = Reportable,
> = Target<N> &
  {
    [Id in keyof M & string]: { readonly messageId: Id } & MessageData<M[Id]>;
  }[keyof M & string] & {
    /** Defaults to no fix. Needs `fixable: "safe"` or `"unsafe"`. */
    readonly fix?: X extends "none" ? undefined : Fix;
    /**
     * Defaults to the configured level. `"warn"` lowers an `"error"` report;
     * a report never raises its configured level.
     */
    readonly severity?: "warn";
  };

/** Read-only records, facts and reporting for one rule over one document. */
export interface RuleContext<
  M extends Messages = Messages,
  F extends FactDemands = {},
  O = PluginData,
  S extends RecordKind = RecordKind,
  X extends PluginLintFixable = PluginLintFixable,
> {
  /** The document's file name. */
  readonly file: string;
  /** The rule's options: its declared defaults with the registered options over them. */
  readonly options: O;
  /** The declared fact tables. */
  readonly facts: FactTables<F>;
  /** Report one message. */
  readonly report: <N extends Reportable>(report: Report<M, X, N>) => void;
  /** Visited ancestors of `node` of one visited kind, nearest first. */
  readonly ancestors: <K extends S>(
    node: PluginRecord,
    kind: RecordToken<K>,
  ) => IterableIterator<PluginRecord<K>>;
  /** From an `enter` handler: do not visit this record's descendants. Its `exit` still runs. */
  readonly skip: () => void;
  /** End the walk of this document. Pending `exit` handlers do not run; `run` hooks still do. */
  readonly stop: () => void;
}

/** The context of a `run` hook: every visited record of the document, in page order. */
export interface BatchContext<
  M extends Messages = Messages,
  F extends FactDemands = {},
  O = PluginData,
  S extends RecordKind = RecordKind,
  X extends PluginLintFixable = PluginLintFixable,
> extends RuleContext<M, F, O, S, X> {
  readonly nodes: readonly PluginRecord<S>[];
}

/** A handler for one record kind: called on entry, or `enter` and `exit` around its descendants. */
export type Handler<K extends RecordKind, C> =
  | ((node: PluginRecord<K>, context: C) => void)
  | {
      readonly enter?: (node: PluginRecord<K>, context: C) => void;
      readonly exit?: (node: PluginRecord<K>, context: C) => void;
    };

/** Record selection with handlers. `true` selects a kind without a handler (for `run` or `ancestors`). */
export type Visitor<C> = {
  readonly [N in RecordNamespace]?: {
    readonly [Key in keyof RecordKeys[N]]?: Handler<RecordKeys[N][Key] & RecordKind, C> | true;
  };
};

/** The record kinds a visitor selects. */
export type VisitedKinds<V> = {
  [N in keyof V & RecordNamespace]: {
    [Key in keyof V[N] & keyof RecordKeys[N]]: RecordKeys[N][Key] & RecordKind;
  }[keyof V[N] & keyof RecordKeys[N]];
}[keyof V & RecordNamespace];

/** Refuses unknown namespaces and visitor keys. */
export type KnownKeys<V> = {
  readonly [N in keyof V]: N extends RecordNamespace
    ? { readonly [Key in keyof V[N]]: Key extends keyof RecordKeys[N] ? V[N][Key] : never }
    : never;
};

/** Union-to-intersection, for merged fragment contracts. */
type Merge<U> = (U extends unknown ? (value: U) => void : never) extends (value: infer I) => void
  ? I
  : never;
type Simplify<T> = { [Key in keyof T]: T[Key] } & {};
/** Option defaults widened to their option types: `true` is a default, not the only value. */
export type Widen<T> = T extends boolean
  ? boolean
  : T extends readonly (infer Item)[]
    ? readonly Widen<Item>[]
    : T extends object
      ? { readonly [Key in keyof T]: Widen<T[Key]> }
      : T;

/** A reusable, typed piece of a rule: its own messages, facts, option defaults and visitor. */
export interface RuleFragment<
  M extends Messages = {},
  F extends FactDemands = {},
  O = {},
  S extends RecordKind = never,
> {
  /** The fragment's message templates. */
  readonly messages: M;
  /** The fragment's fact demands. */
  readonly facts: F;
  /** The fragment's option defaults. */
  readonly options: O;
  /** The fragment's handlers. */
  readonly visit: Visitor<RuleContext<M, F, O, S, PluginLintFixable>>;
  /** The record kinds the fragment visits. */
  readonly kinds: readonly S[];
}

/** Any fragment, for constraints; handler parameters make fragments invariant. */
export type AnyFragment = RuleFragment<any, any, any, any>;

type FragmentMessages<U> = U extends { readonly messages: infer M } ? M : never;
type FragmentFacts<U> = U extends { readonly facts: infer F } ? F : never;
type FragmentOptions<U> = U extends { readonly options: infer O } ? O : never;
type FragmentKinds<U> = U extends { readonly kinds: readonly (infer S)[] } ? S : never;

/** The messages a rule receives from its fragments. */
export type UsedMessages<U extends readonly AnyFragment[]> = Simplify<
  Merge<FragmentMessages<U[number]>>
>;
/** The fact demands a rule receives from its fragments. */
export type UsedFacts<U extends readonly AnyFragment[]> = Simplify<Merge<FragmentFacts<U[number]>>>;
/** The option defaults a rule receives from its fragments. */
export type UsedOptions<U extends readonly AnyFragment[]> = Simplify<
  Merge<FragmentOptions<U[number]>>
>;
/** The record kinds a rule's fragments visit. */
export type UsedKinds<U extends readonly AnyFragment[]> = FragmentKinds<U[number]>;

/** An immutable rule: plain data plus handlers. Register it with `api.lint.rule`. */
export interface LintRule<
  M extends Messages = Messages,
  F extends FactDemands = FactDemands,
  O = PluginData,
  S extends RecordKind = RecordKind,
  X extends PluginLintFixable = PluginLintFixable,
> {
  /** The rule ID within its plugin. */
  readonly id: string;
  /** Rule documentation. */
  readonly docs: string;
  /** Severity when the config does not name the rule. */
  readonly defaultLevel: PluginLintLevel;
  /** Whether reports carry fixes and whether `--fix` applies them. */
  readonly fixable: X;
  /** Every message template, own and from fragments. */
  readonly messages: M;
  /** Every fact demand, own and from fragments. */
  readonly facts: F;
  /** Every option default, own and from fragments. */
  readonly options: O;
  /** The record kinds the rule visits: its static selection. */
  readonly kinds: readonly S[];
  /** The handlers as one compiled host callback. */
  readonly run: (context: never) => void;
}

/** The context a rule's handlers receive. */
export type ContextOf<R> =
  R extends LintRule<infer M, infer F, infer O, infer S, infer X>
    ? RuleContext<M, F, O, S, X>
    : R extends RuleFragment<infer M, infer F, infer O, infer S>
      ? RuleContext<M, F, O, S>
      : never;

/** The authored definition of a fragment. */
export interface FragmentDefinition<
  M extends Messages,
  F extends FactDemands,
  O extends PluginData,
  V extends Visitor<RuleContext<M, F, Widen<O>, RecordKind, PluginLintFixable>>,
> {
  /** Defaults to `{}`. */
  readonly messages?: M;
  /** Defaults to `{}`. */
  readonly facts?: F;
  /** Option defaults; their type is the options type. Defaults to `{}`. */
  readonly options?: O;
  /** Record selection and handlers. */
  readonly visit: V & KnownKeys<V>;
}

/** The authored definition of a rule. */
export interface RuleDefinition<
  M extends Messages,
  F extends FactDemands,
  O extends PluginData,
  V extends Visitor<
    RuleContext<M & UsedMessages<U>, F & UsedFacts<U>, Widen<O> & UsedOptions<U>, RecordKind, X>
  >,
  X extends PluginLintFixable,
  U extends readonly AnyFragment[],
> {
  /** Kebab-case; the public rule ID is `<plugin name>/<id>`. */
  readonly id: string;
  /** Rule documentation, shown as diagnostic help. Defaults to `""`. */
  readonly docs?: string;
  /** Severity when the config does not name the rule. Defaults to `"off"`. */
  readonly defaultLevel?: PluginLintLevel;
  /** Whether reports may carry fixes, and whether `--fix` applies them. Defaults to `"none"`. */
  readonly fixable?: X;
  /** Message templates by ID; `{name}` placeholders take report data. */
  readonly messages: M;
  /** Fact demands: local names to fact tokens. Defaults to `{}`. */
  readonly facts?: F;
  /** Option defaults; their type is the options type. Defaults to `{}`. */
  readonly options?: O;
  /** Fragments whose messages, facts, options and handlers this rule includes, in order. Defaults to `[]`. */
  readonly use?: U;
  /** Record selection and handlers. Handlers run in page order; fragments' handlers run first. */
  readonly visit: V & KnownKeys<V>;
  /**
   * Called once per document after the walk, with every visited record.
   * Documents without a visited record are skipped. Defaults to none.
   */
  readonly run?: (
    context: BatchContext<
      M & UsedMessages<U>,
      F & UsedFacts<U>,
      Widen<O> & UsedOptions<U>,
      VisitedKinds<V> | UsedKinds<U>,
      X
    >,
  ) => void;
}

/** Record kind tokens: `records.ui.interpolation`, `records.vue.directive`, … */
export declare const records: RecordTokens;
/** Native fact tokens: `facts.bindingInitializers`, `facts.templateScopes`, … */
export declare const facts: FactTokens;

/** Define a reusable fragment of a rule. */
export declare function defineFragment<
  const V extends Visitor<RuleContext<M, F, Widen<O>, RecordKind, PluginLintFixable>>,
  const M extends Messages = {},
  F extends FactDemands = {},
  O extends PluginData = {},
>(definition: FragmentDefinition<M, F, O, V>): RuleFragment<M, F, Widen<O>, VisitedKinds<V>>;

/** Define one lint rule. Its handlers compile into one callback per document. */
export declare function defineRule<
  const M extends Messages,
  const V extends Visitor<
    RuleContext<M & UsedMessages<U>, F & UsedFacts<U>, Widen<O> & UsedOptions<U>, RecordKind, X>
  >,
  F extends FactDemands = {},
  O extends PluginData = {},
  X extends PluginLintFixable = "none",
  const U extends readonly AnyFragment[] = [],
>(
  definition: RuleDefinition<M, F, O, V, X, U>,
): LintRule<
  Simplify<M & UsedMessages<U>>,
  Simplify<F & UsedFacts<U>>,
  Simplify<Widen<O> & UsedOptions<U>>,
  VisitedKinds<V> | UsedKinds<U>,
  X
>;
