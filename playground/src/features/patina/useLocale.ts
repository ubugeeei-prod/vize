import { ref } from "vue";
import type { LocaleInfo } from "../../wasm/index";
import { loadWasm } from "../../wasm/index";

export type LocaleCode = "en" | "ja" | "zh";

const LOCALE_STORAGE_KEY = "vize-patina-locale";

/**
 * The opt-in catalog packages, fetched on first use: the WASM module has only
 * English built in, like every Vize binary.
 */
const catalogs: Record<
  Exclude<LocaleCode, "en">,
  () => Promise<{ default: Record<string, string> }>
> = {
  ja: () => import("@vizejs/locale-ja/messages.json"),
  zh: () => import("@vizejs/locale-zh/messages.json"),
};

/** Register `locale`'s catalog with the WASM module unless it already has it. */
async function ensureCatalog(locale: LocaleCode): Promise<void> {
  if (locale === "en") return;
  const wasm = await loadWasm();
  if (wasm.isLocaleRegistered(locale)) return;
  const catalog = await catalogs[locale]();
  wasm.registerLocale(locale, JSON.stringify(catalog.default));
}

export function useLocale(onLocaleChange: () => void) {
  const locales = ref<LocaleInfo[]>([
    { code: "en", name: "English" },
    { code: "ja", name: "日本語" },
    { code: "zh", name: "中文" },
  ]);

  const currentLocale = ref<LocaleCode>("en");

  /** Load the catalog of `locale`, then re-lint; on failure, lint in English. */
  function applyLocale(locale: LocaleCode) {
    ensureCatalog(locale)
      .catch((e) => console.warn(`Failed to load the ${locale} locale catalog:`, e))
      .finally(onLocaleChange);
  }

  /** Load saved locale preference from localStorage */
  function loadLocaleConfig() {
    try {
      const saved = localStorage.getItem(LOCALE_STORAGE_KEY);
      if (saved && ["en", "ja", "zh"].includes(saved)) {
        currentLocale.value = saved as LocaleCode;
        if (saved !== "en") applyLocale(currentLocale.value);
      }
    } catch (e) {
      console.warn("Failed to load locale config:", e);
    }
  }

  /** Save locale preference to localStorage */
  function saveLocaleConfig() {
    try {
      localStorage.setItem(LOCALE_STORAGE_KEY, currentLocale.value);
    } catch (e) {
      console.warn("Failed to save locale config:", e);
    }
  }

  /** Change locale and re-lint */
  function setLocale(locale: LocaleCode) {
    currentLocale.value = locale;
    saveLocaleConfig();
    applyLocale(locale);
  }

  return {
    locales,
    currentLocale,
    loadLocaleConfig,
    saveLocaleConfig,
    setLocale,
  };
}
