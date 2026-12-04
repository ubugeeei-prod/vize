/** Compile and resolve URL paths without reading a browser or choosing a rendering runtime. */
import type { RouteEntry, RouteMap, RouteSearch } from "./define-route.ts";

interface PathSegment {
  readonly kind: "static" | "required" | "optional" | "rest";
  readonly value: string;
}

export interface CompiledRoute {
  readonly name: string;
  readonly route: RouteEntry;
  readonly pattern: RegExp;
  readonly segments: readonly PathSegment[];
  readonly rank: readonly number[];
}

const parameterName = /^[A-Za-z_][A-Za-z0-9_]*$/;
const escapePattern = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const escapes = (text: string) => text.replace(/%[a-f\d]{2}/gi, (value) => value.toUpperCase());

function pathSegments(path: string): readonly PathSegment[] {
  if (!path.startsWith("/") || path.startsWith("//") || path.includes("#") || path.includes("\\"))
    throw new TypeError(`Invalid route path: ${path}`);
  const parts = path === "/" ? [] : path.replace(/\/$/, "").slice(1).split("/");
  const names = new Set<string>();
  return parts.map((part, index) => {
    if (!part || part === "." || part === "..")
      throw new TypeError(`Invalid route segment in ${path}`);
    const dynamic = part.startsWith(":");
    const rest = part.startsWith("*");
    const optional = dynamic && part.endsWith("?");
    if (!dynamic && !rest) {
      if (part.includes("?")) throw new TypeError(`A route path cannot include a query: ${path}`);
      if ([".", ".."].includes(decodeURIComponent(part)))
        throw new TypeError(`Invalid route segment in ${path}`);
      const encoded = new URL(`/${part}`, "https://router.invalid").pathname.slice(1);
      decodeURIComponent(encoded);
      return { kind: "static", value: escapes(encoded) };
    }
    const name = part.slice(1, optional ? -1 : undefined);
    if (!parameterName.test(name) || names.has(name))
      throw new TypeError(`Invalid or duplicate route parameter: ${part}`);
    if (rest && index !== parts.length - 1)
      throw new TypeError("A rest parameter must be the final path segment");
    if (optional && index !== parts.length - 1)
      throw new TypeError("An optional parameter must be the final path segment");
    names.add(name);
    return { kind: rest ? "rest" : optional ? "optional" : "required", value: name };
  });
}

/** Compile once and rank static routes before dynamic or optional matches. */
export function compileRoutes(routes: RouteMap): readonly CompiledRoute[] {
  const identities = new Set<string>();
  const result = Object.entries(routes).map(([name, route]): CompiledRoute => {
    if (!name) throw new TypeError("A route name cannot be empty");
    if (route.load !== undefined && typeof route.load !== "function")
      throw new TypeError(`Invalid loader for ${name}`);
    const segments = pathSegments(route.path);
    const pattern = segments
      .map((segment) => {
        if (segment.kind === "static") return `/${escapePattern(segment.value)}`;
        if (segment.kind === "required") return "/([^/]+)";
        if (segment.kind === "optional") return "(?:/([^/]+))?";
        return "(?:/(.*))?";
      })
      .join("");
    if (identities.has(pattern)) throw new TypeError(`Ambiguous route path: ${route.path}`);
    identities.add(pattern);
    return {
      name,
      route,
      segments,
      pattern: new RegExp(`^${pattern}/?$`),
      rank: segments.map(
        (segment) => ({ static: 4, required: 2, optional: 1, rest: 0 })[segment.kind],
      ),
    };
  });
  return result.sort((left, right) => {
    for (let index = 0; index < Math.max(left.rank.length, right.rank.length); index++) {
      const difference = (right.rank[index] ?? 3) - (left.rank[index] ?? 3);
      if (difference !== 0) return difference;
    }
    return left.name < right.name ? -1 : left.name > right.name ? 1 : 0;
  });
}

/** Decode captured segments while retaining a rest parameter's segment boundaries. */
export function matchParams(
  route: CompiledRoute,
  pathname: string,
): Record<string, string | readonly string[] | undefined> | undefined {
  const matched = route.pattern.exec(escapes(pathname));
  if (matched === null) return undefined;
  const params: [string, string | readonly string[]][] = [];
  let capture = 1;
  try {
    for (const segment of route.segments) {
      if (segment.kind === "static") continue;
      const value = matched[capture++];
      if (segment.kind === "rest")
        params.push([segment.value, value ? value.split("/").map(decodeURIComponent) : []]);
      else if (value !== undefined) params.push([segment.value, decodeURIComponent(value)]);
    }
  } catch {
    return undefined;
  }
  return Object.fromEntries(params);
}

/** Generate only encoded path segments; reject values URL normalization would change. */
export function resolvePath(
  route: CompiledRoute,
  params: Readonly<Record<string, unknown>> = {},
): string {
  const used = new Set<string>();
  const segments = route.segments.flatMap((segment) => {
    if (segment.kind === "static") return [segment.value];
    used.add(segment.value);
    const value = Object.hasOwn(params, segment.value) ? params[segment.value] : undefined;
    if (value === undefined && segment.kind === "optional") return [];
    const values = segment.kind === "rest" ? value : [value];
    if (
      !Array.isArray(values) ||
      values.some((part) => typeof part !== "string" || !part || part === "." || part === "..")
    ) {
      throw new TypeError(`Invalid value for route parameter ${segment.value}`);
    }
    return (values as string[]).map(encodeURIComponent);
  });
  for (const name of Object.keys(params))
    if (!used.has(name)) throw new TypeError(`Unknown route parameter: ${name}`);
  return `/${segments.join("/")}`;
}

/** Encode repeated search values and omit nullish entries. */
export function resolveSearch(search: RouteSearch | undefined): string {
  const result = new URLSearchParams();
  for (const [key, value] of Object.entries(search ?? {})) {
    if (value === undefined || value === null) continue;
    for (const part of Array.isArray(value) ? value : [value]) result.append(key, String(part));
  }
  const encoded = result.toString();
  return encoded ? `?${encoded}` : "";
}

/** Preserve repeated search keys without writing through Object.prototype. */
export function readSearch(
  search: URLSearchParams,
): Readonly<Record<string, string | readonly string[]>> {
  const result = new Map<string, string | string[]>();
  for (const [name, value] of search) {
    const previous = result.get(name);
    result.set(
      name,
      previous === undefined
        ? value
        : typeof previous === "string"
          ? [previous, value]
          : [...previous, value],
    );
  }
  return Object.fromEntries(result);
}
