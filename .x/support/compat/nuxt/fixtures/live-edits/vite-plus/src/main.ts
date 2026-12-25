import { createApp, vaporInteropPlugin } from "vue";
import { createRouter, createWebHistory } from "vue-router";
import App from "./App.vue";
import index from "./pages/index.vue";
import vapor from "./pages/vapor.vue";

const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: "/", component: index },
    { path: "/vapor", component: vapor },
  ],
});
createApp(App).use(router).use(vaporInteropPlugin).mount("#app");
