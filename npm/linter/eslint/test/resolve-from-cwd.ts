// Print where Node's actual ESM resolver resolves the specifier argument for a
// module in the working directory, the anchor the caller chooses.
import { pathToFileURL } from "node:url";

const [specifier] = process.argv.slice(2);
if (!specifier) throw new Error("usage: resolve-from-cwd.ts SPECIFIER");
const parent = pathToFileURL(`${process.cwd()}/`).href;
process.stdout.write(import.meta.resolve(specifier, parent));
