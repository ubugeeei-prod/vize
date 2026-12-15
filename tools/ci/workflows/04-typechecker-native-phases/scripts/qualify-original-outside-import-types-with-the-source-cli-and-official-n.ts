import { requiredEnv } from "../../../lib/scripts/files.ts";
import { originalNativeBinary } from "./outside-import-captures.ts";

process.stdout.write(originalNativeBinary(requiredEnv("VIZE_TYPECHECK_REGRESSION_CAPTURE")));
