import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import {
  check,
  workspace,
  compareIdentity,
  diagnosticIdentity,
} from "./support/upstream/vue-language-tools.ts";
import { assertVueTsc, vueTscDiagnostics } from "./support/vue-tsc-oracle.ts";

const assertions = `type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends (<T>() => T extends B ? 1 : 2) ? true : false;
type Assert<T extends true> = T;`;

test("inherited generic optional props and explicit proxy return types match vue-tsc", async () => {
  const directory = project("inherited-generic-props-", {
    "base.ts": `export interface Base<T> { modelValue?: T; defaultValue?: T; disabled?: boolean; }`,
    "Generic.vue": `<script lang="ts">
import type { Base } from './base';
export interface Props<T> extends Pick<Base<T>, 'modelValue' | 'defaultValue' | 'disabled'> {}
</script><script setup lang="ts" generic="T = boolean">
const props = withDefaults(defineProps<Props<T>>(), { disabled: false });
</script><template>{{ props.disabled.valueOf() }}</template>`,
    "App.vue": `<script setup lang="ts">import Generic from './Generic.vue';</script><template>
<Generic /><Generic :model-value="123" /><Generic :disabled="123" />
</template>`,
    "Proxy.vue": `<script setup lang="ts">
interface Props { loading?: boolean; }
const defaults = withDefaults(defineProps<Props>(), { loading: false });
function proxy<T extends object>(props: T): T { return props; }
const props = proxy<Props>(defaults);
defineSlots<{ submit(props: { loading: boolean }): unknown }>();
</script><template><slot name="submit" :loading="props.loading" /></template>`,
    "consumer.ts": `import Generic from './Generic.vue';
type Props = Parameters<typeof Generic<number>>[0];
const optional: Props = {};
const valid: Props = { modelValue: 123 };
// @ts-expect-error
const invalid: Props = { modelValue: 'wrong' };`,
  });
  try {
    const expected = vueTscDiagnostics(directory).sort(compareIdentity);
    assert.equal(expected.length, 2);
    assert.deepEqual(
      (await check(directory)).map(diagnosticIdentity).sort(compareIdentity),
      expected,
    );
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test("missing imported utility-prop types retain vue-tsc's diagnostic contract", async () => {
  const directory = project("missing-utility-props-", {
    "Child.vue": `<script lang="ts">
import type { Base } from 'missing-props';
export interface Props<T> extends Pick<Base<T>, 'value' | 'disabled'> {}
</script><script setup lang="ts" generic="T = boolean">defineProps<Props<T>>();</script>`,
    "App.vue": `<script setup lang="ts">import Child from './Child.vue';</script><template><Child /></template>`,
  });
  try {
    const expected = vueTscDiagnostics(directory).sort(compareIdentity);
    assert.deepEqual(
      expected.map((d) => d.code).sort((a, b) => a! - b!),
      [2307, 2345],
    );
    assert.deepEqual(
      (await check(directory)).map(diagnosticIdentity).sort(compareIdentity),
      expected,
    );
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test("runtime builtins and unknown event names match vue-tsc", async () => {
  const directory = project("builtin-event-contracts-", {
    "App.vue": `<script setup lang="ts">
import { defineComponent } from 'vue';
const Child = defineComponent({ emits: { valid: (n: number) => true, 'foo-bar': () => true, foo_bar: () => true, Click: () => true } });
</script><template>
<Teleport to="/contact" @nonexistent="() => {}" />
<Child @absent="() => {}" />
<Child @valid="n => n.toFixed()" @valid.once="n => n.toFixed()" @foo-bar="() => {}" @foo_bar="() => {}" />
<Transition :on-after-leave="el => el.tagName" />
<transition :on-after-leave="el => el.missing" />
<KeepAlive :max="{}" />
<Child @Click="() => {}" />
</template>`,
  });
  try {
    const expected = vueTscDiagnostics(directory).sort(compareIdentity);
    assert.equal(expected.length, 4);
    assert.deepEqual(
      (await check(directory)).map(diagnosticIdentity).sort(compareIdentity),
      expected,
    );
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test("loop tuple shapes and forbidden callbacks match vue-tsc diagnostic locations", async () => {
  const directory = project("loop-and-callback-diagnostics-", {
    "Child.vue": `<script setup lang="ts" generic="T">defineProps<{ value: T; pick: never }>();</script>`,
    "App.vue": `<script setup lang="ts">
import Child from './Child.vue';
const anything: any = null;
const records: Record<string, number> = {};
const tuples: any[] = [];
function takesNumber(value: number) { return value; }
</script><template>
<Child :value="1" :pick="() => 1" />
<div v-for="(item, key, index) in anything">{{ item }}{{ key < 1 }}{{ takesNumber(index) }}</div>
<div v-for="(item, key, index) in records">{{ item.toFixed() }}{{ key.toUpperCase() }}{{ takesNumber(index) }}</div>
<div v-for="({ field }, index) in anything">{{ field }}{{ index }}</div>
<div v-for="([angle, i], index) in tuples">{{ angle }}{{ i }}{{ index }}</div>
</template>`,
  });
  try {
    const expected = vueTscDiagnostics(directory).sort(compareIdentity);
    assert.equal(expected.length, 3);
    assert.deepEqual(
      (await check(directory)).map(diagnosticIdentity).sort(compareIdentity),
      expected,
    );
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

function project(prefix: string, files: Record<string, string>): string {
  const directory = workspace(prefix);
  fs.writeFileSync(
    path.join(directory, "tsconfig.json"),
    JSON.stringify({
      compilerOptions: {
        strict: true,
        target: "ESNext",
        module: "ESNext",
        moduleResolution: "Bundler",
        jsx: "preserve",
        noEmit: true,
        skipLibCheck: true,
      },
      vueCompilerOptions: { jsxSlots: true, strictTemplates: true },
      include: ["*.vue", "*.ts", "*.tsx"],
    }),
  );
  for (const [name, source] of Object.entries(files))
    fs.writeFileSync(path.join(directory, name), source);
  return directory;
}

test("renamed slot property errors retain their authored key locations", async () => {
  const directory = project("slot-pattern-diagnostics-", {
    "App.vue": `<script setup lang="ts">
import { ref } from 'vue';
const fallback = ref(0);
declare const Child: new () => { $slots: { item: (props: { value: number }) => unknown } };
</script><template>
<Child #item="{ value: local = fallback + 1 }">{{ local.toFixed() }}</Child>
<Child #item="{ absent: local }">{{ local }}</Child>
<Child><template #item="{ absent: local }">{{ local }}</template></Child>
</template>`,
  });
  try {
    const expected = vueTscDiagnostics(directory).sort(compareIdentity);
    assert.equal(expected.length, 2);
    assert.deepEqual(
      (await check(directory)).map(diagnosticIdentity).sort(compareIdentity),
      expected,
    );
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test("listeners satisfy required props without erasing authored handler errors", async () => {
  const directory = project("required-listener-props-", {
    "Generic.vue": `<script setup lang="ts" generic="T">defineProps<{ value: T; onFoo: (value: T) => void }>();</script>`,
    "App.vue": `<script setup lang="ts">
import Generic from './Generic.vue';
declare const External: new () => { $props: { onFoo: () => void } };
</script><template>
<External @foo="() => {}" />
<Generic :value="1" @foo="value => value.toFixed()" />
<Generic :value="1" />
<Generic :value="1" @foo="(value: string) => {}" />
<Generic :value="1" :on-foo="123" @foo="() => {}" />
</template>`,
  });
  try {
    const expected = vueTscDiagnostics(directory).sort(compareIdentity);
    assert.equal(expected.length, 3);
    assert.deepEqual(
      (await check(directory)).map(diagnosticIdentity).sort(compareIdentity),
      expected,
    );
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test("inferred slot contracts retain loop, scoped slot and generic payload types", async () => {
  const directory = project("inferred-slot-contract-", {
    "env.d.ts": `declare namespace JSX { interface ElementChildrenAttribute { children: {}; } }`,
    "Host.vue": `<script setup lang="ts">defineSlots<{ default(props: { item: { name: string } }): unknown }>();</script>`,
    "Child.vue": `<script setup lang="ts">
import Host from './Host.vue';
defineProps<{ rows: { id: number }[] }>();
</script><template>
<slot name="activator" :isActive="false" />
<div v-for="row in rows"><slot name="row" :item="row" /></div>
<Host v-slot="{ item }"><slot name="nested" :value="item.name" /></Host>
<slot name="empty" />
</template>`,
    "Generic.vue": `<script setup lang="ts" generic="T">defineProps<{ item: T }>();</script><template><slot :value="item" /></template>`,
    "consumer.tsx": `/// <reference types="vue/jsx" />
import Child from './Child.vue';
import Generic from './Generic.vue';
import type { ComponentSlots } from 'vue-component-type-helpers';
${assertions}
type Slots = ComponentSlots<typeof Child>;
type Row = Assert<Equal<Parameters<NonNullable<Slots['row']>>[0], { item: { id: number } }>>;
type Nested = Assert<Equal<Parameters<NonNullable<Slots['nested']>>[0], { value: string }>>;
type Empty = Assert<Equal<Parameters<NonNullable<Slots['empty']>>[0], {}>>;
type GenericSlots = ComponentSlots<typeof Generic<number>>;
type GenericValue = Assert<Equal<Parameters<NonNullable<GenericSlots['default']>>[0], { value: number }>>;
const child = <Child rows={[]}>{{ activator: props => props.isActive.valueOf(), row: props => props.item.id.toFixed(), nested: props => props.value.toUpperCase() }}</Child>;
// @ts-expect-error
const wrong = <Child rows={[]}>{{ activator: (props: { isActive: string }) => props.isActive }}</Child>;
`,
  });
  try {
    assertVueTsc(directory);
    assert.deepEqual(await check(directory), []);
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test("root element types flow through ordinary and generic exposes and template refs", async () => {
  const directory = project("root-element-contract-", {
    "Base.vue": `<!-- @inferComponentDollarEl true --><script setup lang="ts"></script><template><a /></template>`,
    "Child.vue": `<!-- @inferComponentDollarEl true --><script setup lang="ts">import Base from './Base.vue';</script><template><Base v-if="true" /><Transition v-else><img /></Transition></template>`,
    "Generic.vue": `<!-- @inferComponentDollarEl true --><script setup lang="ts" generic>defineExpose({ run() {} });</script><template><svg><a /></svg></template>`,
    "Fragment.vue": `<!-- @inferComponentDollarEl true --><script setup lang="ts" generic></script><template><a /><img /></template>`,
    "App.vue": `<script setup lang="ts">
import { useTemplateRef } from 'vue';
import Child from './Child.vue';
import Generic from './Generic.vue';
import Fragment from './Fragment.vue';
import type { ComponentExposed } from 'vue-component-type-helpers';
${assertions}
type ChildEl = Assert<Equal<InstanceType<typeof Child>['$el'], HTMLAnchorElement | HTMLImageElement>>;
type GenericEl = Assert<Equal<ComponentExposed<typeof Generic>['$el'], SVGSVGElement>>;
type FragmentExposed = Assert<Equal<ComponentExposed<typeof Fragment>, {}>>;
const child = useTemplateRef('child');
const generic = useTemplateRef('generic');
type RefEl = Assert<Equal<NonNullable<typeof generic.value>['$el'], SVGSVGElement>>;
generic.value?.run();
// @ts-expect-error
generic.value?.missing;
// @ts-expect-error
child.value?.$el.notAnElementProperty;
</script><template><Child ref="child" /><Generic ref="generic" /></template>`,
  });
  try {
    assertVueTsc(directory);
    assert.deepEqual(await check(directory), []);
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test("typed slot outlets retain overloaded signatures and check empty required payloads", async () => {
  const directory = project("overloaded-slot-outlet-", {
    "Slots.vue": `<script setup lang="ts" generic="T extends object, F">
import type { VNode } from 'vue';
type DynamicFieldSlots<T, F> = Record<\`\${keyof T extends string ? keyof T : never}-field\` | (string & {}), (props: { field: F; state: T }) => VNode[]>;
type DynamicFormFieldSlots<T> = Record<\`\${keyof T extends string ? keyof T : never}-label\` | (string & {}), (props?: {}) => VNode[]>;
type Slots = { header?(props?: {}): VNode[] } & DynamicFieldSlots<T, F> & DynamicFormFieldSlots<T>;
const slots = defineSlots<Slots>();
</script><template><slot name="header" /></template>`,
    "Required.vue": `<script setup lang="ts" generic>
defineSlots<{ required(props: { item: number }): unknown; empty(): unknown; 'last-columns'(props: {}): unknown }>();
</script><template>
<slot name="empty" />
<slot name="required" :item="1" />
<!-- @vue-expect-error -->
<slot name="required" />
<!-- @vue-expect-error -->
<slot name="required" :item="'wrong'" />
</template>`,
    "App.vue": `<script setup lang="ts">import Required from './Required.vue';</script><template>
<Required><template #last-columns />
<!-- @vue-expect-error -->
<template #last-columns-absent />
</Required>
</template>`,
  });
  try {
    assertVueTsc(directory);
    assert.deepEqual(await check(directory), []);
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test("opaque props report every unknown template name without rejecting instance augmentations", async () => {
  const template = `<template><h1>{{ titel }}</h1><p :title="titel">{{ title }}{{ plugin.name }}</p>
<div v-for="item in [title]" :key="item">{{ item }}{{ titel }}</div></template>`;
  const directory = project("opaque-template-props-9756-", {
    "Return.vue": `<script setup lang="ts">
const loader = () => ({ title: "x" });
type Props = ReturnType<typeof loader>;
defineProps<Props>();
</script>${template}`,
    "Pick.vue": `<script setup lang="ts">
type Props = Pick<{ title: string; count: number }, "title">;
defineProps<Props>();
</script>${template}`,
    "Infer.vue": `<script setup lang="ts">
import type { InferProps } from './props';
const loader = async () => ({ title: "x" });
type Props = InferProps<typeof loader>;
defineProps<Props>();
</script>${template}`,
    "props.ts": `export type InferProps<T extends (...args: any[]) => any> = Awaited<ReturnType<T>>;`,
    "plugins.d.ts": `import 'vue';
declare module 'vue' { interface ComponentCustomProperties { plugin: { name: string } } }`,
    "PluginMember.vue": `<script setup lang="ts">
const loader = () => ({ title: "x" });
defineProps<ReturnType<typeof loader>>();
</script><template>{{ plugin.unknownMember }}</template>`,
    "Ignored.vue": `<script setup lang="ts">
const loader = () => ({ title: "x" });
defineProps<ReturnType<typeof loader>>();
</script><template>
<!-- @vue-expect-error -->
<h1 :title="titel" />
</template>`,
  });
  try {
    const expected = vueTscDiagnostics(directory).sort(compareIdentity);
    for (const file of ["Return.vue", "Pick.vue", "Infer.vue"]) {
      const errors = expected.filter((d) => d.file === file);
      assert.equal(errors.length, 3, `${file}: oracle must report all typo occurrences`);
      assert.ok(errors.every((d) => d.code === 2339 || d.code === 2551));
    }
    assert.equal(
      expected.filter((d) => d.file === "PluginMember.vue").length,
      1,
      "plugin members must retain their actual type",
    );
    assert.equal(expected.length, 10, "valid plugin and ignored typo are negative controls");
    for (const strictTemplates of [false, true]) {
      const configFile = path.join(directory, "tsconfig.json");
      const config = JSON.parse(fs.readFileSync(configFile, "utf8"));
      config.vueCompilerOptions = { strictTemplates };
      fs.writeFileSync(configFile, JSON.stringify(config));
      assert.deepEqual(vueTscDiagnostics(directory).sort(compareIdentity), expected);
      assert.deepEqual(
        (await check(directory)).map(diagnosticIdentity).sort(compareIdentity),
        expected,
      );
    }
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});
