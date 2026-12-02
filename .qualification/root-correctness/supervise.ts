import path from "node:path";
import { captured, ROOT } from "./common.ts";
// Keep an asynchronous outer supervisor even if an unchanged client performs
// its original synchronous --version probe. Its whole worker shares the same
// immutable job deadline; the worker owns active native-session EOF cleanup.
await captured(
  process.execPath,
  [path.join(ROOT, ".qualification/root-correctness/run.ts")],
  ROOT,
  "complete-lsp-controller",
  process.env,
  { graceMs: 60_000 },
);
