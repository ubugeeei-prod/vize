/**
 * Project lint rules layered under the generated Nuxt oxlint config.
 *
 * The artifact keeps `settings.vize.preset` at `incremental` so Nuxt-only rules
 * stay enabled. A preset from the shared project config is therefore expanded into
 * explicit rule entries instead of replacing that runtime preset.
 */
import type { NuxtLintRuleConfig, NuxtLintSeverity } from "@vizejs/nuxt-lint-config";
import type { VizeRuleConfigPreset } from "oxlint-plugin-vize";
import * as fs from "node:fs";
import * as path from "node:path";
import { importConfigModule } from "../../../../cli/npm/vize/src/config/module-runtime.mjs";
import {
  VITE_CONFIG_FILE_NAMES,
  inspectViteConfigPlugins,
  resolveViteConfigSource,
} from "../../../../cli/npm/vize/src/config/vite-runtime.mjs";

export type ProjectLintRules = Record<string, NuxtLintRuleConfig>;

export interface ProjectLintRuleEntry {
  files: string[];
  ignores?: string[];
  name?: string;
  rules: ProjectLintRules;
}

/** A Vite+ `lint.overrides` block; `files` are resolved from the Vite config directory. */
export interface ProjectOxlintOverride {
  files: string[];
  rules: ProjectLintRules;
}

export interface ProjectLintRuleSets {
  entries?: ProjectLintRuleEntry[];
  /** `vue.plugins` lint rules, run by oxlint-plugin-vize's `plugin-errors`/`plugin-warnings`. */
  pluginRules?: true;
  jsPlugins?: string[];
  vize?: ProjectLintRules;
  oxlint?: ProjectLintRules;
  oxlintOverrides?: ProjectOxlintOverride[];
  warnings?: string[];
}

export type ProjectPresetLoader = (
  preset: VizeRuleConfigPreset,
  typeAware: boolean,
) => Promise<ProjectLintRules>;

const CONFIG_PRESETS = [
  "happy-path",
  "opinionated",
  "essential",
  "incremental",
  "ecosystem",
  "nuxt",
] as const;

const RETIRED_CONFIG = /^vize\.config\.(?:pkl|[cm]?[jt]s|json)$/;
const VIZE_JS_PLUGIN_SPECIFIER = "oxlint-plugin-vize";
const CONFIG_MIGRATION =
  "vize.config.* is no longer supported; move Vue settings to vue: in vite.config.* and TypeScript settings to tsconfig.json";

type ConfigPreset = (typeof CONFIG_PRESETS)[number];

interface ProjectLinterConfig {
  preset?: ConfigPreset;
  ruleOptions: Record<string, unknown>;
  typeAware: boolean;
  rules: ProjectLintRules;
}

interface ProjectLinterEntry extends ProjectLinterConfig {
  files: string[];
  ignores?: string[];
  name?: string;
}

export async function readProjectLintRules(
  rootDir: string,
  loadPreset: ProjectPresetLoader = loadPresetRules,
): Promise<ProjectLintRules | undefined> {
  return (await readProjectLintRuleSets(rootDir, loadPreset)).vize;
}

