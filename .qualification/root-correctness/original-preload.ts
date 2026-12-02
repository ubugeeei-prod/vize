import assert from "node:assert/strict";
import path from "node:path";
import { lifetime } from "./deadline.ts";
import { installNativeObserver } from "./preload-observer.ts";

const binary = process.env.VIZE_LSP_BIN;
const output = process.env.VIZE_ROOT_OBSERVER_EVIDENCE;
assert.ok(binary && output && path.isAbsolute(output));
installNativeObserver(
  lifetime(),
  binary,
  path.join(output, "original-native-mirrors", String(process.pid)),
);
