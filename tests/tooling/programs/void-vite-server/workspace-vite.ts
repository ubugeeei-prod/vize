// A real workspace Vite process supplies the listener/URL protocol. The full
// Void workflow separately exercises its pinned stock CLI and native compiler.
import { createServer, preview } from "vite";

const [mode, ...args] = process.argv.slice(2);
const host = args[args.indexOf("--host") + 1];
const port = Number(args[args.indexOf("--port") + 1]);
const options = { root: process.cwd(), server: { host, port }, preview: { host, port } };
if (mode !== "dev" && mode !== "preview") throw new Error(`Unsupported Vite mode: ${mode}`);
const server =
  mode === "preview" ? await preview(options) : await (await createServer(options)).listen();
server.printUrls();
