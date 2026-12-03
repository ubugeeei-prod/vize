/** Historical source-world reference inputs, frozen before any Rust build. */
export interface SourceFile { readonly path: string; readonly source: string }
export interface SourceWorldFixture {
  readonly name: string;
  readonly root: string;
  readonly diskRoot: string;
  readonly ordinary: string;
  readonly setup: string;
  readonly setupLanguage: "js" | "ts";
  readonly expectedRootPrograms: number;
  readonly files: readonly SourceFile[];
  readonly lookups: readonly string[];
  readonly properties: readonly string[];
  readonly events: readonly string[];
  readonly expectedModules: number;
  readonly expectedParsedDependencies: number;
  readonly expectedLimitMarkers: number;
}
const LOOKUPS = ["RootProps", "RootEvents", "Local", "Generic", "Missing", "Api.Props", "Public", "Loop"];
const PROPERTIES = ["RootProps", "Local", "Generic", "UnionProps"];
const EVENTS = ["RootEvents", "LocalEvents", "PartialEvents"];
const common = (props: string, events = "{ save: [id: number]; 'update:title': [value: string] }") =>
  `type RootProps = ${props}; type RootEvents = ${events}; type Local = { local: boolean }; interface Generic<T extends string = 'x'> { generic: T } type UnionProps = Local | { common?: string }; type LocalEvents = { local: [] }; type PartialEvents = ((e: 'known') => void) | ((e: string) => void);`;
function fixture(name: string, body: string, files: readonly SourceFile[], parsed: number, options: { ordinary?: string; setupLanguage?: "js" | "ts"; markers?: number; diskRoot?: string } = {}): SourceWorldFixture {
  const ordinary = options.ordinary ?? "";
  const setup = body;
  const root = `<!--帧🧪-->\r\n${ordinary.length === 0 ? "" : `<script lang="ts">${ordinary}</script>\r\n`}<script setup lang="${options.setupLanguage ?? "ts"}">${setup}</script><template><div /></template>`;
  return Object.freeze({
    name, ordinary, setup, setupLanguage: options.setupLanguage ?? "ts", expectedRootPrograms: ordinary.length === 0 ? 1 : 2, root, diskRoot: options.diskRoot ?? root,
    files: Object.freeze(files), lookups: Object.freeze([...LOOKUPS]), properties: Object.freeze([...PROPERTIES]), events: Object.freeze([...EVENTS]),
    expectedModules: 1 + parsed + (options.markers ?? 0), expectedParsedDependencies: parsed, expectedLimitMarkers: options.markers ?? 0,
  });
}
const wideFiles: SourceFile[] = Array.from({length: 520}, (_, index) => ({ path: `v${index}.ts`, source: `export interface Value${index} { value: number }` }));
const wideExports = wideFiles.map((_,index)=>`export type { Value${index} } from './v${index}';`).join("");
export const SOURCE_WORLD_FIXTURES: readonly SourceWorldFixture[] = Object.freeze([
  fixture("mixed-original-roles", "import { ref } from 'vue'; const state = ref([]);", [], 0, { ordinary: common("{ title: string; optional?: number }"), setupLanguage: "js" }),
  fixture("nested-alias-and-namespace", `import type { Props as Public } from './public'; import * as Api from './actual'; ${common("Public & { local?: number }")}`, [
    {path:"public.ts",source:"export { Actual as Props } from './actual'"},
    {path:"actual.tsx",source:"export interface Actual { title: string; amount?: number } export { Actual as Props } const view = <span />;"},
  ],2),
  fixture("original-sfc-dependency", `import type { Props } from './Component.vue'; ${common("Props")}`, [
    {path:"Component.vue",source:"<!--🧪-->\r\n<script lang='ts'>interface Base { base: string }</script>\r\n<script setup lang='ts'>export type Props = Base & { value?: number }; const state = ref([]);</script>"},
  ],1),
  fixture("missing-ambiguous-and-cycle", `import type { Shared } from './ambiguous'; import type { Loop } from './cycle-a'; import type { Absent } from './missing'; type CycleUse = Loop; type MissingUse = Absent; ${common("Shared")}`, [
    {path:"ambiguous.ts",source:"export * from './left'; export * from './right'"},
    {path:"left.ts",source:"export interface Shared { left: string }"},
    {path:"right.ts",source:"export interface Shared { right: number }"},
    {path:"cycle-a.ts",source:"export { Loop } from './cycle-b'"},
    {path:"cycle-b.ts",source:"export { Loop } from './cycle-a'"},
  ],5),
  fixture("generic-raw-and-utilities", `import type { Box } from './box'; ${common("Partial<Box<string>> & Required<{ required?: number }> & Pick<{ chosen: string; skipped: number }, 'chosen'> & Omit<{ kept: number; skipped: string }, 'skipped'>")}`, [
    {path:"box.ts",source:"export interface Box<T extends string = 'default'> { value: T; readonly optional?: boolean }"},
  ],1),
  fixture("event-callable-and-member-keys", common("{ 'quoted-key'?: string; 1e21: boolean; footer(props: { count: number }): unknown; get skipped(): string; set skipped(value: string) }", "{ (e: 'open' | 'close', value: string): void; save: [id: number]; finish(value: number): void }"),[],0),
  fixture("captured-overlay-source", `import type { Props } from './current'; ${common("Readonly<Props>","import('./current').Events")}`, [
    {path:"current.ts",source:"export interface Props { current: string; version: 2 } export type Events = { current: [] }"},
  ],1,{diskRoot:"<script setup lang='ts'>type RootProps = { stale: number }</script>"}),
  fixture("wide-pending-module-boundary", wideExports + common("{ safe: string }"),wideFiles,511,{markers:9}),
]);
export const sourceWorldFixtureBytes = Buffer.from(JSON.stringify(SOURCE_WORLD_FIXTURES) + "\n");
