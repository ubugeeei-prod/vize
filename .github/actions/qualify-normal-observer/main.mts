import { initializeBudget } from "./budget.ts";
import { finalizeArchive } from "./archive.ts";
const phase = process.env.INPUT_PHASE;
if (phase === "initialize") initializeBudget();
else if (phase === "finalize") {
  const ref = process.env.GITHUB_ACTION_REF;
  if (!ref || !/^[a-f0-9]{40}$/u.test(ref)) throw new Error("exact action source required");
  await finalizeArchive(ref);
} else throw new Error("unknown fixed observer phase");
