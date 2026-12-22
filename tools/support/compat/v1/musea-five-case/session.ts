import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { isEntrypoint } from "../../../command-runtime.ts";
import { openDevServer, type ViteServed, type ViteUpdate } from "../vite-five-case/dev-server.ts";
import { MUSEA_VARIANTS } from "./plan.ts";

/** What the gallery's client gets: each art it lists, and the first variant's module. */
export interface MuseaServed {
  arts: { title: string; variants: string[] }[];
  module: ViteServed;
}
export interface MuseaSession {
  positive: MuseaServed;
  malformed: MuseaServed & {
    message: ViteUpdate;
    /** Vite's overlay, when a module failed rather than the art file. */
    overlay: ViteUpdate | null;
    /** What the terminal says of the edit. */
    terminal: string[];
  };
  repaired: MuseaServed & { message: ViteUpdate };
}

/** One running gallery and one connected client: serve, break the art file, repair it. */
export async function runMuseaSession(
  root: string,
  file: string,
  malformed: string,
): Promise<MuseaSession> {
  const authored = readFileSync(file, "utf8");
  const terminal: string[] = [];
  const report = (...args: unknown[]) => void terminal.push(args.map(String).join(" "));
  Object.assign(console, { log: () => {}, warn: report, error: report });
  const { request, next, save, close } = await openDevServer(root);
  try {
    const variant = MUSEA_VARIANTS.positive[0];
    const query = new URLSearchParams({ art: file, variant });
    const preview = await request(`/__musea__/preview-module?${query}`);
    const imported = (served: ViteServed, kind: string) =>
      [...served.code!.matchAll(/(?:from|import) "(\/@id\/__x00__[^"]+)"/gu)]
        .map((match) => match[1]!)
        .filter((url) => url.startsWith(`/@id/__x00__${kind}:`));
    const [artUrl] = imported(preview, "musea-art");
    assert.ok(artUrl, "the preview imports its art file");
    // Vue 3 compiles each variant to a module; Vue 2 keeps their templates in the art's own.
    const variants = imported(await request(artUrl), "musea-variant");
    const url = variants.find((item) => item.includes(encodeURIComponent(variant))) ?? artUrl;
    const served = async (): Promise<MuseaServed> => {
      const { code } = await request("/__musea__/api/arts");
      const arts = JSON.parse(code!) as {
        metadata: { title: string };
        variants: { name: string }[];
      }[];
      return {
        arts: arts.map((art) => ({
          title: art.metadata.title,
          variants: art.variants.map(({ name }) => name),
        })),
        module: await request(`${url}${url.includes("?") ? "&" : "?"}t=${Date.now()}`),
      };
    };
    const positive = await served();
    terminal.length = 0;
    const broken = await save(file, malformed);
    const refused = await served();
    const failed = refused.module.error !== null;
    const overlay = failed ? await next(({ type }) => type === "error") : null;
    const said = [...new Set(terminal)];
    const message = await save(file, authored);
    return {
      positive,
      malformed: { ...refused, message: broken, overlay, terminal: said },
      repaired: { ...(await served()), message },
    };
  } finally {
    await close();
  }
}

if (isEntrypoint(import.meta.url)) {
  const [root, file, malformed, output] = process.argv.slice(2);
  assert.ok(root && file && malformed && output);
  const session = await runMuseaSession(root, file, readFileSync(malformed, "utf8"));
  writeFileSync(output, JSON.stringify(session), { flag: "wx" });
}
