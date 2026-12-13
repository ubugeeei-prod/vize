/** Source-bound contracts shared by the rule catalogue generators. */
export interface RuleMetadata {
  name: string;
  category: string;
  defaultSeverity: string;
  description: string;
  fixable: boolean;
  implementationPath: string;
  metaType: string;
  /** A `css/*` rule that reads the L1 structure of every style language. */
  everyStyleLanguage?: boolean;
  presets: readonly string[];
}

export interface RulePageOptions {
  workspaceRoot: string;
  rules: readonly RuleMetadata[];
  groupedRules: ReadonlyMap<string, readonly RuleMetadata[]>;
  sortedCategories: readonly string[];
  categoryLabels: Readonly<Record<string, string>>;
}

export interface CodeExample {
  language: string;
  source: string;
}
export type JsonValue =
  | string
  | number
  | boolean
  | null
  | JsonValue[]
  | { [key: string]: JsonValue };
export interface RuleExample {
  bad: CodeExample;
  good: CodeExample;
  evidence: string;
  availability?: string;
  badDiagnostic?: string;
  companionRules?: Record<string, string>;
  reportUnusedDisableDirectives?: boolean;
  typeAware?: boolean;
  standaloneScript?: boolean;
  scope?: LocalizedText;
  /** Paragraph shown directly under the scope line. */
  scopeNote?: LocalizedText;
  /** `linter.tailwind` settings the example configuration needs. */
  tailwind?: JsonValue;
  ruleOptions?: JsonValue;
  note?: string;
  noteJa?: string;
  /** The note says how to run the linter, so it replaces the closing run line. */
  runNote?: boolean;
  eslintDifference?: Partial<Record<"en" | "ja" | "zh-CN" | "pt-BR" | "fr", string>>;
  eslintDifferenceHeading?: Partial<Record<"en" | "ja" | "zh-CN" | "pt-BR" | "fr", string>>;
  filename?: string;
  badFilename?: string;
  goodFilename?: string;
}
export type RuleExampleOptions = Omit<RuleExample, "bad" | "good" | "evidence">;
export interface LocalizedText {
  en: string;
  ja: string;
}
export type ExplanationRecord = readonly [string, string, string, string, string];
export interface RuleExplanation {
  bad: LocalizedText;
  good: LocalizedText;
}
export interface ProjectExplanation {
  badExplanation?: LocalizedText;
  goodExplanation?: LocalizedText;
}
export type ProjectFiles = Record<string, string>;
export interface ProjectExample extends ProjectExplanation {
  evidence?: string;
  shared?: ProjectFiles;
  bad: ProjectFiles;
  good: ProjectFiles;
  badGraph?: string;
  goodGraph?: string;
}
export interface ContractExample extends ProjectExample {
  note?: LocalizedText;
}
export interface ProjectRuleExample extends ProjectExample {
  severity?: string;
  note?: string;
  noteJa?: string;
}
export interface ProjectPage {
  id: string;
  text: string;
}
export interface RuleProducer {
  path: string;
  severity?: string;
}
export interface CrossRuleMetadata {
  code: string;
  name: string;
  producer: RuleProducer[];
  status: "cli" | "library" | "contract";
  severity: string;
}
