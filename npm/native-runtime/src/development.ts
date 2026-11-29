import { createRequire } from "node:module";
import { readFileSync, realpathSync } from "node:fs";
import {
  createServer as createHttpServer,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from "node:http";
import path from "node:path";
import { createServer, type Plugin, type ViteDevServer } from "vite-plus";
import { buildNativeApplication, type NativeApplicationBuildResult } from "./build.js";
import { hasNativeStyleRules } from "./native-style.js";

const require = createRequire(import.meta.url);

/** Explicit local-development options for the experimental native host. */
export interface NativeDevelopmentOptions {
  /** Canonical application root; @default process.cwd() */
  readonly root?: string;
  /** Loopback listener port; zero chooses an available port. @default 0 */
  readonly port?: number;
  /** App-owned entry module. @default src/main.ts */
  readonly entry?: string;
  /** App-owned offline resource directory. @default ios/Resources */
  readonly output?: string;
}

/** Owned lifecycle and observed mode of an installed native development session. */
export interface NativeDevelopmentSession {
  readonly origin: string;
  readonly application: NativeApplicationBuildResult;
  readonly mode: string;
  readonly productionRuntime: boolean;
  readonly close: () => Promise<void>;
}

function nativeSourceAdmission(): Plugin {
  const native = require("@vizejs/native") as typeof import("@vizejs/native");
  function admit(file: string): void {
    const source = readFileSync(file, "utf8");
    const descriptor = native.parseSfc(source, { filename: file, includeAttrs: true });
    if (
      !descriptor.template ||
      !descriptor.scriptSetup ||
      descriptor.script ||
      descriptor.styles.length !== 1 ||
      descriptor.styles.some(({ content }) => hasNativeStyleRules(content))
    ) {
      throw new Error(
        "Native development requires canonical SFC sections and empty native styles.",
      );
    }
  }
  return {
    name: "vize-native-host:development-source-admission",
    enforce: "pre",
    transform(_source, id) {
      const file = id.split("?")[0]?.replace(/(\.vue)\.__vize_style_\d+\.[a-z]+$/, "$1");
      if (file?.endsWith(".vue")) admit(file);
      return undefined;
    },
    hotUpdate: {
      order: "pre",
      handler(options) {
        if (options.file.endsWith(".vue")) admit(options.file);
      },
    },
  };
}

function developmentHtml(): string {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Vize Native Development</title></head>
<body><script type="module" src="/@vize-native/development-entry"></script></body></html>`;
}

function nativeDevelopmentPage(listener: Server, entry: string): Plugin {
  return {
    name: "vize-native-runtime:development-page",
    resolveId(id) {
      if (id === "/@vize-native/development-entry") return "\0vize-native-development";
    },
    load(id) {
      if (id !== "\0vize-native-development") return;
      return `if (import.meta.hot) import.meta.hot.on("vite:error", finding => {
        globalThis.webkit?.messageHandlers?.vizeNative?.postMessage({ format: "vize.native-diagnostic", formatVersion: 1, code: "native-development-compile-failed", message: (finding.err?.message ?? "The native application could not compile.").slice(0, 4096) });
      });
      import(${JSON.stringify(entry)}).catch(() => {
        globalThis.webkit?.messageHandlers?.vizeNative?.postMessage({ format: "vize.native-diagnostic", formatVersion: 1, code: "native-development-load-failed", message: "The native development application could not be loaded." });
      });`;
    },
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        if (request.url !== "/") return next();
        const address = listener.address();
        if (
          !address ||
          typeof address === "string" ||
          request.headers.host !== `127.0.0.1:${address.port}`
        ) {
          response.statusCode = 400;
          response.end("Native development requires its explicit loopback origin.");
          return;
        }
        void server
          .transformIndexHtml("/", developmentHtml())
          .then((html) => {
            response.statusCode = 200;
            response.setHeader("Content-Type", "text/html; charset=utf-8");
            response.setHeader("Cache-Control", "no-store");
            response.setHeader(
              "Content-Security-Policy",
              [
                "default-src 'none'",
                "script-src 'self'",
                `connect-src 'self' ws://127.0.0.1:${address.port}`,
                "style-src 'self' 'unsafe-inline'",
                "base-uri 'none'",
                "frame-ancestors 'none'",
              ].join("; "),
            );
            response.end(html);
          })
          .catch((error: unknown) => next(error));
      });
      // Middleware integrations own their error response. Vite's default
      // middleware-mode handler logs an error and calls next without it.
      return () =>
        server.middlewares.use(
          (
            error: unknown,
            _request: IncomingMessage,
            response: ServerResponse,
            next: (error?: unknown) => void,
          ) => {
            if (response.headersSent) return next(error);
            response.statusCode = 500;
            response.setHeader("Content-Type", "text/plain; charset=utf-8");
            response.setHeader("Cache-Control", "no-store");
            response.end(
              error instanceof Error ? error.message : "Native development request failed.",
            );
          },
        );
    },
  };
}

