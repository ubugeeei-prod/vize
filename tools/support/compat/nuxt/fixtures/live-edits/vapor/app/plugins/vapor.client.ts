import { vaporInteropPlugin } from "vue";

export default defineNuxtPlugin(({ vueApp }) => {
  vueApp.use(vaporInteropPlugin);
});