export async function readProjectLintRuleSets(
  rootDir: string,
  loadPreset: ProjectPresetLoader = loadPresetRules,
): Promise<ProjectLintRuleSets> {
  const project = await readProjectConfig(rootDir);
  const linter = project.linter;
  const oxlint = explicitOxlintRules(project.oxlint);
  const jsPlugins = explicitOxlintJsPlugins(project.oxlint, project.oxlintConfigDir);
  const oxlintOverrides = explicitOxlintOverrides(project.oxlint, project.oxlintConfigDir);
  const warnings: string[] = [];
  let vize: ProjectLintRules | undefined;
  if (linter) {
    const presetRules =
      linter.preset && linter.preset !== "incremental"
        ? await loadPreset(linter.preset, linter.typeAware)
        : {};
    // Plugin rules take their root severity inside the plugin host, not as Oxlint rules.
    const authored = Object.fromEntries(
      Object.entries(linter.rules).filter(([id]) => !project.pluginRuleIds.has(id)),
    );
    const rules = applyRuleOptions(
      { ...presetRules, ...authored },
      linter.ruleOptions,
      warnings,
      "vue.linter",
    );
    if (Object.keys(rules).length > 0) vize = rules;
  }
  const entries = project.entries
    .map((entry, index): ProjectLintRuleEntry | undefined => {
      const scoped = Object.keys(entry.rules).find((id) => project.pluginRuleIds.has(id));
      if (scoped !== undefined) {
        throw new Error(
          `[plugin/plan-invalid] vue.entries[${String(index)}].linter: plugin rule \`${scoped}\` is configured in vue.linter.rules only`,
        );
      }
      const rules = applyRuleOptions(
        { ...entry.rules },
        entry.ruleOptions,
        warnings,
        `vue.entries[${String(index)}].linter`,
        vize,
      );
      if (Object.keys(rules).length === 0) return undefined;
      return {
        files: entry.files,
        ...(entry.ignores ? { ignores: entry.ignores } : {}),
        ...(entry.name ? { name: entry.name } : {}),
        rules,
      };
    })
    .filter((entry): entry is ProjectLintRuleEntry => entry !== undefined);
  return {
    ...(entries.length > 0 ? { entries } : {}),
    ...(jsPlugins.length > 0 ? { jsPlugins } : {}),
    ...(project.pluginLint ? { pluginRules: true as const } : {}),
    ...(vize ? { vize } : {}),
    ...(Object.keys(oxlint).length > 0 ? { oxlint } : {}),
    ...(oxlintOverrides.length > 0 ? { oxlintOverrides } : {}),
    ...(warnings.length > 0 ? { warnings } : {}),
  };
}

interface ProjectConfig {
  entries: ProjectLinterEntry[];
  /** Public IDs of every `vue.plugins` lint rule. */
  pluginRuleIds: ReadonlySet<string>;
  /** Whether `vue.plugins` adds lint work: plugin rules or declared directives. */
  pluginLint: boolean;
  linter?: ProjectLinterConfig;
  oxlint?: unknown;
  oxlintConfigDir?: string;
}

async function readProjectConfig(rootDir: string): Promise<ProjectConfig> {
  const loaded = await loadProjectViteConfigSource(rootDir);
  if (!loaded) return { entries: [], pluginRuleIds: new Set(), pluginLint: false };
  const parsed = loaded.source;
  const rawVue = parsed.vue && typeof parsed.vue === "object" ? parsed.vue : undefined;
  const { pluginRuleIds, pluginLint } = hasPluginEntries(rawVue)
    ? await lintPluginPlan(loaded.exported)
    : { pluginRuleIds: new Set<string>(), pluginLint: false };
  const rawLinter = rawVue && "linter" in rawVue ? projectLinter(rawVue.linter) : undefined;
  const entries = rawVue && "entries" in rawVue ? projectEntries(rawVue.entries) : [];
  return {
    entries,
    pluginRuleIds,
    pluginLint,
    linter: rawLinter,
    oxlint: parsed.lint,
    oxlintConfigDir: loaded.configDir,
  };
}

function hasPluginEntries(vue: object | undefined): boolean {
  const plugins = vue && "plugins" in vue ? vue.plugins : undefined;
  if (plugins === undefined) return false;
  return !(Array.isArray(plugins) && plugins.every((entry) => entry === false || entry == null));
}

// oxlint-plugin-vize hosts the lint capabilities. A capability that lint does not
// implement, or that another product consuming it does not implement yet, fails
// closed, as it does in `vize lint`.
async function lintPluginPlan(
  exported: unknown,
): Promise<{ pluginRuleIds: ReadonlySet<string>; pluginLint: boolean }> {
  const inspection = await inspectViteConfigPlugins(exported, {
    command: "lint",
    mode: "development",
  });
  const lint = inspection.admission.lint;
  const refused = lint?.refused[0];
  if (refused) {
    throw new Error(
      `[plugin/capability-unadmitted] ${refused.plugin}: lint does not implement ${refused.capability} \`${refused.key}\` yet`,
    );
  }
  for (const plugin of inspection.plugins) {
    for (const capability of plugin.capabilities) {
      const missing = Object.entries(inspection.admission)
        .filter(([, admission]) =>
          admission.refused.some(
            (entry) =>
              entry.plugin === plugin.name &&
              entry.capability === capability.id &&
              entry.key === capability.key,
          ),
        )
        .map(([product]) => product);
      if (missing.length > 0) {
        throw new Error(
          `[plugin/capability-unadmitted] ${plugin.name}: ${capability.id} \`${capability.key}\` is not implemented by ${missing.join(", ")} yet; run \`vize plugin inspect\` for the plan`,
        );
      }
    }
  }
  const ids = new Set<string>();
  for (const plugin of inspection.plugins) {
    for (const capability of plugin.capabilities) {
      if (capability.id === "lint.rule") ids.add(capability.key);
      if (capability.id === "lint.plugin-v1") {
        const listed = (capability.data as { rules?: unknown }).rules;
        for (const rule of Array.isArray(listed) ? listed : []) {
          if (typeof rule === "string") ids.add(`${plugin.name}/${rule}`);
        }
      }
    }
  }
  return { pluginRuleIds: ids, pluginLint: lint?.status === "ready" };
}