async function closeListener(listener: Server): Promise<void> {
  if (!listener.listening) return;
  await new Promise<void>((resolve, reject) => {
    listener.close((error) => (error ? reject(error) : resolve()));
  });
}

async function closeDevelopment(server: ViteDevServer | undefined, listener: Server) {
  const results = await Promise.allSettled([server?.close(), closeListener(listener)]);
  const errors = results.flatMap((result) => (result.status === "rejected" ? [result.reason] : []));
  if (errors.length === 1) throw errors[0];
  if (errors.length)
    throw new AggregateError(errors, "Native development resources could not close.");
}

/**
 * Opens a loopback-only development server using the established SFC HMR path.
 * Template-only edits preserve component setup state. Script edits retain the
 * compiler plugin's explicit remount behavior. This does not qualify document
 * reload, reconnection, or physical-device networking.
 */
export async function startNativeDevelopment(
  options: NativeDevelopmentOptions = {},
): Promise<NativeDevelopmentSession> {
  const port = options.port ?? 0;
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new TypeError("Native development port must be an integer from zero through 65535.");
  }
  if (process.env.NODE_ENV === "production")
    throw new Error(
      "Native development requires a development runtime; production mode is refused.",
    );
  const application = await buildNativeApplication(options);
  const { default: vize } = await import("@vizejs/vite-plugin");
  const root = realpathSync(path.resolve(options.root ?? process.cwd()));
  const relativeEntry = path
    .relative(root, path.resolve(root, options.entry ?? "src/main.ts"))
    .split(path.sep)
    .join("/");
  if (relativeEntry.startsWith("../") || path.isAbsolute(relativeEntry))
    throw new Error("Native development requires an entry inside its application project.");
  const entry = "/" + relativeEntry;
  // Own the Node listener so port zero reaches the OS unchanged. The supported
  // Vite backend normalizes zero to its default port in server.listen().
  const listener = createHttpServer();
  let server: ViteDevServer | undefined;
  let closing: Promise<void> | undefined;
  const close = () => (closing ??= closeDevelopment(server, listener));
  try {
    server = await createServer({
      configFile: false,
      root,
      mode: "development",
      logLevel: "warn",
      plugins: [
        nativeSourceAdmission(),
        nativeDevelopmentPage(listener, entry),
        vize({
          configMode: false,
          isProduction: false,
          vapor: false,
          customRenderer: true,
          customElements: ["native-view", "native-text", "native-button"],
        }),
      ],
      resolve: { dedupe: ["vue"] },
      server: {
        host: "127.0.0.1",
        port,
        strictPort: true,
        cors: false,
        middlewareMode: true,
        hmr: { overlay: false, server: listener },
        fs: { allow: [root] },
      },
    });
    if (server.config.isProduction)
      throw new Error(
        "Native development requires a development runtime for state-preserving refresh.",
      );
    const middlewares = server.middlewares;
    listener.on("request", (request, response) => {
      middlewares(request, response, (error?: unknown) => {
        if (response.headersSent) {
          response.destroy();
          return;
        }
        response.statusCode = error ? 500 : 404;
        response.setHeader("Content-Type", "text/plain; charset=utf-8");
        response.setHeader("Cache-Control", "no-store");
        response.end(
          error instanceof Error ? error.message : "Native development resource not found.",
        );
      });
    });
    await new Promise<void>((resolve, reject) => {
      const failed = (error: Error) => reject(error);
      listener.once("error", failed);
      listener.listen({ host: "127.0.0.1", port }, () => {
        listener.off("error", failed);
        resolve();
      });
    });
    const address = listener.address();
    if (!address || typeof address === "string")
      throw new Error("Native development needs a TCP listener.");
    const origin = `http://127.0.0.1:${address.port}/`;
    return {
      origin,
      application,
      mode: server.config.mode,
      productionRuntime: server.config.isProduction,
      close,
    };
  } catch (error) {
    try {
      await close();
    } catch (cleanupError) {
      throw new AggregateError(
        [error, cleanupError],
        "Native development failed and cleanup failed.",
        { cause: error },
      );
    }
    throw error;
  }
}
