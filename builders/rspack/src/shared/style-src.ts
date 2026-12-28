/** Keep package imports starting with # and split only the authored request. */
export function splitStyleSrc(src: string) {
  const start = src.search(/(?!^)[?#]/);
  return start < 0
    ? { request: src, suffix: "" }
    : { request: src.slice(0, start), suffix: src.slice(start) };
}

/** Both native passes must see identical expressions, even inside CSS strings. */
export function escapeStyleEnd(css: string): string {
  return css.replace(/<(?=\/style)/gi, "<\\");
}
