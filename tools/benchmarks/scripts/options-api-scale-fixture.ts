/** Deterministic Options API stress projects: mixins, nested registrations and composite dependencies. */
import assert from "node:assert/strict";
import { posix } from "node:path";

export type OptionsApiScaleOptions = {
  sfcs: number;
  features: number;
  rows?: number;
  negative?: boolean;
};
export type OptionsApiPlant = {
  file: string;
  line: number;
  code: number;
  kind: "script" | "component-prop" | "template-member";
};

export function generateOptionsApiScaleFixture({
  sfcs,
  features,
  rows = 48,
  negative = false,
}: OptionsApiScaleOptions) {
  assert(Number.isInteger(sfcs) && sfcs >= features * 2 + 2);
  assert(Number.isInteger(features) && features > 0);
  assert(Number.isInteger(rows) && rows > 0);
  const files = new Map<string, string>();
  const plants: OptionsApiPlant[] = [];
  const json = (x: unknown) => JSON.stringify(x, null, 2) + "\n";
  const spec = (from: string, to: string) => {
    const s = posix.relative(posix.dirname(from), to).replace(/\.ts$/, "");
    return s.startsWith(".") ? s : "./" + s;
  };
  const count = Array.from(
    { length: features },
    (_, p) => Math.floor((sfcs - 2) / features) + (p < (sfcs - 2) % features ? 1 : 0),
  );
  const name = (p: number) => "packages/feature-" + String(p).padStart(3, "0");
  const component = (p: number, i: number) =>
    name(p) + "/src/Component" + String(i).padStart(3, "0") + ".vue";
  const model = "packages/kit/src/model.ts";
  files.set(
    model,
    [
      "export interface Entity { id: number; label: string; active: boolean; details: { rank: number; tags: readonly string[] } }",
      'export type Status = { kind: "ready"; value: number } | { kind: "failed"; reason: string };',
      "export type Fields<T> = { [K in keyof T as K extends string ? `field_${K}` : never]: { value: T[K]; valid: boolean } };",
      "export type EntityFields = Fields<Entity>;",
    ].join("\n") + "\n",
  );
  const control = "packages/kit/src/Control.vue";
  files.set(
    control,
    `<script lang="ts">
import { defineComponent, type PropType } from 'vue';
import type { Entity } from './model';
export default defineComponent({
  name: 'Control',
  props: { value: { type: Object as PropType<Entity>, required: true }, modelValue: { type: String, required: true } },
  emits: { select: (row: Entity) => typeof row.id === 'number', 'update:modelValue': (value: string) => typeof value === 'string' },
  methods: { choose() { this.$emit('select', this.value); }, input(event: Event) { this.$emit('update:modelValue', (event.target as HTMLInputElement).value); } },
});
</script>
<template><button type="button" @click="choose">{{ value.label }}</button><input :value="modelValue" @input="input" /></template>
`,
  );
  let optionsCount = 1;
  let ordinal = 0;
  const negatives = new Set([0, Math.floor((sfcs - 2) / 2), sfcs - 3]);
  for (let p = 0; p < features; p++) {
    const mixin = name(p) + "/src/mixin.ts";
    files.set(
      mixin,
      `import { defineComponent } from 'vue';\nexport const featureMixin = defineComponent({ data() { return { featureRevision: ${p}, featureActive: true }; }, computed: { featureLabel(): string { return 'feature-' + this.featureRevision; } }, methods: { advanceFeature(): void { this.featureRevision += 1; } } });\n`,
    );
    for (let i = 0; i < count[p]; i++, ordinal++) {
      const file = component(p, i);
      const setup = ordinal % 8 === 0;
      if (!setup) optionsCount++;
      const imports = [
        `import Control from '${spec(file, control)}';`,
        ...(i + 1 < count[p] ? [`import Child from '${spec(file, component(p, i + 1))}';`] : []),
        ...(i === 0 && p > 0
          ? [`import CrossPackage from '${spec(file, component(p - 1, count[p - 1] - 1))}';`]
          : []),
      ];
      const knownPlant = negative && negatives.has(ordinal);
      const lines = setup
        ? [
            '<script setup lang="ts">',
            `import type { Entity, Status } from '${spec(file, model)}';`,
            ...imports,
            "import { computed, ref } from 'vue';",
            "const props = defineProps<{ value: Entity; modelValue: string }>();",
            "const emit = defineEmits<{ select: [row: Entity]; 'update:modelValue': [value: string] }>();",
            "const selected = ref<Entity | null>(null);",
            `const status = ref<Status>({ kind: 'ready', value: ${ordinal} });`,
            "const display = computed(() => props.value.label + props.modelValue);",
            "const featureLabel = computed(() => String(props.value.id));",
            "function choose(row: Entity): void { selected.value = row; emit('select', row); }",
            ...(knownPlant ? ['const planted: number = "incorrect";'] : []),
            "</script>",
          ]
        : [
            '<script lang="ts">',
            "import { defineComponent, type PropType } from 'vue';",
            `import type { Entity, Status } from '${spec(file, model)}';`,
            `import { featureMixin } from '${spec(file, mixin)}';`,
            ...imports,
            ...(knownPlant ? ['const planted: number = "incorrect";'] : []),
            "export default defineComponent({",
            `  name: 'Feature${p}Component${i}',`,
            "  mixins: [featureMixin],",
            "  components: { Control" +
              (i + 1 < count[p] ? ", Child" : "") +
              (i === 0 && p > 0 ? ", CrossPackage" : "") +
              " },",
            "  props: { value: { type: Object as PropType<Entity>, required: true }, modelValue: { type: String, required: true } },",
            "  emits: { select: (row: Entity) => typeof row.id === 'number', 'update:modelValue': (value: string) => typeof value === 'string' },",
            `  data() { return { selected: null as Entity | null, status: { kind: 'ready', value: ${ordinal} } as Status }; },`,
            "  computed: {",
            "    display(): string { return this.value.label + this.modelValue; },",
            ...Array.from(
              { length: 12 },
              (_, n) =>
                `    metric${n}(): number { return this.value.details.rank + ${ordinal + n} + this.featureRevision; },`,
            ),
            "  },",
            "  methods: { choose(row: Entity): void { this.selected = row; this.$emit('select', row); }, update(value: string): void { this.$emit('update:modelValue', value); } },",
            "});",
            "</script>",
          ];
      if (knownPlant)
        plants.push({
          file,
          line: lines.indexOf('const planted: number = "incorrect";') + 1,
          code: 2322,
          kind: "script",
        });
      lines.push("<template>", "  <section>", "    <h2>{{ display }} {{ featureLabel }}</h2>");
      if (i + 1 < count[p])
        lines.push('    <Child :value="value" :model-value="modelValue" @select="choose" />');
      if (i === 0 && p > 0)
        lines.push(
          '    <CrossPackage :value="value" :model-value="modelValue" @select="choose" />',
        );
      lines.push('    <Control :value="value" :model-value="modelValue" @select="choose" />');
      if (knownPlant) {
        lines.push('    <Control :value="123" :model-value="modelValue" />');
        plants.push({ file, line: lines.length, code: 2322, kind: "component-prop" });
        lines.push("    <span>{{ value.nonexistent }}</span>");
        plants.push({ file, line: lines.length, code: 2339, kind: "template-member" });
      }
      for (let r = 0; r < rows; r++) {
        lines.push(
          `    <p :class="{ active: value.active }" :title="value.label"><span>{{ value.label }} {{ value.details.rank + ${r} }}</span><button type="button" @click="choose(value)">${p}:${i}:${r}</button></p>`,
        );
      }
      lines.push("  </section>", "</template>", "");
      files.set(file, lines.join("\n"));
    }
  }
  const app = "packages/app/src/App.vue";
  files.set(
    app,
    [
      '<script setup lang="ts">',
      `import type { Entity } from '${spec(app, model)}';`,
      ...Array.from(
        { length: features },
        (_, p) => `import Feature${p} from '${spec(app, component(p, 0))}';`,
      ),
      "const record: Entity = { id: 1, label: 'one', active: true, details: { rank: 1, tags: ['one'] } };",
      "</script>",
      "<template>",
      ...Array.from(
        { length: features },
        (_, p) => `  <Feature${p} :value="record" model-value="initial" />`,
      ),
      "</template>",
      "",
    ].join("\n"),
  );
  const packages = [
    "packages/kit",
    ...Array.from({ length: features }, (_, p) => name(p)),
    "packages/app",
  ];
  const refs = new Map<string, readonly string[]>([
    ["packages/kit", []],
    ...Array.from(
      { length: features },
      (_, p) =>
        [name(p), ["packages/kit", ...Array.from({ length: p }, (_, i) => name(i))]] as const,
    ),
    ["packages/app", packages.slice(0, -1)],
  ]);
  files.set(
    "tsconfig.base.json",
    json({
      compilerOptions: {
        target: "ES2022",
        module: "ESNext",
        moduleResolution: "Bundler",
        lib: ["ES2022", "DOM", "DOM.Iterable"],
        strict: true,
        skipLibCheck: false,
        types: [],
        composite: true,
        emitDeclarationOnly: true,
        isolatedModules: true,
      },
      vueCompilerOptions: { strictTemplates: true },
    }),
  );
  for (const pkg of packages) {
    const dependencies = refs.get(pkg);
    assert(dependencies, `missing composite dependencies: ${pkg}`);
    files.set(
      pkg + "/tsconfig.json",
      json({
        extends: "../../tsconfig.base.json",
        compilerOptions: {
          rootDir: "src",
          outDir: ".out",
          tsBuildInfoFile: ".out/build.tsbuildinfo",
        },
        include: ["src/**/*.ts", "src/**/*.vue"],
        references: dependencies.map((dep) => ({ path: posix.relative(pkg, dep) })),
      }),
    );
  }
  files.set(
    "tsconfig.json",
    json({ files: [], references: packages.map((pkg) => ({ path: "./" + pkg })) }),
  );
  assert.equal([...files.keys()].filter((p) => p.endsWith(".vue")).length, sfcs);
  return {
    files,
    plants,
    optionsCount,
    setupCount: sfcs - optionsCount,
    projects: packages.length,
  };
}
