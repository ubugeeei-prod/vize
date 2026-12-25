import type {
  FactDemands,
  FactTables,
  InterpolationPart,
  LintRule,
  MessageData,
  Messages,
  PluginLintLevel,
  PluginRecord,
  RecordFields,
  RecordKind,
  RecordToken,
  TextRange,
} from "./v2-rule.js";
import type { VizePluginEntry } from "./v2.js";

/** One document to lint. */
export interface TestDocument {
  /** The SFC source. */
  readonly code: string;
  /** Defaults to `"Test.vue"`. */
  readonly filename?: string;
}

/** A 1-based line and UTF-16 column, with its UTF-8 byte offset. */
export interface TestPosition {
  readonly line: number;
  readonly column: number;
  readonly offset: number;
}

/** One diagnostic as `vize lint` reports it. */
export interface TestDiagnostic {
  /** The public rule ID: `test/<id>` for `lintRule` and `testRule`. */
  readonly rule: string;
  readonly severity: "warn" | "error";
  /** The rendered message. */
  readonly message: string;
  readonly start: TestPosition;
  /** Exclusive. */
  readonly end: TestPosition;
  /** UTF-8 byte edits of the report's fix, or `null` without one. */
  readonly fix:
    | readonly { readonly start: number; readonly end: number; readonly text: string }[]
    | null;
}

/** The diagnostics of one document, in source order. */
export interface TestResult {
  readonly filename: string;
  readonly code: string;
  readonly diagnostics: readonly TestDiagnostic[];
}

/** The options a rule's registration accepts. */
export type RuleOptionsOf<R> = R extends { readonly options: infer O }
  ? { readonly [Key in keyof O]?: O[Key] }
  : never;
/** The messages of a rule. */
export type MessagesOf<R> = R extends { readonly messages: infer M extends Messages } ? M : never;
/** Any rule, for constraints. */
export type AnyRule = LintRule<any, any, any, any, any>;

/** A one-rule plugin entry named `test`; the rule's public ID is `test/<id>`. */
export declare function testPlugin<R extends AnyRule>(
  rule: R,
  options?: RuleOptionsOf<R>,
): VizePluginEntry;

/**
 * Lint documents with plugin entries through the host pipeline `vize lint`
 * runs, in one native request and one runtime call. Rule levels default to
 * the rules' `defaultLevel`.
 */
export declare function lintDocuments(
  entries: readonly VizePluginEntry[],
  documents: readonly TestDocument[],
  init?: { readonly levels?: Readonly<Record<string, PluginLintLevel>> },
): Promise<readonly TestResult[]>;

/** Lint documents with one rule. `level` defaults to its `defaultLevel`, or `"error"` when that is `"off"`. */
export declare function lintRule<R extends AnyRule>(
  rule: R,
  documents: readonly TestDocument[],
  init?: { readonly options?: RuleOptionsOf<R>; readonly level?: "warn" | "error" },
): Promise<readonly TestResult[]>;

/** The source after every fix that does not overlap an earlier one, like one `--fix` pass. */
export declare function applyReportFixes(result: TestResult): string;

/** A stable text rendering of results, for snapshot tests that opt in. */
export declare function formatResults(results: readonly TestResult[]): string;

/** One expected report: a declared message, its data, and optionally where. */
export type ExpectedReport<M extends Messages> = {
  [Id in keyof M & string]: { readonly messageId: Id } & MessageData<M[Id]>;
}[keyof M & string] & {
  /** Defaults to any severity. */
  readonly severity?: "warn" | "error";
  /** Defaults to the matching `«…»` range of the case, or any position without one. */
  readonly line?: number;
  readonly column?: number;
  readonly endLine?: number;
  readonly endColumn?: number;
};

/** Fields every case shares. */
export interface CaseBase<R> extends TestDocument {
  /** Defaults to the case kind and index. */
  readonly name?: string;
  /** Defaults to the spec's `options`. */
  readonly options?: RuleOptionsOf<R>;
}

/** A case that reports something. `«…»` in `code` marks each report's range, in order. */
export interface InvalidCase<R> extends CaseBase<R> {
  readonly errors: readonly ExpectedReport<MessagesOf<R>>[];
  /**
   * The source after one fix pass. `null` asserts no fix. Defaults to
   * requiring that no report carries a fix.
   */
  readonly output?: string | null;
}

/** A case the host refuses: a `[plugin/<code>]` code or a message pattern. */
export interface RefusedCase<R> extends CaseBase<R> {
  readonly refuses:
    | "capability-invalid"
    | "report-invalid"
    | "rule-failed"
    | "plan-invalid"
    | RegExp;
}

/** Every case of one rule. */
export interface RuleTests<R> {
  /** Options for every case. Defaults to the rule's defaults. */
  readonly options?: RuleOptionsOf<R>;
  /** Defaults to the rule's `defaultLevel`, or `"error"` when that is `"off"`. */
  readonly level?: "warn" | "error";
  readonly valid?: readonly (string | CaseBase<R>)[];
  readonly invalid?: readonly InvalidCase<R>[];
  readonly refused?: readonly RefusedCase<R>[];
}

/** One named case, for any test runner: `test(name, run)`. */
export interface RuleTestCase {
  readonly name: string;
  run(this: void): Promise<void>;
}

/** Named cases; all cases with the same options lint in one batch. */
export declare function testRule<R extends AnyRule>(
  rule: R,
  tests: RuleTests<R>,
): readonly RuleTestCase[];

declare const recordTree: unique symbol;
/** A record built for `runRecords`, with the records it owns. */
export interface RecordTree<K extends RecordKind = RecordKind> {
  readonly [recordTree]: K;
}

/** Build one record of `kind` with exactly its kind's fields, owning `children` in page order. */
export declare function record<K extends RecordKind>(
  kind: RecordToken<K>,
  fields: RecordFields[K],
  ...children: readonly RecordTree[]
): RecordTree<K>;

/** One report of `runRecords`, naming the built record or part. */
export type RecordReport<M extends Messages> = {
  [Id in keyof M & string]: { readonly messageId: Id } & MessageData<M[Id]>;
}[keyof M & string] & {
  readonly node: PluginRecord | InterpolationPart;
  readonly attribute?: string;
  readonly range?: TextRange;
  readonly fix?:
    | string
    | readonly {
        readonly node: PluginRecord | InterpolationPart;
        readonly attribute?: string;
        readonly range?: TextRange;
        readonly text: string;
      }[];
  readonly severity?: "warn";
};

/**
 * Run a rule's handlers over built records with the host lint runtime; only
 * template lowering is skipped. Facts are keyed by the rule's fact names.
 */
export declare function runRecords<R extends AnyRule>(
  rule: R,
  roots: readonly RecordTree[],
  init?: {
    readonly options?: RuleOptionsOf<R>;
    /** Defaults to no rows. */
    readonly facts?: R extends { readonly facts: infer F extends FactDemands }
      ? { readonly [Name in keyof F]?: FactTables<F>[Name] }
      : never;
    /** Defaults to `"Test.vue"`. */
    readonly file?: string;
  },
): Promise<readonly RecordReport<MessagesOf<R>>[]>;
