import fs from "node:fs";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";

const root = new URL("./", import.meta.url);
const traceFile = new URL("./host-trace.jsonl", root);
let sequence = 0;
export const hostMetaId = `${fileURLToPath(new URL("./app/pages/host.vue", root)).replaceAll("\\", "/")}?macro=true`;
export const hostVirtualId = `\0qa:host-owned:${hostMetaId}`;
const relevant = (id: string) => id.includes("/pages/host.vue");
const sha256 = (code: string) => createHash("sha256").update(code).digest("hex");
function record(event: object) {
  fs.appendFileSync(traceFile, JSON.stringify({ sequence: ++sequence, ...event }) + "\n");
}
function environment(context: { environment?: { name?: string } }) {
  return context.environment?.name ?? null;
}

// These observation hooks return no replacement resolution, load or transform.
export const hostTrace = {
  name: "qa:observe-host-metadata",
  enforce: "pre" as const,
  resolveId: {
    order: "pre" as const,
    handler(this: object, id: string, importer: string | undefined) {
      if (relevant(id)) record({ phase: "request", id, importer: importer ?? null, environment: environment(this) });
    },
  },
  load: {
    order: "pre" as const,
    handler(this: object, id: string) {
      if (relevant(id)) record({ phase: "resolved-load", id, environment: environment(this) });
    },
  },
  transform: {
    order: "post" as const,
    handler(this: object, code: string, id: string) {
      if (relevant(id) && id.includes("macro=true")) {
        record({ phase: "transformed-macro", id, environment: environment(this), sha256: sha256(code), code });
      }
    },
  },
  configResolved(config: { plugins: { name: string }[] }) {
    record({ phase: "plugin-order", plugins: config.plugins.map(({ name }) => name) });
  },
};

export const hostMeta = {
  name: "qa:host-owned-page-metadata",
  enforce: "post" as const,
  resolveId: {
    order: "pre" as const,
    handler(this: object, id: string, importer: string | undefined) {
      if (relevant(id)) record({ phase: "host-resolver", id, importer: importer ?? null, matches: id === hostMetaId, environment: environment(this) });
      if (id === hostMetaId) return hostVirtualId;
    },
  },
  load(this: object, id: string) {
    if (id === hostVirtualId) {
      const code = 'const __nuxt_page_meta = { publicQa: "host-owned" }; export default __nuxt_page_meta;';
      record({ phase: "host-loader", id, environment: environment(this), sha256: sha256(code), code });
      return code;
    }
  },
};

// Capture the generated route module from Nuxt's VFS; it may have no disk file.
export function hostTraceModule(_: unknown, nuxt: any) {
  nuxt.hook("app:templatesGenerated", () => {
    for (const [id, code] of Object.entries(nuxt.vfs)) {
      if (id.endsWith("/routes.mjs") && typeof code === "string") {
        const digest = sha256(code);
        fs.writeFileSync(new URL(`./generated-routes-${digest}.mjs.txt`, root), code);
        record({ phase: "generated-routes", id, sha256: digest });
      }
    }
  });
  nuxt.hook("ready", () => record({ phase: "nuxt-options", scanPageMeta: nuxt.options.experimental.scanPageMeta, compatibilityVersion: nuxt.options.future.compatibilityVersion }));
}
