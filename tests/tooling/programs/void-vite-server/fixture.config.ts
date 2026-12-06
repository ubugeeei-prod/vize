import type { PreviewServer, UserConfig, ViteDevServer } from "vite";

const health = (server: ViteDevServer | PreviewServer) => {
  server.middlewares.use("/api/health", (_request, response) => {
    response.setHeader("Content-Type", "application/json");
    response.end(JSON.stringify({ owner: "vite-probe" }));
  });
};

export default {
  plugins: [
    { name: "owned-server-probe", configureServer: health, configurePreviewServer: health },
  ],
} satisfies UserConfig;
