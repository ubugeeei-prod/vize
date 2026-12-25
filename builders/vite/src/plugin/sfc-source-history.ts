// A dev load supplies authored text; the compiler sees the host pipeline's text.
// Retain only whether that pipeline rewrote it once the transform reaches Vize.
const sources = new WeakMap<object, Map<string, string | boolean>>();

export function recordSfcLoad(cache: object, file: string, source: string): void {
  let files = sources.get(cache);
  if (!files) sources.set(cache, (files = new Map()));
  files.set(file, source);
}

export function recordSfcTransform(cache: object, file: string, source: string): void {
  const files = sources.get(cache);
  const authored = files?.get(file);
  if (typeof authored === "string") files!.set(file, authored !== source);
}

export function wasSfcRewritten(cache: object, file: string): boolean {
  return sources.get(cache)?.get(file) === true;
}
