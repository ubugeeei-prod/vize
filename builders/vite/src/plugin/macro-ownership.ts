import path from "node:path";
import { LEGACY_VIZE_PREFIX, VIZE_SSR_PREFIX } from "../virtual.ts";

const BROWSER_NULL_ID_PREFIX = "/@id/__x00__";
const VUE_MODULE_PATH = /\.vue(?:\.tsx?)?$/;

/**
 * Absolute file ids are the SDK's existing virtual macro protocol, even when
 * the file is missing and the host supplies the module's code. They cannot
 * distinguish another provider using the identical id. Other virtual
 * namespaces are outside that protocol and must keep their own load/transform.
 */
export function isForeignVueMacroRequest(id: string): boolean {
  let request: string;
  if (id.startsWith(LEGACY_VIZE_PREFIX)) request = id.slice(LEGACY_VIZE_PREFIX.length);
  else if (id.startsWith(VIZE_SSR_PREFIX)) request = id.slice(VIZE_SSR_PREFIX.length);
  else if (id.startsWith("\0")) request = id.slice(1);
  else if (id.startsWith(BROWSER_NULL_ID_PREFIX)) request = id.slice(BROWSER_NULL_ID_PREFIX.length);
  else return false;

  const queryStart = request.indexOf("?");
  if (queryStart < 0) return false;
  const file = request.slice(0, queryStart);
  if (!VUE_MODULE_PATH.test(file)) return false;

  // Match the native classifier's raw keys and first macro value. Decoding a
  // URLSearchParams here would admit encoded keys/values it does not recognize.
  const parts = request.slice(queryStart + 1).split("&");
  const macro = parts.find((part) => part === "macro" || part.startsWith("macro="));
  const definePage = parts.some((part) => part === "definePage" || part.startsWith("definePage="));
  if (macro !== "macro=true" && !definePage) return false;

  return !path.posix.isAbsolute(file) && !path.win32.isAbsolute(file);
}
