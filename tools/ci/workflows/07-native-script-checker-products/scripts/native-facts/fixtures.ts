export interface Fixture {
  readonly name: string;
  readonly source: string;
  readonly expected: "complete" | "syntax" | "external" | "container";
}
const grammarBodies = [
  "import {ref,computed,watch} from 'vue'; const source=ref(0); const next=computed(()=>source.value); watch(()=>next.value,()=>{});",
  "import {ref as r,computed as c} from 'vue'; export const source=r(0); const left=c(()=>right.value); const right=c(()=>left.value);",
  "const {deep:[definePageMeta],...rest}=input; function declared(){} class Declared{}",
  "const rendered='span'; const source=ref(0); const next=computed(()=>source.value);",
];
const ordinary =
  "import {ref as r,computed as c} from 'vue'; const source=r(0); const original=c(()=>source.value);";
const shadowBodies = [
  "const source=9; const next=c(()=>source.value);",
  "function c(){} const next=c(()=>source.value);",
  "const r=other; const local=r(1); const next=c(()=>local.value+source.value);",
  "import type {r} from 'types'; const local=r(1); const next=c(()=>local.value+source.value);",
  "import {computed as c} from 'vue'; const source=r(1); const next=c(()=>source.value);",
  "const {deep:[source],...rest}=other; const next=c(()=>source.value);",
];
const readBodies = [
  "const later=computed(()=>source.value); const source=ref(0);",
  "const source=ref(0); const next=(computed(()=>source.value)); watch(()=>source.value,()=>source.value);",
  "const source=ref(0); const next=computed((source)=>source.value);",
  "const source=ref(0); const next=computed(function(source){return source.value});",
  "const source=ref(0); const next=computed(()=>{const source=other;return source.value});",
  "const source=ref(0); const next=computed(()=>{{const source=other; source.value;} return source.value});",
  "const source=ref(0); const next=computed(()=>{if(flag){return source.value}else{return other}});",
  "const source=ref(0); const next=computed(()=>({[source.value]:source.value,...source.value}));",
  "const source=ref(0); const next=computed(()=>[source?.value, fn(source.value), source.value++]);",
  "const source=ref(0); const next=computed(()=>((source.value=source.value),!source.value));",
  "const source=ref(0); const next=computed(()=>source.value as number);",
  "const source=ref(0); const next=computed(()=>source.value satisfies number);",
  "const source=ref(0); const {x}=watchEffect(()=>source.value);",
  "const source=ref(0); watchEffect(); computed(()=>source.value);",
  "function watchEffect(){} const source=ref(0); watchEffect(()=>source.value);",
  "export default function computed(){} const source=ref(0); const next=computed(()=>source.value);",
];
export const fixtures: readonly Fixture[] = [
  ...["js", "jsx", "ts", "tsx"].flatMap((grammar) =>
    grammarBodies.map((body, index): Fixture => ({
      name: `grammar-${grammar}-${index}`,
      source: `<!--帧🧪-->\r\n<script lang='${grammar}'>${index === 3 && grammar.endsWith("x") ? body.replace("'span'", "<span/>") : body}</script>`,
      expected: "complete",
    })),
  ),
  ...shadowBodies.map((body, index): Fixture => ({
    name: `roles-${index}`,
    source: `<script lang='ts'>${ordinary}</script><script setup lang='ts'>${body}</script>`,
    expected: "complete",
  })),
  ...readBodies.map((body, index): Fixture => ({
    name: `reads-${index}`,
    source: `<script setup lang='ts'>${body}</script>`,
    expected: "complete",
  })),
  {
    name: "recovery-setup",
    source: "<script setup>const earlier=ref(0);const broken=</script>",
    expected: "syntax",
  },
  {
    name: "recovery-ordinary",
    source: "<script lang='ts'>export const earlier=ref(0);const broken=</script>",
    expected: "syntax",
  },
  {
    name: "recovery-ordinary-first",
    source:
      "<script lang='ts'>const broken=</script><script setup lang='ts'>const valid=1;</script>",
    expected: "syntax",
  },
  {
    name: "recovery-setup-second",
    source:
      "<script lang='ts'>const valid=1;</script><script setup lang='ts'>const broken=</script>",
    expected: "syntax",
  },
  {
    name: "external-ordinary",
    source: "<script src='./external.ts'></script><script setup>const valid=1;</script>",
    expected: "external",
  },
  {
    name: "external-setup",
    source: "<script setup src='./external.ts'></script>",
    expected: "external",
  },
  { name: "template-only", source: "<template><div>valid</div></template>", expected: "complete" },
  { name: "empty-script", source: "<script setup lang='ts'></script>", expected: "complete" },
  {
    name: "duplicate-ordinary",
    source: "<script>const one=1;</script><script>const two=2;</script>",
    expected: "container",
  },
  {
    name: "duplicate-setup",
    source: "<script setup>const one=1;</script><script setup>const two=2;</script>",
    expected: "container",
  },
];
export const cacheNames = [
  "equal-text-and-dialect",
  "complete-recovered-program-and-diagnostics",
  "independent-handle",
  "requested-profile-custody",
  "module-goal-alias-policy",
  "retained-parse-during-list-growth",
  "kept-parse-after-handle-drop",
  "reentrant-callback-custody",
] as const;
