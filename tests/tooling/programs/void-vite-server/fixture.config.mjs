const health = (server) => {
  server.middlewares.use("/api/health", (_request, response) => {
    response.setHeader("Content-Type", "application/json");
    response.end(JSON.stringify({ owner: "vite-probe" }));
  });
};

export default {
  plugins: [
    { name: "owned-server-probe", configureServer: health, configurePreviewServer: health },
  ],
};
