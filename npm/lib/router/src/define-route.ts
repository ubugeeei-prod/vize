/** Define named routes with inferred path parameters and loader results. */
import type { Component } from "vue";

type SegmentParams<Segment extends string> = Segment extends `:${infer Name}?`
  ? { readonly [Key in Name]?: string }
  : Segment extends `:${infer Name}`
    ? { readonly [Key in Name]: string }
    : Segment extends `*${infer Name}`
      ? { readonly [Key in Name]: readonly string[] }
      : {};

type Simplify<Value> = { readonly [Key in keyof Value]: Value[Key] };

type PathParameters<Path extends string> = Path extends `${infer Head}/${infer Tail}`
  ? SegmentParams<Head> & PathParameters<Tail>
  : SegmentParams<Path>;

/** Decode parameters from `:name`, `:name?`, and final `*segments` path segments. */
export type RouteParams<Path extends string> = string extends Path
  ? Readonly<Record<string, string | readonly string[] | undefined>>
  : keyof PathParameters<Path> extends never
    ? Readonly<Record<string, never>>
    : Simplify<PathParameters<Path>>;

/** Request-owned inputs to a loader. Use its signal for transport cancellation. */
export interface RouteLoadContext<Path extends string> {
  readonly params: RouteParams<Path>;
  readonly url: URL;
  readonly signal: AbortSignal;
}

/** Options kept with one route definition. Async components can use Vue's explicit async component API. */
export interface RouteOptions<Path extends string, Data> {
  readonly component?: Component;
  readonly load?: (context: RouteLoadContext<Path>) => Data | Promise<Data>;
  readonly meta?: Readonly<Record<string, unknown>>;
}

/** An immutable route definition. Defining a route performs no IO. */
export interface RouteDefinition<Path extends string, Data> extends RouteOptions<Path, Data> {
  readonly path: Path;
}

/** The structural boundary for a map; each concrete route retains its own loader's type. */
export interface RouteEntry {
  readonly path: string;
  readonly component?: Component;
  readonly load?: unknown;
  readonly meta?: Readonly<Record<string, unknown>>;
}

/** Names in this object become the available typed navigation targets. */
export type RouteMap = Readonly<Record<string, RouteEntry>>;

/** Define a route and infer both path parameters and resolved loader data. */
export function defineRoute<const Path extends string, Data = undefined>(
  path: Path,
  options: RouteOptions<Path, Data> = {},
): RouteDefinition<Path, Awaited<Data>> {
  return { ...options, path } as RouteDefinition<Path, Awaited<Data>>;
}

/** Resolved data returned by one route's loader. */
export type RouteData<Route> =
  Route extends RouteDefinition<infer _Path, infer Data> ? Awaited<Data> : unknown;

/** Query input preserves repeated values. Undefined and null entries are omitted. */
export type RouteSearch = Readonly<
  Record<
    string,
    string | number | boolean | readonly (string | number | boolean)[] | null | undefined
  >
>;

type ParametersFor<Route extends RouteEntry> =
  {} extends RouteParams<Route["path"]>
    ? { readonly params?: RouteParams<Route["path"]> }
    : { readonly params: RouteParams<Route["path"]> };

/** A discriminated navigation target. Dynamic parameter names follow the selected route name. */
export type RouteTarget<Routes extends RouteMap> = {
  [Name in keyof Routes & string]: {
    readonly name: Name;
    readonly search?: RouteSearch;
    readonly hash?: string;
  } & ParametersFor<Routes[Name]>;
}[keyof Routes & string];

/** One matched URL. The route name narrows its parameters. */
export type RouteMatch<Routes extends RouteMap> = {
  [Name in keyof Routes & string]: {
    readonly name: Name;
    readonly route: Routes[Name];
    readonly href: string;
    readonly pathname: string;
    readonly params: RouteParams<Routes[Name]["path"]>;
    readonly search: Readonly<Record<string, string | readonly string[]>>;
    readonly hash: string;
  };
}[keyof Routes & string];

/** A successfully loaded route. Its name narrows its parameters and loader result together. */
export type LoadedRoute<Routes extends RouteMap> = {
  [Name in keyof Routes & string]: Extract<RouteMatch<Routes>, { readonly name: Name }> & {
    readonly data: RouteData<Routes[Name]>;
  };
}[keyof Routes & string];