function projectLinter(value: unknown): ProjectLinterConfig | undefined {
  if (!value || typeof value !== "object") return undefined;
  const raw = value as {
    preset?: unknown;
    ruleOptions?: unknown;
    rules?: unknown;
    typeAware?: unknown;
  };
  return {
    preset: isConfigPreset(raw.preset) ? raw.preset : undefined,
    ruleOptions: explicitRuleOptions(raw.ruleOptions),
    typeAware: raw.typeAware === true,
    rules: explicitRules(raw.rules),
  };
}

function projectEntries(value: unknown): ProjectLinterEntry[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((candidate) => {
    if (!candidate || typeof candidate !== "object") return [];
    const raw = candidate as {
      basePath?: unknown;
      files?: unknown;
      ignores?: unknown;
      linter?: unknown;
      name?: unknown;
    };
    const linter = projectLinter(raw.linter);
    const files = scopedGlobs(raw.files, raw.basePath);
    if (!linter || files.length === 0) return [];
    const ignores = scopedGlobs(raw.ignores, raw.basePath);
    return [
      {
        ...linter,
        files,
        ...(ignores.length > 0 ? { ignores } : {}),
        ...(typeof raw.name === "string" && raw.name ? { name: raw.name } : {}),
      },
    ];
  });
}

function scopedGlobs(value: unknown, basePath: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const base = typeof basePath === "string" && basePath ? basePath : undefined;
  return value.flatMap((glob) => {
    if (typeof glob !== "string" || !glob) return [];
    return [base && !path.isAbsolute(glob) ? path.join(base, glob) : glob];
  });
}

async function loadProjectViteConfigSource(
  rootDir: string,
): Promise<{ configDir: string; exported: unknown; source: Record<string, unknown> } | null> {
  let directory = path.resolve(rootDir);
  while (true) {
    for (const name of VITE_CONFIG_FILE_NAMES) {
      const filePath = path.join(directory, name);
      if (!fs.existsSync(filePath)) continue;
      const module = await importConfigModule(filePath);
      if (module === null) throw new Error("Unable to load Vite configuration at " + filePath);
      return {
        configDir: directory,
        exported: module.default ?? module,
        source: await resolveViteConfigSource(module.default ?? module, {
          command: "lint",
          mode: "development",
        }),
      };
    }
    if (
      fs.existsSync(directory) &&
      fs.readdirSync(directory).some((name) => RETIRED_CONFIG.test(name))
    ) {
      throw new Error(CONFIG_MIGRATION);
    }
    if (
      ["package.json", "tsconfig.json", "jsconfig.json"].some((name) =>
        fs.existsSync(path.join(directory, name)),
      )
    ) {
      return null;
    }
    const parent = path.dirname(directory);
    if (parent === directory) return null;
    directory = parent;
  }
}

const OXLINT_SEVERITIES = new Map<unknown, NuxtLintSeverity>([
  ["off", "off"],
  ["allow", "off"],
  [0, "off"],
  ["warn", "warn"],
  [1, "warn"],
  ["error", "error"],
  ["deny", "error"],
  [2, "error"],
]);

function explicitOxlintRules(value: unknown): ProjectLintRules {
  if (!value || typeof value !== "object") return {};
  return oxlintRules("rules" in value ? (value as { rules?: unknown }).rules : undefined);
}

/** Oxlint's `severity` and `[severity, ...options]` forms, with severity aliases normalized. */
function oxlintRules(value: unknown): ProjectLintRules {
  if (!value || typeof value !== "object") return {};
  const result: ProjectLintRules = {};
  for (const [id, config] of Object.entries(value)) {
    const severity = OXLINT_SEVERITIES.get(Array.isArray(config) ? config[0] : config);
    if (!severity) continue;
    result[id] = Array.isArray(config) ? [severity, ...config.slice(1)] : severity;
  }
  return result;
}

