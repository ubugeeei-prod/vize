import type { LoaderContext, RuleSetRule } from "@rspack/core";
import path from "node:path";
import type { VizeJsxLoaderOptions } from "../types/index.ts";
import { matchesPattern } from "./utils.ts";

/** JSX styles use the host CSS rules independently of Vue SFC block queries. */
export const JSX_STYLE_QUERY = /^\?vize-jsx-style$/;

function hasCssRule(rules: readonly unknown[], filename: string): boolean {
  return rules.some((entry) => {
    if (!entry || typeof entry !== "object") return false;
    const rule = entry as RuleSetRule;
    const test = rule.test ?? rule.resource;
    if (test instanceof RegExp && matchesPattern(filename, test, false)) return true;
    return (
      (rule.oneOf && hasCssRule(rule.oneOf, filename)) ||
      (rule.rules && hasCssRule(rule.rules, filename))
    );
  });
}

/** Match CSS rules against a .css resource while keeping the JSX file as the dependency. */
export function jsxStyleRequest(loader: LoaderContext<VizeJsxLoaderOptions>): string | undefined {
  const rules = loader._compiler?.options.module.rules;
  if (!rules || !hasCssRule(rules, `${loader.resourcePath}.css`)) return;
  // Reuse the exact JSX loader and its options. The match resource selects the
  // host's normal CSS pipeline, avoiding a second pass through TS/JSX rules.
  const resource = `./${path.basename(loader.resourcePath)}`;
  const request = loader.utils.contextify(
    path.dirname(loader.resourcePath),
    loader.loaders[loader.loaderIndex].request,
  );
  return `${resource}.css?vize-jsx-style!=!${request}!${resource}?vize-jsx-style`;
}
