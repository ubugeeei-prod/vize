import type { TranslatedLocale } from "./rule-translations.ts";

export const tailwindModulePhrases: Record<TranslatedLocale, Record<string, string>> = {
  "zh-CN": {
    ["Vue SFC templates and configured helper calls in standalone JavaScript/TypeScript modules"]:
      "Vue SFC 模板，以及独立 JavaScript/TypeScript 模块中已配置的辅助函数调用",
    ["`linter.tailwind.callees` selects helpers such as `cn`. Unconfigured calls and allowed classes are ignored. No Tailwind CSS entry is required, and the rule offers no automatic fix."]:
      "通过 `linter.tailwind.callees` 指定 `cn` 等辅助函数。未配置的调用和允许的类名不会被报告。此规则无需 Tailwind CSS 入口，也不提供自动修复。",
    ["Vue SFC templates and configured class helper calls in standalone JavaScript/TypeScript modules, using the project's Tailwind v4 CSS entry"]:
      "Vue SFC 模板，以及独立 JavaScript/TypeScript 模块中已配置的类名 helper 调用；使用项目的 Tailwind v4 CSS 入口",
    ["The same opt-in rule checks configured helper calls in standalone JavaScript and TypeScript. With `linter.tailwind: { entry: './app.css', callees: ['cn'] }`, `export const badge = cn('p-2 p-4')` reports the authored `p-4`. Run `vize lint App.vue badge.ts` with the project's Tailwind v4 installed. Calls to other names, independent arguments and conditional branches stay separate; escaped strings and interpolation fragments are skipped. Options alone do not enable the rule, and no automatic edits are made."]:
      "同一条按需启用的规则也会检查独立 JavaScript 和 TypeScript 中配置的 helper。设置 `linter.tailwind: { entry: './app.css', callees: ['cn'] }` 后，`export const badge = cn('p-2 p-4')` 会在原始代码的 `p-4` 上报告诊断。安装项目所需的 Tailwind v4，然后运行 `vize lint App.vue badge.ts`。其他函数名、独立参数和条件分支分别处理；跳过带转义的字符串和插值中的不完整类名。仅设置选项不会启用规则，也不会自动修改代码。",
  },
  "pt-BR": {
    ["Vue SFC templates and configured helper calls in standalone JavaScript/TypeScript modules"]:
      "Modelos de SFC Vue e chamadas de funções configuradas em módulos JavaScript/TypeScript independentes",
    ["`linter.tailwind.callees` selects helpers such as `cn`. Unconfigured calls and allowed classes are ignored. No Tailwind CSS entry is required, and the rule offers no automatic fix."]:
      "`linter.tailwind.callees` seleciona funções como `cn`. Chamadas não configuradas e classes permitidas são ignoradas. Não exige uma entrada CSS do Tailwind e não oferece correção automática.",
    ["Vue SFC templates and configured class helper calls in standalone JavaScript/TypeScript modules, using the project's Tailwind v4 CSS entry"]:
      "Templates de SFC Vue e chamadas de helpers de classes configurados em módulos JavaScript/TypeScript independentes, usando a entrada CSS Tailwind v4 do projeto",
    ["The same opt-in rule checks configured helper calls in standalone JavaScript and TypeScript. With `linter.tailwind: { entry: './app.css', callees: ['cn'] }`, `export const badge = cn('p-2 p-4')` reports the authored `p-4`. Run `vize lint App.vue badge.ts` with the project's Tailwind v4 installed. Calls to other names, independent arguments and conditional branches stay separate; escaped strings and interpolation fragments are skipped. Options alone do not enable the rule, and no automatic edits are made."]:
      "A mesma regra opcional verifica helpers configurados em JavaScript e TypeScript independentes. Com `linter.tailwind: { entry: './app.css', callees: ['cn'] }`, `export const badge = cn('p-2 p-4')` gera um diagnóstico no `p-4` original. Instale o Tailwind v4 do projeto e execute `vize lint App.vue badge.ts`. Chamadas com outros nomes, argumentos independentes e ramos condicionais permanecem separados; strings com escapes e classes parciais em interpolações são ignoradas. As opções sozinhas não ativam a regra, e nenhuma edição automática é feita.",
  },
  fr: {
    ["Vue SFC templates and configured helper calls in standalone JavaScript/TypeScript modules"]:
      "Templates des SFC Vue et appels aux fonctions configurées dans les modules JavaScript/TypeScript autonomes",
    ["`linter.tailwind.callees` selects helpers such as `cn`. Unconfigured calls and allowed classes are ignored. No Tailwind CSS entry is required, and the rule offers no automatic fix."]:
      "`linter.tailwind.callees` sélectionne les fonctions comme `cn`. Les appels non configurés et les classes autorisées sont ignorés. Aucune entrée CSS Tailwind n’est requise et la règle ne propose pas de correction automatique.",
    ["Vue SFC templates and configured class helper calls in standalone JavaScript/TypeScript modules, using the project's Tailwind v4 CSS entry"]:
      "Templates de SFC Vue et appels de helpers de classes configurés dans des modules JavaScript/TypeScript autonomes, avec le point d’entrée CSS Tailwind v4 du projet",
    ["The same opt-in rule checks configured helper calls in standalone JavaScript and TypeScript. With `linter.tailwind: { entry: './app.css', callees: ['cn'] }`, `export const badge = cn('p-2 p-4')` reports the authored `p-4`. Run `vize lint App.vue badge.ts` with the project's Tailwind v4 installed. Calls to other names, independent arguments and conditional branches stay separate; escaped strings and interpolation fragments are skipped. Options alone do not enable the rule, and no automatic edits are made."]:
      "La même règle optionnelle vérifie les helpers configurés dans les modules JavaScript et TypeScript autonomes. Avec `linter.tailwind: { entry: './app.css', callees: ['cn'] }`, `export const badge = cn('p-2 p-4')` signale le `p-4` du code d’origine. Installez le Tailwind v4 du projet, puis exécutez `vize lint App.vue badge.ts`. Les appels à d’autres noms, les arguments indépendants et les branches conditionnelles restent séparés ; les chaînes avec échappements et les classes partielles des interpolations sont ignorées. Les options seules n’activent pas la règle et aucune modification automatique n’est effectuée.",
  },
};
