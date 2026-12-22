/**
 * The rows where another compiler owns the component and Vize must leave it
 * alone: JSX modules that no `include` hands to Vize, next to a parent SFC that
 * Vize compiles, and whole Vue 2.7 projects.
 */
export type ViteHost = "vue-jsx" | "vue-jsx-vapor" | "vue2";

export interface HostPlugin {
  /** The package that the runtime fixture installs, and what a config imports. */
  package: string;
  from: string;
}

export const HOST_PLUGINS: Readonly<Record<ViteHost, HostPlugin>> = {
  "vue-jsx": { package: "@vitejs/plugin-vue-jsx", from: "@vitejs/plugin-vue-jsx" },
  "vue-jsx-vapor": { package: "vue-jsx-vapor", from: "vue-jsx-vapor/vite" },
  vue2: { package: "@vitejs/plugin-vue2", from: "@vitejs/plugin-vue2" },
};

/** One authored mistake: `before` is replaced by `after` to make it. */
export interface HostMistake {
  before: string;
  after: string;
}

/** What each host refuses, besides the unfinished expression of the live edit. */
export function hostNegative(host: ViteHost, typed: boolean): HostMistake {
  if (host === "vue-jsx") return { before: "</button>", after: "</i>" };
  if (host === "vue-jsx-vapor") return { before: 'class="probe"', after: "class=" };
  const state = typed ? "const count = ref<number>(1);" : "const count = ref(1);";
  return { before: state, after: `${state} const count = 2;` };
}

const DEFAULT = '"雪🌸 default"';
const TEXT = '"</div> {{ raw }}"';

const jsxRoots = (label: string, boundary: boolean) => {
  const button = [
    '<button class="probe" title="雪🌸" onClick={() => count.value++}>',
    `      ${label} {count.value}`,
    "    </button>",
  ].join("\n");
  return boundary
    ? [
        "<>",
        `    ${button}`,
        "    {empty.map((item) => <p key={item}>{item}</p>)}",
        '    {count.value > 1 ? <p class="probe">{text}</p> : <p>idle</p>}',
        "    </>",
      ].join("\n")
    : button;
};

function vueJsx(typed: boolean, boundary: boolean): string[] {
  return [
    'import { defineComponent, ref } from "vue";',
    "export default defineComponent({",
    `  props: { label: { type: String, default: ${DEFAULT} } },`,
    "  setup(props) {",
    typed ? "    const count = ref<number>(1);" : "    const count = ref(1);",
    typed ? "    const empty: string[] = [];" : "    const empty = [];",
    `    const text = ${TEXT};`,
    `    return () => ${jsxRoots("{props.label}", boundary)};`,
    "  },",
    "});",
  ];
}

function vueJsxVapor(typed: boolean, boundary: boolean): string[] {
  return [
    'import { ref } from "vue";',
    `export default (props${typed ? ": { label?: string }" : ""}) => {`,
    typed ? "    const count = ref<number>(1);" : "    const count = ref(1);",
    typed ? "    const empty: string[] = [];" : "    const empty = [];",
    `    const text = ${TEXT};`,
    `    const label = () => props.label ?? ${DEFAULT};`,
    `    return ${jsxRoots("{label()}", boundary)};`,
    "};",
  ];
}

/** Vue 2.7 has script setup but no reactive destructuring, and one root per component. */
function vue2(typed: boolean, boundary: boolean): string[] {
  const button =
    '<button class="probe" title="雪🌸" @click="count++">{{ label }} {{ count }}</button>';
  return [
    typed ? '<script setup lang="ts">' : "<script setup>",
    'import { ref } from "vue";',
    typed
      ? `withDefaults(defineProps<{ label?: string }>(), { label: ${DEFAULT} });`
      : `defineProps({ label: { type: String, default: ${DEFAULT} } });`,
    typed ? "const count = ref<number>(1);" : "const count = ref(1);",
    typed ? "const empty: string[] = [];" : "const empty = [];",
    `const text = ${TEXT};`,
    "</script>",
    "<template>",
    ...(boundary
      ? [
          "  <div>",
          `    ${button}`,
          '    <p v-for="item in empty" :key="item">{{ item }}</p>',
          '    <p v-if="count > 1" class="probe">{{ text }}</p>',
          "    <p v-else>idle</p>",
          "  </div>",
        ]
      : [`  ${button}`]),
    "</template>",
    "<style scoped>",
    ".probe { color: rgb(1, 2, 3); }",
    "</style>",
  ];
}

export function hostComponent(host: ViteHost, typed: boolean, boundary: boolean): string {
  const component = { "vue-jsx": vueJsx, "vue-jsx-vapor": vueJsxVapor, vue2 }[host];
  return [...component(typed, boundary), ""].join("\n");
}

/** The entry of a page; every one mounts into `#app` and leaves it empty. */
export function pageEntry(host: ViteHost | null, vapor: boolean): string {
  if (host === "vue2")
    return `import Vue from "vue";
import App from "./App.vue";
const app = new Vue({ render: (h) => h(App) }).$mount();
document.getElementById("app").appendChild(app.$el);
globalThis.__v1Unmount = () => {
  app.$destroy();
  app.$el.remove();
};
`;
  const create = vapor ? "createVaporApp" : "createApp";
  return `import { ${create} } from "vue";
import App from "./App.vue";
const app = ${create}(App);
app.mount("#app");
globalThis.__v1Unmount = () => app.unmount();
`;
}
