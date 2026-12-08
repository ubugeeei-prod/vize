import vue from "@vitejs/plugin-vue";
import { playwright } from "@vitest/browser-playwright";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [
    vue(),
    {
      name: "fetch-stream-test-fixture",
      configureServer(server) {
        server.middlewares.use((request, response, next) => {
          if (!request.url?.startsWith("/__vize_fetch_stream__")) return next();
          response.statusCode = Number(
            new URL(request.url, "http://fixture.invalid").searchParams.get("status") ?? 200,
          );
          response.setHeader("Content-Type", "text/plain");
          response.write("first chunk");
          const timer = setTimeout(() => response.end("last chunk"), 30_000);
          response.on("close", () => clearTimeout(timer));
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
