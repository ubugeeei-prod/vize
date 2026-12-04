import vue from "@vitejs/plugin-vue";
import { playwright } from "@vitest/browser-playwright";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [
    vue(),
    {
      name: "router-history-test-page",
      configureServer(server) {
        server.middlewares.use((request, response, next) => {
          if (!request.url?.startsWith("/__vize_router_test__")) return next();
          response.setHeader("Content-Type", "text/html");
          response.end("<!doctype html><title>Router history test</title>");
        });
      },
    },
  ],
  test: {
    include: ["src/**/*.test.ts"],
    browser: {
      enabled: true,
      headless: true,
      provider: playwright(),
      instances: [{ browser: "chromium" }],
    },
  },
});