function explicitOxlintOverrides(
  value: unknown,
  configDir: string | undefined,
): ProjectOxlintOverride[] {
  if (!value || typeof value !== "object" || !configDir) return [];
  const overrides = "overrides" in value ? (value as { overrides?: unknown }).overrides : undefined;
  if (!Array.isArray(overrides)) return [];
  return overrides.flatMap((candidate) => {
    if (!candidate || typeof candidate !== "object") return [];
    const raw = candidate as { files?: unknown; rules?: unknown };
    const files = Array.isArray(raw.files)
      ? raw.files.flatMap((glob) => {
          if (typeof glob !== "string" || !glob) return [];
          // Oxlint matches override globs from the config file's directory.
          const negated = glob.startsWith("!");
          const resolved = path.resolve(configDir, negated ? glob.slice(1) : glob);
          return [negated ? `!${resolved}` : resolved];
        })
      : [];
    const rules = oxlintRules(raw.rules);
    return files.length > 0 && Object.keys(rules).length > 0 ? [{ files, rules }] : [];
  });
}

function explicitOxlintJsPlugins(value: unknown, configDir: string | undefined): string[] {
  if (!value || typeof value !== "object") return [];
  const jsPlugins = "jsPlugins" in value ? (value as { jsPlugins?: unknown }).jsPlugins : undefined;
  if (!Array.isArray(jsPlugins)) return [];
  const seen = new Set<string>();
  const result: string[] = [];
  for (const specifier of jsPlugins) {
    if (
      typeof specifier !== "string" ||
      specifier.length === 0 ||
      specifier === VIZE_JS_PLUGIN_SPECIFIER
    ) {
      continue;
    }
    const resolved =
      configDir && (specifier.startsWith("./") || specifier.startsWith("../"))
        ? path.resolve(configDir, specifier)
        : specifier;
    if (seen.has(resolved)) continue;
    seen.add(resolved);
    result.push(resolved);
  }
  return result;
}

async function loadPresetRules(
  preset: VizeRuleConfigPreset,
  typeAware: boolean,
): Promise<ProjectLintRules> {
  const { createVizeRuleConfig } = await import("oxlint-plugin-vize");
  const generated = createVizeRuleConfig({ includeTypeAware: typeAware, preset });
  const rules: ProjectLintRules = {};
  for (const [id, severity] of Object.entries(generated)) {
    if (!isSeverity(severity)) continue;
    const bare = id.startsWith("vize/") ? id.slice("vize/".length) : id;
    if (bare.length > 0) rules[bare] = severity;
  }
  return rules;
}

function explicitRules(value: unknown): ProjectLintRules {
  if (!value || typeof value !== "object") return {};
  const rules: ProjectLintRules = {};
  for (const [id, severity] of Object.entries(value)) {
    if (!isSeverity(severity)) continue;
    const bare = id.startsWith("vize/") ? id.slice("vize/".length) : id;
    if (bare.length > 0) rules[bare] = severity;
  }
  return rules;
}

function explicitRuleOptions(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object") return {};
  const options: Record<string, unknown> = {};
  for (const [id, option] of Object.entries(value)) {
    const bare = id.startsWith("vize/") ? id.slice("vize/".length) : id;
    if (bare.length > 0) options[bare] = option;
  }
  return options;
}

function applyRuleOptions(
  source: ProjectLintRules,
  options: Record<string, unknown>,
  warnings: string[],
  scope: string,
  fallback: ProjectLintRules = {},
): ProjectLintRules {
  const rules = { ...source };
  for (const [ruleId, option] of Object.entries(options)) {
    const configured = rules[ruleId] ?? fallback[ruleId];
    const severity = Array.isArray(configured) ? configured[0] : configured;
    if (!isSeverity(severity)) {
      warnings.push(
        `${scope}.ruleOptions[${JSON.stringify(ruleId)}] has no enabled rule severity to attach to`,
      );
      continue;
    }
    // `createVizeLintConfig` accepts the shared CLI option shape directly;
    // keep the generated Nuxt config on that same bridge contract.
    rules[ruleId] = [severity, option];
  }
  return rules;
}

function isConfigPreset(value: unknown): value is ConfigPreset {
  return typeof value === "string" && (CONFIG_PRESETS as readonly string[]).includes(value);
}

function isSeverity(value: unknown): value is NuxtLintSeverity {
  return value === "off" || value === "warn" || value === "error";
}
