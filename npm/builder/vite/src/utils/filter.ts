/**
 * Defaults the filter falls back to, and what the `vite:vue` shim reports
 * through `api.include` / `api.exclude` when neither is configured (#3227).
 *
 * `DEFAULT_INCLUDE_PATTERN` is `@vitejs/plugin-vue`'s own default.
 * `DEFAULT_EXCLUDE_PATTERN` has no upstream counterpart — plugin-vue leaves
 * `exclude` undefined — so the shim reports the pattern Vize actually filters
 * on rather than an upstream-shaped `undefined` it does not honor.
 */
export const DEFAULT_INCLUDE_PATTERN = /\.vue$/;
export const DEFAULT_EXCLUDE_PATTERN = /node_modules/;

export function createFilter(
  include?: string | RegExp | (string | RegExp)[],
  exclude?: string | RegExp | (string | RegExp)[],
): (id: string) => boolean {
  const includePatterns = include
    ? Array.isArray(include)
      ? include
      : [include]
    : [DEFAULT_INCLUDE_PATTERN];
  const excludePatterns = exclude
    ? Array.isArray(exclude)
      ? exclude
      : [exclude]
    : [DEFAULT_EXCLUDE_PATTERN];

  // Keep the caller's pattern arrays live, but compile each distinct string
  // once per filter. Vite asks about every module; glob translation belongs to
  // the configuration, not to each module request.
  const stringPatterns = new Map<string, string | RegExp>();

  return (id: string) => {
    let normalizedId: string | undefined;
    const matches = (pattern: string | RegExp): boolean => {
      if (typeof pattern !== "string") {
        return matchesRegExp(pattern, id);
      }
      normalizedId ??= normalizeFilterPath(id);
      return matchesStringFilter(pattern, normalizedId, stringPatterns);
    };
    const matchInclude = includePatterns.some(matches);
    const matchExclude = excludePatterns.some(matches);
    return matchInclude && !matchExclude;
  };
}

const GLOB_META = /[*?]/;

function matchesStringFilter(
  pattern: string,
  normalizedId: string,
  cache: Map<string, string | RegExp>,
): boolean {
  let compiled = cache.get(pattern);
  if (compiled === undefined) {
    const normalized = normalizeFilterPath(pattern);
    compiled = GLOB_META.test(normalized) ? stringGlobToRegExp(normalized) : normalized;
    cache.set(pattern, compiled);
  }
  return typeof compiled === "string"
    ? normalizedId.includes(compiled)
    : compiled.test(normalizedId);
}

function matchesRegExp(pattern: RegExp, id: string): boolean {
  pattern.lastIndex = 0;
  const matched = pattern.test(id);
  pattern.lastIndex = 0;
  return matched;
}

function normalizeFilterPath(value: string): string {
  return value.replace(/\\/g, "/");
}

function stringGlobToRegExp(pattern: string): RegExp {
  const absolute = pattern.startsWith("/");
  let body = absolute ? pattern : stripRelativePrefix(pattern);
  let descendantSuffix = false;

  if (body.endsWith("/**")) {
    body = body.slice(0, -3);
    descendantSuffix = true;
  }

  const prefix = absolute ? "^" : "(?:^|/)";
  const suffix = descendantSuffix ? "(?:/.*)?$" : "$";
  return new RegExp(`${prefix}${globBodyToRegExp(body)}${suffix}`);
}

function stripRelativePrefix(pattern: string): string {
  let rest = pattern;
  while (rest.startsWith("../")) {
    rest = rest.slice(3);
  }
  while (rest.startsWith("./")) {
    rest = rest.slice(2);
  }
  return rest;
}

function globBodyToRegExp(pattern: string): string {
  let source = "";
  for (let i = 0; i < pattern.length;) {
    const char = pattern[i];
    if (char === "*") {
      if (pattern[i + 1] === "*") {
        if (pattern[i + 2] === "/") {
          source += "(?:.*\\/)?";
          i += 3;
        } else {
          source += ".*";
          i += 2;
        }
      } else {
        source += "[^/]*";
        i += 1;
      }
      continue;
    }
    if (char === "?") {
      source += "[^/]";
      i += 1;
      continue;
    }
    source += escapeRegExp(char);
    i += 1;
  }
  return source;
}

function escapeRegExp(char: string): string {
  return "\\^$+?.()|[]{}".includes(char) ? `\\${char}` : char;
}
