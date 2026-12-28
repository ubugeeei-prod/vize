import type { LoaderContext, RuleSetRule } from "@rspack/core";
import path from "node:path";
import type { VizeJsxLoaderOptions } from "../types/index.ts";

/** JSX styles use the host CSS rules independently of Vue SFC block queries. */
export const JSX_STYLE_QUERY = /^\?vize-jsx-style$/;

type Match = boolean | undefined;

// Do not invoke user callbacks during compilation. Unknown conditions must
// also stop oneOf selection, since they may consume the request.
function matches(condition: unknown, value: string): Match {
  if (typeof condition === "string") return value.startsWith(condition);
  if (condition instanceof RegExp) return new RegExp(condition).test(value);
  if (Array.isArray(condition)) {
    const results = condition.map((item) => matches(item, value));
    return results.includes(true) ? true : results.includes(undefined) ? undefined : false;
  }
  if (
    condition &&
    typeof condition === "object" &&
    Object.keys(condition).length === 1 &&
    "not" in condition
  ) {
    const match = matches(condition.not, value);
    return match === undefined ? undefined : !match;
  }
  return undefined;
}

function selects(rule: RuleSetRule, filename: string): Match {
  // The generated static import carries no import attributes.
  if (rule.with && Object.keys(rule.with).length) return false;
  for (const [condition, value, expected] of [
    [rule.test, filename, true],
    [rule.resource, filename, true],
    [rule.include, filename, true],
    [rule.exclude, filename, false],
    [rule.resourceQuery, "?vize-jsx-style", true],
    [rule.resourceFragment, "", true],
    [rule.dependency, "esm", true],
  ] as const) {
    if (condition === undefined) continue;
    const result = matches(condition, value);
    if (result === undefined) return undefined;
    if (result !== expected) return false;
  }
  if (rule.issuer || rule.issuerLayer || rule.scheme || rule.mimetype || rule.descriptionData)
    return undefined;
  return true;
}

function cssLoader(entry: unknown): boolean {
  const loader = entry && typeof entry === "object" && "loader" in entry ? entry.loader : entry;
  return typeof loader === "string" && /(?:^|[\\/])css-loader(?:[\\/?]|$)/.test(loader);
}

function hasCssRule(rules: readonly unknown[], filename: string, oneOf = false): boolean {
  for (const entry of rules) {
    if (!entry || typeof entry !== "object") continue;
    const rule = entry as RuleSetRule;
    const selected = selects(rule, filename);
    if (selected === undefined && oneOf) return false;
    if (!selected) continue;
    if (
      rule.type === "css" ||
      rule.type?.startsWith("css/") ||
      cssLoader(rule.loader) ||
      (Array.isArray(rule.use) ? rule.use.some(cssLoader) : cssLoader(rule.use)) ||
      (rule.oneOf && hasCssRule(rule.oneOf, filename, true)) ||
      (rule.rules && hasCssRule(rule.rules, filename))
    )
      return true;
    if (oneOf) return false;
  }
  return false;
}

/** Match CSS rules against a .css resource while keeping the JSX file as the dependency. */
export function jsxStyleRequest(loader: LoaderContext<VizeJsxLoaderOptions>): string | undefined {
  if (/[!?#]/.test(loader.resourcePath) || loader.resourceQuery || loader.resourceFragment) return;
  const rules = loader._compiler?.options.module.rules;
  if (!rules || !hasCssRule(rules, `${loader.resourcePath}.css`)) return;
  // Reuse the exact JSX loader and its options. The match resource selects the
  // host's normal CSS pipeline, avoiding a second pass through TS/JSX rules.
  const resource = `./${path.basename(loader.resourcePath)}`;
  const requests = loader.loaders
    .slice(loader.loaderIndex)
    .map((item) => loader.utils.contextify(path.dirname(loader.resourcePath), item.request));
  if (requests.some((request) => request.includes("!"))) return;
  const request = requests.join("!");
  return `${resource}.css?vize-jsx-style!=!${request}!${resource}?vize-jsx-style`;
}
