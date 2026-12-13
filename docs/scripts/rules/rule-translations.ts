import { tailwindModulePhrases } from "./tailwind-module-notes.ts";
import { chinesePackets, chineseShared } from "./category-locales/zh-index.ts";
import { frenchPackets, frenchShared } from "./category-locales/fr-index.ts";
import { portuguesePackets, portugueseShared } from "./category-locales/pt-index.ts";
import { chineseVue0 } from "./vue-locales/zh-0.ts";
import { chineseVue1 } from "./vue-locales/zh-1.ts";
import { chineseVue2, chineseVueNotes } from "./vue-locales/zh-2.ts";
import { frenchVue0 } from "./vue-locales/fr-0.ts";
import { frenchVue1 } from "./vue-locales/fr-1.ts";
import { frenchVue2, frenchVueNotes } from "./vue-locales/fr-2.ts";
import { portugueseVue0 } from "./vue-locales/pt-0.ts";
import { portugueseVue1 } from "./vue-locales/pt-1.ts";
import { portugueseVue2, portugueseVueNotes } from "./vue-locales/pt-2.ts";
import { commonVueText } from "./rule-phrases.ts";
import type { RuleLocale } from "./rule-groups.ts";
import { catalogueAdditionNotes, catalogueAdditionPackets } from "./catalogue-additions-locales.ts";
import { compatibilityPackets } from "./compatibility-locales.ts";
import { configuredPackets } from "./compatibility-configured-locales.ts";
import { consistentTypeImportsPhrases } from "./consistent-type-imports-notes.ts";

export type TranslatedLocale = Exclude<RuleLocale, "en" | "ja">;
type Packet = readonly [purpose: string, bad: string, good: string];

const vuePackets: Record<TranslatedLocale, Record<string, Packet>> = {
  "zh-CN": {
    ...chineseVue0,
    ...chineseVue1,
    ...chineseVue2,
    ...catalogueAdditionPackets["zh-CN"],
    ...compatibilityPackets["zh-CN"],
    ...configuredPackets["zh-CN"],
  },
  "pt-BR": {
    ...portugueseVue0,
    ...portugueseVue1,
    ...portugueseVue2,
    ...catalogueAdditionPackets["pt-BR"],
    ...compatibilityPackets["pt-BR"],
    ...configuredPackets["pt-BR"],
  },
  fr: {
    ...frenchVue0,
    ...frenchVue1,
    ...frenchVue2,
    ...catalogueAdditionPackets.fr,
    ...compatibilityPackets.fr,
    ...configuredPackets.fr,
  },
};
const otherPackets: Record<TranslatedLocale, Record<string, Packet>> = {
  "zh-CN": chinesePackets,
  "pt-BR": portuguesePackets,
  fr: frenchPackets,
};
const phrases: Record<TranslatedLocale, Map<string, string>> = {
  "zh-CN": new Map([
    ...commonVueText("zh-CN"),
    ...Object.entries(chineseShared),
    ...Object.entries(chineseVueNotes),
    ...Object.entries(catalogueAdditionNotes["zh-CN"]),
    ...Object.entries(consistentTypeImportsPhrases["zh-CN"]),
    ...Object.entries(tailwindModulePhrases["zh-CN"]),
  ]),
  "pt-BR": new Map([
    ...commonVueText("pt-BR"),
    ...Object.entries(portugueseShared),
    ...Object.entries(portugueseVueNotes),
    ...Object.entries(catalogueAdditionNotes["pt-BR"]),
    ...Object.entries(consistentTypeImportsPhrases["pt-BR"]),
    ...Object.entries(tailwindModulePhrases["pt-BR"]),
  ]),
  fr: new Map([
    ...commonVueText("fr"),
    ...Object.entries(frenchShared),
    ...Object.entries(frenchVueNotes),
    ...Object.entries(catalogueAdditionNotes.fr),
    ...Object.entries(consistentTypeImportsPhrases.fr),
    ...Object.entries(tailwindModulePhrases.fr),
  ]),
};

/** Translated prose for one rule. Missing text fails generation instead of shipping English. */
export function ruleTranslator(id: string, locale: TranslatedLocale, project: boolean) {
  const packet = (!project && id.startsWith("vue/") ? vuePackets : otherPackets)[locale][id];
  if (!packet) throw new Error(`${locale}: missing translated explanation for ${id}`);
  const known = phrases[locale];
  const line = (text: string) => {
    const translated = known.get(text);
    if (translated === undefined) throw new Error(`${locale} ${id}: untranslated text: ${text}`);
    return translated;
  };
  /** Translate prose lines; fenced code, headings' code and blank lines stay exact. */
  const block = (text: string) => {
    let fence = false;
    return text
      .split("\n")
      .map((source) => {
        if (source.startsWith("```")) {
          fence = !fence;
          return source;
        }
        if (fence || !source.trim() || /^`[^`]+`$/.test(source)) return source;
        if (known.has(source)) return line(source);
        const heading = source.match(/^(#+ )(.+)$/);
        return heading ? `${heading[1]}${line(heading[2])}` : line(source);
      })
      .join("\n");
  };
  return { purpose: packet[0], bad: packet[1], good: packet[2], line, block };
}

export function hasTranslatedPhrase(locale: TranslatedLocale, text: string) {
  return phrases[locale].has(text);
}
