import { createRequire } from "node:module";
import path from "node:path";

const require = createRequire(path.join(process.cwd(), "package.json"));
const native = require("@vizejs/native") as { readonly getNativeBuildToken: () => string };
console.log(JSON.stringify({ token: native.getNativeBuildToken() }));
