"use strict";

// Vize's native binding ships English only. Japanese and Chinese messages
// come from the opt-in @vizejs/locale-ja / @vizejs/locale-zh packages. Before
// a call asks for one of them, find the package and hand its catalog to the
// binding's registerLocale. Without the package, warn once and let the call
// fall back to English.

const fs = require("node:fs");
const { createRequire } = require("node:module");
const path = require("node:path");

/** `Locale::parse` aliases of each opt-in locale. */
const LOCALE_CODES = {
  ja: "ja",
  "ja-jp": "ja",
  japanese: "ja",
  zh: "zh",
  "zh-cn": "zh",
  "zh-hans": "zh",
  chinese: "zh",
};
const LOCALE_NAMES = { ja: "Japanese", zh: "Chinese" };

const ready = new Set();
const settled = new Set();

/** The opt-in locale `value` names, or `null` for English and unknown values. */
function optInLocale(value) {
  return typeof value === "string" ? (LOCALE_CODES[value.toLowerCase()] ?? null) : null;
}

/** The catalog of `code`, read from VIZE_LOCALE_DIR or resolved from `bases`. */
function readCatalog(code, bases) {
  const dir = process.env.VIZE_LOCALE_DIR;
  const candidates = dir
    ? [path.join(dir, `${code}.json`), path.join(dir, "@vizejs", `locale-${code}`, "messages.json")]
    : [];
  for (const base of bases) {
    if (typeof base !== "string" || base === "") continue;
    try {
      const requireFrom = createRequire(path.join(path.resolve(base), "noop.js"));
      candidates.push(requireFrom.resolve(`@vizejs/locale-${code}/messages.json`));
    } catch {
      // Not resolvable from this base; try the next one.
    }
  }
  for (const candidate of candidates) {
    try {
      return fs.readFileSync(candidate, "utf8");
    } catch {
      // Unreadable; try the next candidate.
    }
  }
  return null;
}

/** The one-line notice for a requested locale whose package is missing. */
function missingCatalogWarning(code) {
  return (
    `[vize] Locale "${code}" needs @vizejs/locale-${code}; ` +
    `install it to see ${LOCALE_NAMES[code]} messages. Using English.`
  );
}

/**
 * Make the locale `value` names available to `binding`, resolving its
 * package from `bases` and then from @vizejs/native itself. Each locale is
 * looked up at most once per process. With `warn`, a missing package prints
 * one notice to stderr.
 */
function ensureLocale(binding, value, bases, warn) {
  const code = optInLocale(value);
  if (code === null || ready.has(code) || settled.has(code)) return;
  if (typeof binding.registerLocale !== "function") return;
  settled.add(code);
  if (binding.isLocaleRegistered(code)) {
    ready.add(code);
    return;
  }
  const catalog = readCatalog(code, [...bases, __dirname]);
  if (
    (catalog !== null && binding.registerLocale(code, catalog)) ||
    binding.isLocaleRegistered(code)
  ) {
    ready.add(code);
  } else if (warn) {
    process.stderr.write(`${missingCatalogWarning(code)}\n`);
  }
}

/** `settings.vize.locale` of the oxlint root config file. */
function oxlintLocale(rootJson, cwd) {
  if (typeof rootJson !== "string" || rootJson === "") return undefined;
  try {
    // `rootJson` names the oxlint root config file, relative to `cwd`.
    const source = fs.readFileSync(path.resolve(cwd, rootJson), "utf8");
    if (!source.includes("locale")) return undefined;
    try {
      return JSON.parse(source)?.settings?.vize?.locale;
    } catch {
      // JSONC: the native side parses it; only the locale name matters here.
      return /"locale"\s*:\s*"([A-Za-z-]+)"/u.exec(source)?.[1];
    }
  } catch {
    return undefined;
  }
}

/** Wrap the binding calls that take a locale so its catalog is loaded first. */
function wrapLocaleCalls(binding) {
  const lintPatinaSfc = binding.lintPatinaSfc;
  if (typeof lintPatinaSfc === "function") {
    binding.lintPatinaSfc = function (source, options) {
      ensureLocale(binding, options?.locale, [process.cwd()], true);
      return lintPatinaSfc(source, options);
    };
  }
  const lintOxlintHtml = binding.lintOxlintHtml;
  if (typeof lintOxlintHtml === "function") {
    binding.lintOxlintHtml = function (options) {
      const cwd = typeof options?.cwd === "string" ? options.cwd : process.cwd();
      ensureLocale(binding, oxlintLocale(options?.rootJson, cwd), [cwd], true);
      return lintOxlintHtml(options);
    };
  }
  // `runCli` stays the addon's own export: the CLI resolves the catalog
  // package from the project itself and prints the notice when it is missing.
  return binding;
}

module.exports = { wrapLocaleCalls, missingCatalogWarning };
