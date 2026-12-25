/**
 * Drop the stylesheet links under the build assets directory that the dev
 * server cannot serve. `servesFile` answers for a path relative to the served
 * root; without it only the known request shapes are kept.
 */
export function sanitizeNuxtDevStylesheetLinks(
  html: string,
  buildAssetsDir = "/_nuxt/",
  servesFile?: (path: string) => boolean,
): string {
  function normalizeUrlPrefix(value: string): string {
    const withLeadingSlash = value.startsWith("/") ? value : `/${value}`;
    return withLeadingSlash.endsWith("/") ? withLeadingSlash : `${withLeadingSlash}/`;
  }

  const normalizedAssetsDir = normalizeUrlPrefix(buildAssetsDir);
  const seenHrefs = new Set<string>();

  function decodePathPart(pathPart: string): string {
    try {
      return decodeURIComponent(pathPart);
    } catch {
      return pathPart;
    }
  }

  function hasUnsafePathSegment(pathPart: string): boolean {
    return pathPart.split(/[\\/]/).some((segment) => segment === "..");
  }

  /** A `<style src>` module: the src stylesheet, with a style query naming its SFC. */
  function isSfcStyleSrcModule(pathPart: string, query: string): boolean {
    if (!/\.(?:css|scss|sass|less|styl|stylus)$/i.test(pathPart)) return false;
    // The query comes from an HTML attribute.
    const params = new URLSearchParams(query.replaceAll("&amp;", "&"));
    return (
      params.has("vue") &&
      params.get("type") === "style" &&
      (params.get("vize-file")?.endsWith(".vue") ?? false)
    );
  }

  function isAllowedNuxtDevStylesheetPath(pathPart: string, query: string): boolean {
    return (
      isSfcStyleSrcModule(pathPart, query) ||
      pathPart.startsWith("@fs/") ||
      pathPart.startsWith("@id/") ||
      pathPart.startsWith("assets/") ||
      pathPart.startsWith("virtual:") ||
      /^(?:[^/\\]+\/)*[^/\\]+\.vue\.__vize_style_\d+\.css$/i.test(pathPart) ||
      /^__[\w.-]+\.css$/i.test(pathPart) ||
      /^[\w.-]+\.css$/i.test(pathPart)
    );
  }

  function shouldKeepHref(href: string): boolean {
    if (seenHrefs.has(href)) {
      return false;
    }
    seenHrefs.add(href);

    if (!href.startsWith(normalizedAssetsDir)) {
      return true;
    }

    const [pathAndQuery] = href.slice(normalizedAssetsDir.length).split("#");
    const [pathPart, query = ""] = pathAndQuery.split("?", 2);
    const decodedPath = decodePathPart(pathPart);

    if (decodedPath.includes("\0") || hasUnsafePathSegment(decodedPath)) {
      return false;
    }

    return isAllowedNuxtDevStylesheetPath(decodedPath, query) || servesFile?.(decodedPath) === true;
  }

  return html.replace(
    /<link\b(?=[^>]*\brel=(["'])stylesheet\1)[^>]*\bhref=(["'])(.*?)\2[^>]*>/gi,
    (tag, _relQuote, _hrefQuote, href) => (shouldKeepHref(href) ? tag : ""),
  );
}
