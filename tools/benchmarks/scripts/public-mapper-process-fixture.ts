/** Owned size/style proxy for #14004; it contains no private project source. */
import assert from "node:assert/strict";

export type MapperProcessProject = {
  id: string;
  config: string;
  primaryConfig: string;
  sfcs: string[];
  local: string[];
};

export function publicMapperProcessFixture(sfcs = 1473, projects = 60, rows = 96) {
  assert(Number.isInteger(projects) && projects > 0 && projects <= 100);
  assert(Number.isInteger(sfcs) && sfcs > projects && sfcs <= 5000);
  assert(Number.isInteger(rows) && rows > 0 && rows <= 200);
  const files = new Map<string, string>();
  const plans: MapperProcessProject[] = [];
  const json = (value: unknown) => JSON.stringify(value, null, 2) + "\n";
  files.set(
    "shared/model.ts",
    "export interface Row { title: string; rank: number; active: boolean }\n",
  );
  files.set(
    "shared/Shared.vue",
    `<script lang="ts">
import { defineComponent } from 'vue';
export default defineComponent({ props: { label: { type: String, required: true } } });
</script>
<template><span>{{ label }}</span></template>
`,
  );
  files.set(
    "tsconfig.json",
    json({
      compilerOptions: {
        strict: true,
        noEmit: true,
        skipLibCheck: true,
        target: "ES2022",
        module: "ESNext",
        moduleResolution: "Bundler",
        lib: ["ES2022", "DOM", "DOM.Iterable"],
        types: [],
      },
      vueCompilerOptions: { strictTemplates: true },
      include: ["shared/**/*.ts", "shared/**/*.vue", "packages/**/*.vue"],
    }),
  );
  let setupCount = 0;
  let ordinal = 0;
  for (let project = 0; project < projects; project++) {
    const id = `p${String(project).padStart(3, "0")}`;
    const directory = `packages/${id}`;
    const count = Math.floor((sfcs - 1) / projects) + (project < (sfcs - 1) % projects ? 1 : 0);
    const local: string[] = [];
    for (let index = 0; index < count; index++) {
      // At the default shape: two setup-heavy packages, nine mixed and 49
      // Options-only packages. Shared.vue is Options API in every program.
      const setup = project < 2 || (project < 11 && index < (project === 2 ? 14 : 13));
      if (setup) setupCount++;
      const initial = ordinal++;
      const file = `${directory}/src/Component${String(index).padStart(3, "0")}.vue`;
      local.push(file);
      const imports = [
        "import Shared from '../../../shared/Shared.vue';",
        "import type { Row } from '../../../shared/model';",
      ];
      const script = setup
        ? [
            '<script setup lang="ts">',
            "import { computed, ref } from 'vue';",
            ...imports,
            "const props = defineProps<{ row: Row }>();",
            `const count = ref(${initial});`,
            "const label = computed(() => props.row.title + count.value);",
            "function bump(): void { count.value += 1; }",
            "</script>",
          ]
        : [
            '<script lang="ts">',
            "import { defineComponent, type PropType } from 'vue';",
            ...imports,
            "export default defineComponent({",
            "  components: { Shared },",
            "  props: { row: { type: Object as PropType<Row>, required: true } },",
            `  data() { return { count: ${initial} }; },`,
            "  computed: { label(): string { return this.row.title + this.count; } },",
            "  methods: { bump(): void { this.count += 1; } },",
            "});",
            "</script>",
          ];
      files.set(
        file,
        [
          ...script,
          "<template>",
          "  <section>",
          '    <Shared :label="row.title" />',
          '    <button type="button" @click="bump">{{ count }}</button>',
          ...Array.from({ length: rows }, () => "    <p>{{ label }} {{ row.rank }}</p>"),
          "  </section>",
          "</template>",
          "",
        ].join("\n"),
      );
    }
    const primaryConfig = `${directory}/tsconfig.primary.json`;
    const settings = { extends: "../../tsconfig.json", include: ["src/**/*.vue"] };
    files.set(primaryConfig, json(settings));
    const config = `${directory}/tsconfig.vize.json`;
    files.set(
      config,
      json({
        ...settings,
        contentMappers: [{ package: "vize", extensions: [".vue"] }],
      }),
    );
    plans.push({ id, config, primaryConfig, local, sfcs: [...local, "shared/Shared.vue"].sort() });
  }
  return { files, projects: plans, sfcs, setupCount, optionsCount: sfcs - setupCount };
}
