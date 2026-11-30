import fs from "node:fs";
import path from "node:path";

import type { Json } from "../router-experimental-transport.ts";

export function replaceExpected(value: Json, key: "version" | "revision", expected: number): Json {
  if (Array.isArray(value)) return value.map((entry) => replaceExpected(entry, key, expected));
  if (value !== null && typeof value === "object")
    return Object.fromEntries(
      Object.entries(value).map(([name, entry]) => [
        name,
        name === key ? expected : replaceExpected(entry, key, expected),
      ]),
    );
  return value;
}

/**
 * With `VIZE_GOLDEN_CAPTURE=DIR` set, hand the session's actual queries to
 * `tools/commands/fixtures/canon-goldens.ts` and answer `true`: a capture run
 * writes the first queries of each variant and compares none of them.
 */
export function captureRouterQueries(
  variant: string,
  kind: "valid" | "invalid",
  actual: { generated: string; requests: Json; resolved: Json },
): boolean {
  const directory = process.env.VIZE_GOLDEN_CAPTURE;
  if (!directory) return false;
  fs.mkdirSync(directory, { recursive: true });
  const file = path.join(directory, `router.${variant}.${kind}.json`);
  if (!fs.existsSync(file)) fs.writeFileSync(file, `${JSON.stringify(actual, null, 2)}\n`);
  return true;
}
