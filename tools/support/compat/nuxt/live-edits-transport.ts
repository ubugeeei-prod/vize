// Retain the actual HMR transport and served leaf modules when an oracle fails.
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { Page } from "./host-types.ts";

const sha = (raw: Buffer) => createHash("sha256").update(raw).digest("hex");
const publicUrl = (raw: string) => {
  const url = new URL(raw);
  url.username = url.password = "";
  url.searchParams.delete("token");
  return url.toString();
};

export function captureLiveTransport(page: Page, artifacts: string): () => Promise<void> {
  const frames: unknown[] = [];
  const modules: unknown[] = [];
  const pending: Promise<void>[] = [];
  let frameBytes = 0;
  let moduleBytes = 0;
  let omittedFrames = 0;
  let omittedModules = 0;
  page.on("websocket", (socket) => {
    socket.on("framereceived", ({ payload }) => {
      const raw = Buffer.from(payload);
      if (frames.length >= 512 || frameBytes + raw.length > 1024 * 1024) {
        omittedFrames++;
        return;
      }
      frameBytes += raw.length;
      frames.push({
        at: performance.now(),
        url: publicUrl(socket.url()),
        payload: raw.toString("utf8"),
        bytes: raw.length,
        sha256: sha(raw),
      });
    });
  });
  page.on("response", (response) => {
    if (!/\/components\/LiveLeaf\.vue(?:\?|$)/u.test(response.url())) return;
    if (pending.length >= 32) {
      omittedModules++;
      return;
    }
    pending.push(
      (async () => {
        const url = publicUrl(response.url());
        try {
          if (!response.text) throw new Error("Response text API is unavailable");
          const raw = Buffer.from(await response.text());
          if (moduleBytes + raw.length > 4 * 1024 * 1024) {
            omittedModules++;
            return;
          }
          moduleBytes += raw.length;
          modules.push({
            at: performance.now(),
            url,
            status: response.status(),
            body: raw.toString("utf8"),
            bytes: raw.length,
            sha256: sha(raw),
          });
        } catch (error) {
          modules.push({ url, error: error instanceof Error ? error.message : String(error) });
        }
      })(),
    );
  });
  return async () => {
    await Promise.allSettled(pending);
    fs.writeFileSync(
      path.join(artifacts, "transport.json"),
      JSON.stringify({ frames, modules, omittedFrames, omittedModules }, null, 2) + "\n",
    );
  };
}
