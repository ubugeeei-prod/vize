import type { ContentMapperV1Binding } from "./content-mapper-bindings.ts";

// Corpus evidence for #13044. Each archive carries the complete enforced
// surface verdict and per-target requested, authored and checked file sets.
// This does not certify the five cases or a native-only mapper execution.
const shards = [
  [
    0,
    "real projects (vue-vben-admin, pinia, scalar, vue-native-core, varlet, splitpanes, vue-cal-v4)",
    "sha256:300a04125f2757e617653ea61a04b978fdc9d44a40a7cad2ecd041842633166c",
  ],
  [
    1,
    "real projects (hoppscotch, vue-tui, soybean-admin, muse-ui, vue-select, tailwind-config-viewer, airi)",
    "sha256:073b2115336f08bf1aa10a6623225664853c71b92fa1dfbee429cef2a6f88adb",
  ],
  [
    2,
    "real projects (element-plus, vue-termui, zy-player, inertia, vue-cropper, frappe-builder, vuefes-japan-speakers)",
    "sha256:63133247a434d0db167102accb12ecee5ca19bd29e666ed8bc4083b64727a69b",
  ],
  [
    3,
    "real projects (ant-design-vue, vue-element-admin, bootstrap-vue, gui-for-singbox, vue-draggable-next, vue-uploader, mobile-web-best-practice)",
    "sha256:f406cb2f85a027cae3d4e89dccf2cee002286b6ed6f884701c944a7d41cbce75",
  ],
  [
    4,
    "real projects (reka-ui, element, habitica, vue-fabric-editor, vue-js-modal, vant-demo, wave-ui)",
    "sha256:b3f40f006ad20a779528e2dfc153869e18951fc9674f8a24b0e3ac0c5164561b",
  ],
  [
    5,
    "real projects (primevue, lx-music-desktop, tiny-rdm, vue-grid-layout, vue-bits, vue-dropzone, dho-web-client)",
    "sha256:5089337a9ca8113147573c9c4c4c85b39300d1b3d925199e53ba1cbb340b2ecb",
  ],
  [
    6,
    "real projects (primevue-volt, uni-app, mealie, splayer, vue-netcore, multiple-select, vue3-admin-design)",
    "sha256:aa515bff5ea87875b283bc5f24fe52b8554b07a8fe411cbf075040b86c25c591",
  ],
  [
    7,
    "real projects (primevue-showcase, vue2-elm, mall-admin-web, vuelidate, vue-draggable-plus, alexandrie, vue3-antd-admin)",
    "sha256:b3f8874369f9616644acdddbf26300dd3f3f9c8e7c3a39348af325d457916053",
  ],
  [
    8,
    "real projects (vuetify, filebrowser, douyin, vuetorrent, tdesign, vue-fullpage-js, vue-core-vapor)",
    "sha256:005672ca9cc0578e9b2a81ddbffec6f01bdf296e883a2b7a78b63fe53259d203",
  ],
  [
    9,
    "real projects (naive-ui, docsify, vuestic-admin, vue-multiselect, epic-spinners, arco-design-pro-vue, vue-jsx-vapor)",
    "sha256:39174f4e3a46a9199ea439224126cb7c24cdefc1a0a80ddd6b6f506c728781bd",
  ],
  [
    10,
    "real projects (voicevox, dashy, vue-storefront, frpc-desktop, portal-vue, vue-datepicker, wakapi)",
    "sha256:b440c883e74466d8be1b496558701f1208d95d76d8bf602c38eca634a7c01296",
  ],
  [
    11,
    "real projects (elk, vue-devtools-v6, vue-virtual-scroller, v-charts, vuestic-ui, layoutit-grid, petite-vue)",
    "sha256:46527c20fbba01d83fd35175ea3e8a419ac3bc79936938acba0c1d9bca82e49a",
  ],
  [
    12,
    "real projects (misskey, vant, vue-echarts, music-website, piclist, jellyfin-vue, frontend-phpcon-do-website)",
    "sha256:154aab3d38b3d0669ed5f15d1a2f214d6fa6547ff9ced9a83e5cd559fc7dc198",
  ],
  [
    13,
    "real projects (directus, vuepress, gridea, vue-flow, vue-draggable-resizable, lew-ui, npmx)",
    "sha256:b8a08c6e3efbe13ca57cab429f9ba3b368b1e24c2bef9c2e80d9a623cd786894",
  ],
  [
    14,
    "real projects (motion-vue, automa, dbx, mavon-editor, pinry, vue-sonner, nuxt-ui)",
    "sha256:c7fc42c1049a243805132129cda501655bfd737bc5bd0af5ee1e60c5f2951ba3",
  ],
  [
    15,
    "real projects (shadcn-vue, vue-pure-admin, vue-material, nutui, vonic, element-plus-x, openvue)",
    "sha256:5b0198def1a549d73481f3225e03c2974372156d9688978941d055884706b6e6",
  ],
  [
    16,
    "real projects (inspira-ui, vue-manage-system, datav, nativescript-vue, laravel-breeze, vue-vine, vuefes-2025)",
    "sha256:963c2e7bf55ec488802c1463a72af0bae5f47b134a8dee5b014bf44b1241f39b",
  ],
  [
    17,
    "real projects (vue-charts, vitepress, buefy, sigma-file-manager, frappe-crm, vue-calendar, n8n)",
    "sha256:9ec81abf45dcd738fb3c1dfa61e64f558670e13ed682cb2207018f4c360904f2",
  ],
  [
    18,
    "real projects (vaul-vue, vux, cube-ui, gogocode, v-viewer, prevue)",
    "sha256:dfe542da3957925d2500701bfba0d9e7a7b33406e338fe89c18f6a2c9b4bcadf",
  ],
  [
    19,
    "real projects (vee-validate, koel, youtube-dl-gui, vue-chartjs, antares, bym-vue-echarts)",
    "sha256:8b29d58fe2bc12a81d695fdd44710fb03c2b7ca6bf9fdb27aa38f3e2afebf03f",
  ],
  [
    20,
    "real projects (create-vue, better-scroll, solidtime, vuesax, heyui, vue-apexcharts)",
    "sha256:4e4e236160a190e22aa71b906777f634a20c386e2f3aa077a254b41df04b7a59",
  ],
  [
    21,
    "real projects (vue-router, mint-ui, crater, cssgridgenerator, vue-data-ui, vue-lottie)",
    "sha256:66e5ea52a03c422b89d2fd8a5df6b0700ef4ace146f74a77659520633e64962e",
  ],
] as const;

export const realProjectBinding: ContentMapperV1Binding = {
  obligations: ["real-projects"],
  candidateSource: "b4d6872f0736a85d400774d923870922605b7b17",
  receipts: shards.map(([index, job, digest]) => ({
    workflow: ".github/workflows/real-project-matrix.yml",
    runId: 50587789211,
    runAttempt: 1,
    job,
    artifact: `real-project-matrix-${index}`,
    digest,
    steps: [
      "Build Vize CLI",
      "Install pinned typecheck baseline dependencies",
      "Exercise real projects with every core tool",
      "Enforce typechecker baseline divergence",
      "Enforce all real-project surface verdicts",
      "Upload shard report",
    ],
    cases: [],
    log: null,
  })),
};
