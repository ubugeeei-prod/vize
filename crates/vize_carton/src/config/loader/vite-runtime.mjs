// This dependency-free projection is also embedded by the native config loader.
import { resolve } from "node:path";
import { createVueOptionValidator } from "./vite-runtime-validation.js";

// Generated validation subset of npm/cli/schemas/vize.config.schema.json.
// The canonical Vue options reuse every existing native section except retired config inheritance.
// The source law compares every retained schema rule with the authoritative native schema.
const vueOptionSchema = JSON.parse("{\"type\":\"object\",\"properties\":{\"name\":{\"type\":\"string\"},\"compiler\":{\"$ref\":\"#/definitions/CompilerConfig\"},\"experimentals\":{\"type\":\"object\",\"additionalProperties\":{\"oneOf\":[{\"type\":\"boolean\"},{\"type\":\"object\",\"additionalProperties\":true},{\"type\":\"null\"}]}},\"dialect\":{\"type\":\"string\",\"enum\":[\"vue\",\"petite-vue\"]},\"vite\":{\"$ref\":\"#/definitions/VitePluginConfig\"},\"musea\":{\"$ref\":\"#/definitions/MuseaConfig\"},\"typeChecker\":{\"$ref\":\"#/definitions/TypeCheckerConfig\"},\"linter\":{\"$ref\":\"#/definitions/LinterConfig\"},\"formatter\":{\"$ref\":\"#/definitions/FormatterConfig\"},\"languageServer\":{\"$ref\":\"#/definitions/LanguageServerConfig\"},\"globalTypes\":{\"$ref\":\"#/definitions/GlobalTypesConfig\"},\"files\":{\"type\":\"array\",\"items\":{\"type\":\"string\"}},\"ignores\":{\"type\":\"array\",\"items\":{\"type\":\"string\"}},\"basePath\":{\"type\":\"string\"},\"lib\":{\"$ref\":\"#/definitions/LibConfig\"},\"compile\":{\"$ref\":\"#/definitions/CompilerConfig\"},\"typeCheck\":{\"$ref\":\"#/definitions/TypeCheckerConfig\"},\"fmt\":{\"$ref\":\"#/definitions/FormatterConfig\"},\"lint\":{\"type\":\"object\",\"required\":[\"jsPlugins\",\"plugins\",\"rules\",\"settings\"],\"properties\":{\"jsPlugins\":{\"type\":\"array\",\"items\":{\"type\":\"string\"}},\"plugins\":{\"type\":\"array\",\"items\":{\"type\":\"string\"}},\"rules\":{\"type\":\"object\",\"additionalProperties\":true},\"settings\":{\"type\":\"object\",\"additionalProperties\":true},\"ignorePatterns\":{\"type\":\"array\",\"items\":{\"type\":\"string\"}},\"overrides\":{\"type\":\"array\"}},\"additionalProperties\":true},\"version\":{\"$ref\":\"#/definitions/VueVersion\"},\"entries\":{\"type\":\"array\",\"items\":{\"type\":\"object\",\"properties\":{\"name\":{\"type\":\"string\"},\"basePath\":{\"type\":\"string\"},\"files\":{\"type\":\"array\",\"items\":{\"type\":\"string\"}},\"ignores\":{\"type\":\"array\",\"items\":{\"type\":\"string\"}},\"compiler\":{\"$ref\":\"#/definitions/CompilerConfig\"},\"linter\":{\"$ref\":\"#/definitions/LinterConfig\"}},\"additionalProperties\":false}}},\"additionalProperties\":false,\"definitions\":{\"CompilerConfig\":{\"type\":\"object\",\"properties\":{\"script\":{\"type\":\"object\",\"properties\":{\"propsDestructure\":{\"oneOf\":[{\"type\":\"boolean\"},{\"type\":\"string\",\"enum\":[\"error\"]}]}},\"additionalProperties\":false},\"mode\":{\"type\":\"string\",\"enum\":[\"module\",\"function\"]},\"vapor\":{\"type\":\"boolean\"},\"jsxMode\":{\"type\":\"string\",\"enum\":[\"vdom\",\"vapor\"]},\"jsxCompat\":{\"type\":\"string\",\"enum\":[\"native\",\"babel\"]},\"customRenderer\":{\"type\":\"boolean\"},\"customElements\":{\"type\":\"array\",\"items\":{\"type\":\"string\"}},\"ssr\":{\"type\":\"boolean\"},\"templateSyntax\":{\"type\":\"string\",\"enum\":[\"standard\",\"strict\",\"quirks\"]},\"whitespace\":{\"type\":\"string\",\"enum\":[\"condense\",\"preserve\",\"vue2-line-breaks\",\"vue2-preserve\"]},\"sourceMap\":{\"type\":\"boolean\"},\"prefixIdentifiers\":{\"type\":\"boolean\"},\"hoistStatic\":{\"type\":\"boolean\"},\"cacheHandlers\":{\"type\":\"boolean\"},\"comments\":{\"type\":\"boolean\"},\"isTs\":{\"type\":\"boolean\"},\"scriptExt\":{\"type\":\"string\",\"enum\":[\"ts\",\"js\"]},\"runtimeModuleName\":{\"type\":\"string\"},\"runtimeGlobalName\":{\"type\":\"string\"},\"compatibility\":{\"$ref\":\"#/definitions/CompilerCompatibilityConfig\"}},\"additionalProperties\":false},\"CompilerCompatibilityConfig\":{\"type\":\"object\",\"properties\":{\"vueVersion\":{\"$ref\":\"#/definitions/VueVersion\"},\"hostCompiler\":{\"type\":\"boolean\"},\"scriptSetupInStandalone\":{\"type\":\"boolean\"},\"optionsApiVapor\":{\"type\":\"boolean\"},\"nuxtVersion\":{\"type\":\"integer\",\"enum\":[2,3,4]},\"webpackVersion\":{\"type\":\"integer\",\"enum\":[4,5]}},\"additionalProperties\":false},\"VueVersion\":{\"type\":\"string\",\"enum\":[\"3\",\"2.7\",\"2\",\"1\",\"0.11\",\"0.10\"]},\"VitePluginConfig\":{\"type\":\"object\",\"properties\":{\"include\":{\"oneOf\":[{\"type\":\"string\"},{\"type\":\"array\",\"items\":{\"type\":\"string\"}}]},\"exclude\":{\"oneOf\":[{\"type\":\"string\"},{\"type\":\"array\",\"items\":{\"type\":\"string\"}}]},\"scanPatterns\":{\"type\":\"array\",\"items\":{\"type\":\"string\"}},\"ignorePatterns\":{\"type\":\"array\",\"items\":{\"type\":\"string\"}}},\"additionalProperties\":false},\"MuseaConfig\":{\"type\":\"object\",\"properties\":{\"include\":{\"type\":\"array\",\"items\":{\"type\":\"string\"}},\"exclude\":{\"type\":\"array\",\"items\":{\"type\":\"string\"}},\"basePath\":{\"type\":\"string\"},\"storybookCompat\":{\"type\":\"boolean\"},\"inlineArt\":{\"type\":\"boolean\"},\"vrt\":{\"$ref\":\"#/definitions/MuseaVrtConfig\"},\"a11y\":{\"$ref\":\"#/definitions/MuseaA11yConfig\"},\"autogen\":{\"$ref\":\"#/definitions/MuseaAutogenConfig\"}},\"additionalProperties\":false},\"MuseaVrtConfig\":{\"type\":\"object\",\"properties\":{\"threshold\":{\"type\":\"number\"},\"outDir\":{\"type\":\"string\"},\"viewports\":{\"type\":\"array\",\"items\":{\"$ref\":\"#/definitions/MuseaViewport\"}}},\"additionalProperties\":false},\"MuseaViewport\":{\"type\":\"object\",\"properties\":{\"width\":{\"type\":\"integer\"},\"height\":{\"type\":\"integer\"},\"name\":{\"type\":\"string\"}},\"additionalProperties\":false,\"required\":[\"width\",\"height\"]},\"MuseaA11yConfig\":{\"type\":\"object\",\"properties\":{\"enabled\":{\"type\":\"boolean\"},\"rules\":{\"type\":\"object\",\"additionalProperties\":{\"type\":\"boolean\"}}},\"additionalProperties\":false},\"MuseaAutogenConfig\":{\"type\":\"object\",\"properties\":{\"enabled\":{\"type\":\"boolean\"},\"maxVariants\":{\"type\":\"integer\"}},\"additionalProperties\":false},\"TypeCheckerConfig\":{\"type\":\"object\",\"properties\":{\"enabled\":{\"type\":\"boolean\"},\"strict\":{\"type\":\"boolean\"},\"checkProps\":{\"type\":\"boolean\"},\"checkEmits\":{\"type\":\"boolean\"},\"checkTemplateBindings\":{\"type\":\"boolean\"},\"checkReactivity\":{\"type\":\"boolean\"},\"checkSetupContext\":{\"type\":\"boolean\"},\"checkInvalidExports\":{\"type\":\"boolean\"},\"checkFallthroughAttrs\":{\"type\":\"boolean\"},\"optionsApi\":{\"type\":\"boolean\"},\"legacyVue2\":{\"type\":\"boolean\"},\"jsxTypecheck\":{\"type\":\"boolean\"},\"tsconfig\":{\"type\":\"string\"},\"corsaPath\":{\"type\":\"string\"},\"tsgoPath\":{\"type\":\"string\"},\"tsrsPath\":{\"type\":\"string\"},\"globalsFile\":{\"type\":\"string\"},\"servers\":{\"type\":\"integer\",\"minimum\":1,\"maximum\":32},\"lspRequestTimeoutMs\":{\"type\":\"integer\",\"minimum\":1}},\"additionalProperties\":false},\"LinterConfig\":{\"type\":\"object\",\"properties\":{\"enabled\":{\"type\":\"boolean\"},\"preset\":{\"type\":\"string\",\"enum\":[\"general-recommended\",\"general_recommended\",\"generalRecommended\",\"happy-path\",\"happy_path\",\"happy\",\"default\",\"recommended\",\"opinionated\",\"strict\",\"all\",\"essential\",\"incremental\",\"ecosystem\",\"nuxt\"]},\"typeAware\":{\"type\":\"boolean\"},\"crossFile\":{\"type\":\"boolean\"},\"crossFileTree\":{\"type\":\"boolean\"},\"crossFileComplexity\":{\"type\":\"boolean\"},\"strictReactivity\":{\"type\":\"boolean\"},\"maxWarnings\":{\"type\":\"integer\",\"minimum\":0},\"noInlineConfig\":{\"type\":\"boolean\"},\"reportUnusedDisableDirectives\":{\"type\":\"boolean\"},\"rules\":{\"type\":\"object\",\"additionalProperties\":{\"type\":\"string\",\"enum\":[\"off\",\"warn\",\"error\"]}},\"ruleOptions\":{\"$ref\":\"#/definitions/LintRuleOptions\"},\"tailwind\":{\"type\":\"object\",\"properties\":{\"entry\":{\"oneOf\":[{\"type\":\"string\"},{\"type\":\"object\",\"additionalProperties\":{\"type\":\"string\"}}]},\"callees\":{\"type\":\"array\",\"items\":{\"type\":\"string\"}}},\"additionalProperties\":false},\"categories\":{\"type\":\"object\",\"properties\":{\"correctness\":{\"type\":\"string\",\"enum\":[\"off\",\"warn\",\"error\"]},\"suspicious\":{\"type\":\"string\",\"enum\":[\"off\",\"warn\",\"error\"]},\"style\":{\"type\":\"string\",\"enum\":[\"off\",\"warn\",\"error\"]},\"perf\":{\"type\":\"string\",\"enum\":[\"off\",\"warn\",\"error\"]},\"a11y\":{\"type\":\"string\",\"enum\":[\"off\",\"warn\",\"error\"]},\"security\":{\"type\":\"string\",\"enum\":[\"off\",\"warn\",\"error\"]}},\"additionalProperties\":false}},\"additionalProperties\":false},\"LintRuleOptions\":{\"type\":\"object\",\"properties\":{\"script/define-macros-order\":{\"type\":\"object\",\"properties\":{\"order\":{\"type\":\"array\",\"items\":{\"type\":\"string\",\"minLength\":1},\"uniqueItems\":true},\"defineExposeLast\":{\"type\":\"boolean\"}},\"additionalProperties\":false},\"script/define-props-destructuring\":{\"type\":\"object\",\"properties\":{\"destructure\":{\"type\":\"string\",\"enum\":[\"only-when-assigned\",\"always\",\"never\"]}},\"additionalProperties\":false},\"html/no-empty-palpable-content\":{\"type\":\"object\",\"properties\":{\"contentDirectives\":{\"type\":\"array\",\"items\":{\"type\":\"string\"}}},\"additionalProperties\":false},\"type/strict-boolean-expressions\":{\"type\":\"object\",\"properties\":{\"allowString\":{\"type\":\"boolean\"},\"allowNumber\":{\"type\":\"boolean\"},\"allowNullableObject\":{\"type\":\"boolean\"},\"allowNullableBoolean\":{\"type\":\"boolean\"},\"allowNullableString\":{\"type\":\"boolean\"},\"allowNullableNumber\":{\"type\":\"boolean\"},\"allowNullableEnum\":{\"type\":\"boolean\"},\"allowAny\":{\"type\":\"boolean\"}},\"additionalProperties\":false},\"script/no-restricted-globals\":{\"$ref\":\"#/definitions/NoRestrictedGlobalsOptions\"},\"script/no-restricted-members\":{\"$ref\":\"#/definitions/NoRestrictedMembersOptions\"},\"vue/component-definition-name-casing\":{\"type\":\"string\",\"enum\":[\"PascalCase\",\"kebab-case\"]},\"vue/component-name-in-template-casing\":{\"type\":\"object\",\"properties\":{\"casing\":{\"type\":\"string\",\"enum\":[\"PascalCase\",\"kebab-case\"]},\"registeredComponentsOnly\":{\"type\":\"boolean\"},\"globals\":{\"type\":\"array\",\"items\":{\"type\":\"string\"}},\"ignores\":{\"type\":\"array\",\"items\":{\"type\":\"string\"},\"uniqueItems\":true}},\"additionalProperties\":false},\"script/custom-event-name-casing\":{\"type\":\"object\",\"properties\":{\"casing\":{\"type\":\"string\",\"enum\":[\"lowercase\",\"camelCase\",\"kebab-case\"]}},\"additionalProperties\":false},\"vue/prop-name-casing\":{\"type\":\"object\",\"properties\":{\"casing\":{\"type\":\"string\",\"enum\":[\"camelCase\",\"snake_case\"]}},\"additionalProperties\":false},\"vue/slot-name-casing\":{\"type\":\"string\",\"enum\":[\"camelCase\",\"kebab-case\",\"singleword\"]},\"vue/no-mutating-props\":{\"type\":\"object\",\"properties\":{\"shallowOnly\":{\"type\":\"boolean\"}},\"additionalProperties\":false},\"vue/multi-word-component-names\":{\"type\":\"object\",\"properties\":{\"ignores\":{\"type\":\"array\",\"items\":{\"type\":\"string\"},\"uniqueItems\":true}},\"additionalProperties\":false},\"vue/warn-custom-directive\":{\"type\":\"object\",\"properties\":{\"ignore\":{\"type\":\"array\",\"items\":{\"type\":\"string\"}}},\"additionalProperties\":false},\"vue/no-bare-strings-in-template\":{\"type\":\"object\",\"properties\":{\"allowlist\":{\"type\":\"array\",\"items\":{\"type\":\"string\"}}},\"additionalProperties\":false},\"a11y/anchor-has-content\":{\"type\":\"object\",\"properties\":{\"components\":{\"type\":\"array\",\"items\":{\"type\":\"string\"}},\"accessibleChildren\":{\"type\":\"array\",\"items\":{\"type\":\"string\"}},\"accessibleDirectives\":{\"type\":\"array\",\"items\":{\"type\":\"string\"}}},\"additionalProperties\":false},\"a11y/heading-has-content\":{\"type\":\"object\",\"properties\":{\"components\":{\"type\":\"array\",\"items\":{\"type\":\"string\"}},\"accessibleChildren\":{\"type\":\"array\",\"items\":{\"type\":\"string\"}},\"accessibleDirectives\":{\"type\":\"array\",\"items\":{\"type\":\"string\"}}},\"additionalProperties\":false},\"a11y/label-has-for\":{\"type\":\"object\",\"properties\":{\"controlComponents\":{\"type\":\"array\",\"items\":{\"type\":\"string\"}}},\"additionalProperties\":false},\"vue/block-lang\":{\"type\":\"object\",\"properties\":{\"script\":{\"type\":\"object\",\"properties\":{\"lang\":{\"oneOf\":[{\"type\":\"string\"},{\"type\":\"array\",\"items\":{\"type\":\"string\"},\"uniqueItems\":true}]},\"allowNoLang\":{\"type\":\"boolean\"},\"required\":{\"type\":\"boolean\"}},\"additionalProperties\":false},\"template\":{\"type\":\"object\",\"properties\":{\"lang\":{\"oneOf\":[{\"type\":\"string\"},{\"type\":\"array\",\"items\":{\"type\":\"string\"},\"uniqueItems\":true}]},\"allowNoLang\":{\"type\":\"boolean\"},\"required\":{\"type\":\"boolean\"}},\"additionalProperties\":false},\"style\":{\"type\":\"object\",\"properties\":{\"lang\":{\"oneOf\":[{\"type\":\"string\"},{\"type\":\"array\",\"items\":{\"type\":\"string\"},\"uniqueItems\":true}]},\"allowNoLang\":{\"type\":\"boolean\"},\"required\":{\"type\":\"boolean\"}},\"additionalProperties\":false}},\"additionalProperties\":false},\"max-lines\":{\"oneOf\":[{\"type\":\"integer\",\"minimum\":0},{\"type\":\"object\",\"properties\":{\"max\":{\"type\":\"integer\",\"minimum\":0},\"skipComments\":{\"type\":\"boolean\"},\"skipBlankLines\":{\"type\":\"boolean\"}},\"additionalProperties\":false}]},\"vue/max-lines-per-block\":{\"type\":\"object\",\"properties\":{\"style\":{\"type\":\"integer\",\"minimum\":1},\"template\":{\"type\":\"integer\",\"minimum\":1},\"script\":{\"type\":\"integer\",\"minimum\":1},\"skipBlankLines\":{\"type\":\"boolean\"}},\"additionalProperties\":false},\"vue/max-props\":{\"type\":\"object\",\"properties\":{\"maxProps\":{\"type\":\"integer\"}},\"additionalProperties\":false},\"vue/max-template-depth\":{\"type\":\"object\",\"properties\":{\"maxDepth\":{\"type\":\"integer\"}},\"additionalProperties\":false},\"vue/no-restricted-block\":{\"oneOf\":[{\"type\":\"string\"},{\"type\":\"array\",\"items\":{\"type\":\"string\"}}]},\"vue/no-restricted-call-after-await\":{\"oneOf\":[{\"type\":\"object\",\"properties\":{\"module\":{\"type\":\"string\"},\"path\":{\"oneOf\":[{\"type\":\"string\"},{\"type\":\"array\",\"items\":{\"type\":\"string\"}}]},\"message\":{\"type\":\"string\"}},\"additionalProperties\":false,\"required\":[\"module\"]},{\"type\":\"array\",\"items\":{\"type\":\"object\",\"properties\":{\"module\":{\"type\":\"string\"},\"path\":{\"oneOf\":[{\"type\":\"string\"},{\"type\":\"array\",\"items\":{\"type\":\"string\"}}]},\"message\":{\"type\":\"string\"}},\"additionalProperties\":false,\"required\":[\"module\"]}}]},\"vue/no-restricted-class\":{\"oneOf\":[{\"type\":\"string\"},{\"type\":\"array\",\"items\":{\"type\":\"string\"}}]},\"vue/no-restricted-component-names\":{\"oneOf\":[{\"type\":\"string\"},{\"type\":\"array\",\"items\":{\"type\":\"string\"}}]},\"vue/no-restricted-component-options\":{\"oneOf\":[{\"type\":\"string\"},{\"type\":\"array\",\"items\":{\"type\":\"string\"}}]},\"vue/no-restricted-custom-event\":{\"oneOf\":[{\"type\":\"string\"},{\"type\":\"array\",\"items\":{\"type\":\"string\"}}]},\"vue/no-restricted-html-elements\":{\"oneOf\":[{\"type\":\"string\"},{\"type\":\"array\",\"items\":{\"oneOf\":[{\"type\":\"string\"},{\"type\":\"object\",\"properties\":{\"element\":{\"oneOf\":[{\"type\":\"string\"},{\"type\":\"array\",\"items\":{\"type\":\"string\"}}]},\"message\":{\"type\":\"string\"}},\"additionalProperties\":false,\"required\":[\"element\"]}]}}]},\"vue/no-restricted-props\":{\"oneOf\":[{\"type\":\"string\"},{\"type\":\"array\",\"items\":{\"type\":\"string\"}}]},\"vue/no-restricted-static-attribute\":{\"oneOf\":[{\"type\":\"string\"},{\"type\":\"array\",\"items\":{\"oneOf\":[{\"type\":\"string\"},{\"type\":\"object\",\"properties\":{\"key\":{\"type\":\"string\"},\"value\":{\"oneOf\":[{\"type\":\"string\"},{\"enum\":[true]}]},\"element\":{\"type\":\"string\"},\"message\":{\"type\":\"string\"}},\"additionalProperties\":false,\"required\":[\"key\"]}]}}]},\"vue/no-restricted-v-on\":{\"oneOf\":[{\"type\":\"string\"},{\"type\":\"array\",\"items\":{\"oneOf\":[{\"type\":\"string\"},{\"type\":\"object\",\"properties\":{\"argument\":{\"type\":\"string\"},\"modifiers\":{\"type\":\"array\",\"items\":{\"type\":\"string\"}},\"element\":{\"type\":\"string\"},\"message\":{\"type\":\"string\"}},\"additionalProperties\":false,\"required\":[\"argument\"]}]}}]},\"vue/no-unsupported-features\":{\"type\":\"object\",\"properties\":{\"version\":{\"type\":\"string\"},\"ignores\":{\"type\":\"array\",\"items\":{\"type\":\"string\"}}},\"additionalProperties\":false},\"type/await-thenable\":{\"type\":\"object\",\"properties\":{\"allowMixedPromiseArrays\":{\"type\":\"boolean\"}},\"additionalProperties\":false},\"type/no-base-to-string\":{\"type\":\"object\",\"properties\":{\"checkUnknown\":{\"type\":\"boolean\"},\"ignoredTypeNames\":{\"type\":\"array\",\"items\":{\"type\":\"string\"}}},\"additionalProperties\":false},\"type/no-confusing-void-expression\":{\"type\":\"object\",\"properties\":{\"ignoreArrowShorthand\":{\"type\":\"boolean\"},\"ignoreVoidOperator\":{\"type\":\"boolean\"},\"ignoreVoidReturningFunctions\":{\"type\":\"boolean\"}},\"additionalProperties\":false},\"type/no-deprecated\":{\"type\":\"object\",\"properties\":{\"allow\":{\"type\":\"array\",\"items\":{\"oneOf\":[{\"type\":\"string\"},{\"type\":\"object\",\"properties\":{\"from\":{\"type\":\"string\",\"enum\":[\"file\"]},\"name\":{\"oneOf\":[{\"type\":\"string\"},{\"type\":\"array\",\"items\":{\"type\":\"string\"},\"minItems\":1,\"uniqueItems\":true}]},\"path\":{\"type\":\"string\"}},\"additionalProperties\":false,\"required\":[\"from\",\"name\"]},{\"type\":\"object\",\"properties\":{\"from\":{\"type\":\"string\",\"enum\":[\"lib\"]},\"name\":{\"oneOf\":[{\"type\":\"string\"},{\"type\":\"array\",\"items\":{\"type\":\"string\"},\"minItems\":1,\"uniqueItems\":true}]}},\"additionalProperties\":false,\"required\":[\"from\",\"name\"]},{\"type\":\"object\",\"properties\":{\"from\":{\"type\":\"string\",\"enum\":[\"package\"]},\"name\":{\"oneOf\":[{\"type\":\"string\"},{\"type\":\"array\",\"items\":{\"type\":\"string\"},\"minItems\":1,\"uniqueItems\":true}]},\"package\":{\"type\":\"string\"}},\"additionalProperties\":false,\"required\":[\"from\",\"name\",\"package\"]}]}}},\"additionalProperties\":false},\"type/no-duplicate-type-constituents\":{\"type\":\"object\",\"properties\":{\"ignoreIntersections\":{\"type\":\"boolean\"},\"ignoreUnions\":{\"type\":\"boolean\"}},\"additionalProperties\":false},\"type/no-floating-promises\":{\"type\":\"object\",\"properties\":{\"allowForKnownSafeCalls\":{\"type\":\"array\",\"items\":{\"oneOf\":[{\"type\":\"string\"},{\"type\":\"object\",\"properties\":{\"from\":{\"type\":\"string\",\"enum\":[\"file\"]},\"name\":{\"oneOf\":[{\"type\":\"string\"},{\"type\":\"array\",\"items\":{\"type\":\"string\"},\"minItems\":1,\"uniqueItems\":true}]},\"path\":{\"type\":\"string\"}},\"additionalProperties\":false,\"required\":[\"from\",\"name\"]},{\"type\":\"object\",\"properties\":{\"from\":{\"type\":\"string\",\"enum\":[\"lib\"]},\"name\":{\"oneOf\":[{\"type\":\"string\"},{\"type\":\"array\",\"items\":{\"type\":\"string\"},\"minItems\":1,\"uniqueItems\":true}]}},\"additionalProperties\":false,\"required\":[\"from\",\"name\"]},{\"type\":\"object\",\"properties\":{\"from\":{\"type\":\"string\",\"enum\":[\"package\"]},\"name\":{\"oneOf\":[{\"type\":\"string\"},{\"type\":\"array\",\"items\":{\"type\":\"string\"},\"minItems\":1,\"uniqueItems\":true}]},\"package\":{\"type\":\"string\"}},\"additionalProperties\":false,\"required\":[\"from\",\"name\",\"package\"]}]}},\"allowForKnownSafePromises\":{\"type\":\"array\",\"items\":{\"oneOf\":[{\"type\":\"string\"},{\"type\":\"object\",\"properties\":{\"from\":{\"type\":\"string\",\"enum\":[\"file\"]},\"name\":{\"oneOf\":[{\"type\":\"string\"},{\"type\":\"array\",\"items\":{\"type\":\"string\"},\"minItems\":1,\"uniqueItems\":true}]},\"path\":{\"type\":\"string\"}},\"additionalProperties\":false,\"required\":[\"from\",\"name\"]},{\"type\":\"object\",\"properties\":{\"from\":{\"type\":\"string\",\"enum\":[\"lib\"]},\"name\":{\"oneOf\":[{\"type\":\"string\"},{\"type\":\"array\",\"items\":{\"type\":\"string\"},\"minItems\":1,\"uniqueItems\":true}]}},\"additionalProperties\":false,\"required\":[\"from\",\"name\"]},{\"type\":\"object\",\"properties\":{\"from\":{\"type\":\"string\",\"enum\":[\"package\"]},\"name\":{\"oneOf\":[{\"type\":\"string\"},{\"type\":\"array\",\"items\":{\"type\":\"string\"},\"minItems\":1,\"uniqueItems\":true}]},\"package\":{\"type\":\"string\"}},\"additionalProperties\":false,\"required\":[\"from\",\"name\",\"package\"]}]}},\"checkThenables\":{\"type\":\"boolean\"},\"ignoreIIFE\":{\"type\":\"boolean\"},\"ignoreVoid\":{\"type\":\"boolean\"}},\"additionalProperties\":false},\"type/no-meaningless-void-operator\":{\"type\":\"object\",\"properties\":{\"checkNever\":{\"type\":\"boolean\"}},\"additionalProperties\":false},\"type/no-misused-promises\":{\"type\":\"object\",\"properties\":{\"checksConditionals\":{\"oneOf\":[{\"type\":\"boolean\"},{\"type\":\"object\",\"properties\":{\"flagUnions\":{\"type\":\"string\",\"enum\":[\"all\",\"strict\",\"none\"]}},\"additionalProperties\":false}]},\"checksSpreads\":{\"type\":\"boolean\"},\"checksVoidReturn\":{\"oneOf\":[{\"type\":\"boolean\"},{\"type\":\"object\",\"properties\":{\"arguments\":{\"type\":\"boolean\"},\"attributes\":{\"type\":\"boolean\"},\"inheritedMethods\":{\"type\":\"boolean\"},\"properties\":{\"description\":\"Disables checking an asynchronous function passed as an object property expected to be a function that returns `void`.\",\"type\":\"boolean\"},\"returns\":{\"type\":\"boolean\"},\"variables\":{\"type\":\"boolean\"}},\"additionalProperties\":false}]}},\"additionalProperties\":false},\"type/no-misused-spread\":{\"type\":\"object\",\"properties\":{\"allow\":{\"type\":\"array\",\"items\":{\"oneOf\":[{\"type\":\"string\"},{\"type\":\"object\",\"properties\":{\"from\":{\"type\":\"string\",\"enum\":[\"file\"]},\"name\":{\"oneOf\":[{\"type\":\"string\"},{\"type\":\"array\",\"items\":{\"type\":\"string\"},\"minItems\":1,\"uniqueItems\":true}]},\"path\":{\"type\":\"string\"}},\"additionalProperties\":false,\"required\":[\"from\",\"name\"]},{\"type\":\"object\",\"properties\":{\"from\":{\"type\":\"string\",\"enum\":[\"lib\"]},\"name\":{\"oneOf\":[{\"type\":\"string\"},{\"type\":\"array\",\"items\":{\"type\":\"string\"},\"minItems\":1,\"uniqueItems\":true}]}},\"additionalProperties\":false,\"required\":[\"from\",\"name\"]},{\"type\":\"object\",\"properties\":{\"from\":{\"type\":\"string\",\"enum\":[\"package\"]},\"name\":{\"oneOf\":[{\"type\":\"string\"},{\"type\":\"array\",\"items\":{\"type\":\"string\"},\"minItems\":1,\"uniqueItems\":true}]},\"package\":{\"type\":\"string\"}},\"additionalProperties\":false,\"required\":[\"from\",\"name\",\"package\"]}]}}},\"additionalProperties\":false},\"type/no-unnecessary-boolean-literal-compare\":{\"type\":\"object\",\"properties\":{\"allowComparingNullableBooleansToFalse\":{\"type\":\"boolean\"},\"allowComparingNullableBooleansToTrue\":{\"type\":\"boolean\"},\"allowRuleToRunWithoutStrictNullChecksIKnowWhatIAmDoing\":{\"type\":\"boolean\"}},\"additionalProperties\":false},\"type/no-unnecessary-condition\":{\"type\":\"object\",\"properties\":{\"allowConstantLoopConditions\":{\"oneOf\":[{\"type\":\"boolean\"},{\"type\":\"string\",\"enum\":[\"always\",\"never\",\"only-allowed-literals\"]}]},\"allowRuleToRunWithoutStrictNullChecksIKnowWhatIAmDoing\":{\"type\":\"boolean\"},\"checkTypePredicates\":{\"type\":\"boolean\"}},\"additionalProperties\":false},\"type/no-unnecessary-type-assertion\":{\"type\":\"object\",\"properties\":{\"checkLiteralConstAssertions\":{\"type\":\"boolean\"},\"typesToIgnore\":{\"type\":\"array\",\"items\":{\"type\":\"string\"}}},\"additionalProperties\":false},\"type/no-unsafe-member-access\":{\"type\":\"object\",\"properties\":{\"allowOptionalChaining\":{\"type\":\"boolean\"}},\"additionalProperties\":false},\"type/only-throw-error\":{\"type\":\"object\",\"properties\":{\"allow\":{\"type\":\"array\",\"items\":{\"oneOf\":[{\"type\":\"string\"},{\"type\":\"object\",\"properties\":{\"from\":{\"type\":\"string\",\"enum\":[\"file\"]},\"name\":{\"oneOf\":[{\"type\":\"string\"},{\"type\":\"array\",\"items\":{\"type\":\"string\"},\"minItems\":1,\"uniqueItems\":true}]},\"path\":{\"type\":\"string\"}},\"additionalProperties\":false,\"required\":[\"from\",\"name\"]},{\"type\":\"object\",\"properties\":{\"from\":{\"type\":\"string\",\"enum\":[\"lib\"]},\"name\":{\"oneOf\":[{\"type\":\"string\"},{\"type\":\"array\",\"items\":{\"type\":\"string\"},\"minItems\":1,\"uniqueItems\":true}]}},\"additionalProperties\":false,\"required\":[\"from\",\"name\"]},{\"type\":\"object\",\"properties\":{\"from\":{\"type\":\"string\",\"enum\":[\"package\"]},\"name\":{\"oneOf\":[{\"type\":\"string\"},{\"type\":\"array\",\"items\":{\"type\":\"string\"},\"minItems\":1,\"uniqueItems\":true}]},\"package\":{\"type\":\"string\"}},\"additionalProperties\":false,\"required\":[\"from\",\"name\",\"package\"]}]}},\"allowRethrowing\":{\"type\":\"boolean\"},\"allowThrowingAny\":{\"type\":\"boolean\"},\"allowThrowingUnknown\":{\"type\":\"boolean\"}},\"additionalProperties\":false},\"type/prefer-promise-reject-errors\":{\"type\":\"object\",\"properties\":{\"allow\":{\"type\":\"array\",\"items\":{\"oneOf\":[{\"type\":\"string\"},{\"type\":\"object\",\"properties\":{\"from\":{\"type\":\"string\",\"enum\":[\"file\"]},\"name\":{\"oneOf\":[{\"type\":\"string\"},{\"type\":\"array\",\"items\":{\"type\":\"string\"},\"minItems\":1,\"uniqueItems\":true}]},\"path\":{\"type\":\"string\"}},\"additionalProperties\":false,\"required\":[\"from\",\"name\"]},{\"type\":\"object\",\"properties\":{\"from\":{\"type\":\"string\",\"enum\":[\"lib\"]},\"name\":{\"oneOf\":[{\"type\":\"string\"},{\"type\":\"array\",\"items\":{\"type\":\"string\"},\"minItems\":1,\"uniqueItems\":true}]}},\"additionalProperties\":false,\"required\":[\"from\",\"name\"]},{\"type\":\"object\",\"properties\":{\"from\":{\"type\":\"string\",\"enum\":[\"package\"]},\"name\":{\"oneOf\":[{\"type\":\"string\"},{\"type\":\"array\",\"items\":{\"type\":\"string\"},\"minItems\":1,\"uniqueItems\":true}]},\"package\":{\"type\":\"string\"}},\"additionalProperties\":false,\"required\":[\"from\",\"name\",\"package\"]}]}},\"allowEmptyReject\":{\"type\":\"boolean\"},\"allowThrowingAny\":{\"type\":\"boolean\"},\"allowThrowingUnknown\":{\"type\":\"boolean\"}},\"additionalProperties\":false},\"type/restrict-plus-operands\":{\"type\":\"object\",\"properties\":{\"allowAny\":{\"type\":\"boolean\"},\"allowBoolean\":{\"type\":\"boolean\"},\"allowNullish\":{\"type\":\"boolean\"},\"allowNumberAndString\":{\"type\":\"boolean\"},\"allowRegExp\":{\"type\":\"boolean\"},\"skipCompoundAssignments\":{\"type\":\"boolean\"}},\"additionalProperties\":false},\"type/restrict-template-expressions\":{\"type\":\"object\",\"properties\":{\"allowAny\":{\"type\":\"boolean\"},\"allowArray\":{\"type\":\"boolean\"},\"allowBoolean\":{\"type\":\"boolean\"},\"allowNullish\":{\"type\":\"boolean\"},\"allowNumber\":{\"type\":\"boolean\"},\"allowRegExp\":{\"type\":\"boolean\"},\"allowNever\":{\"type\":\"boolean\"},\"allow\":{\"type\":\"array\",\"items\":{\"oneOf\":[{\"type\":\"string\"},{\"type\":\"object\",\"properties\":{\"from\":{\"type\":\"string\",\"enum\":[\"file\"]},\"name\":{\"oneOf\":[{\"type\":\"string\"},{\"type\":\"array\",\"items\":{\"type\":\"string\"},\"minItems\":1,\"uniqueItems\":true}]},\"path\":{\"type\":\"string\"}},\"additionalProperties\":false,\"required\":[\"from\",\"name\"]},{\"type\":\"object\",\"properties\":{\"from\":{\"type\":\"string\",\"enum\":[\"lib\"]},\"name\":{\"oneOf\":[{\"type\":\"string\"},{\"type\":\"array\",\"items\":{\"type\":\"string\"},\"minItems\":1,\"uniqueItems\":true}]}},\"additionalProperties\":false,\"required\":[\"from\",\"name\"]},{\"type\":\"object\",\"properties\":{\"from\":{\"type\":\"string\",\"enum\":[\"package\"]},\"name\":{\"oneOf\":[{\"type\":\"string\"},{\"type\":\"array\",\"items\":{\"type\":\"string\"},\"minItems\":1,\"uniqueItems\":true}]},\"package\":{\"type\":\"string\"}},\"additionalProperties\":false,\"required\":[\"from\",\"name\",\"package\"]}]}}},\"additionalProperties\":false},\"type/return-await\":{\"type\":\"string\",\"oneOf\":[{\"type\":\"string\",\"enum\":[\"always\"]},{\"type\":\"string\",\"enum\":[\"error-handling-correctness-only\"]},{\"type\":\"string\",\"enum\":[\"in-try-catch\"]},{\"type\":\"string\",\"enum\":[\"never\"]}]},\"type/unbound-method\":{\"type\":\"object\",\"properties\":{\"ignoreStatic\":{\"type\":\"boolean\"},\"checkGlobalObjectMethods\":{\"type\":\"boolean\"}},\"additionalProperties\":false},\"vue/no-unused-script-vars\":{\"type\":\"object\",\"properties\":{\"vars\":{\"type\":\"string\",\"enum\":[\"all\",\"local\"]},\"varsIgnorePattern\":{\"type\":\"string\"},\"args\":{\"type\":\"string\",\"enum\":[\"all\",\"after-used\",\"none\"]},\"argsIgnorePattern\":{\"type\":\"string\"},\"caughtErrors\":{\"type\":\"string\",\"enum\":[\"all\",\"none\"]},\"caughtErrorsIgnorePattern\":{\"type\":\"string\"},\"destructuredArrayIgnorePattern\":{\"type\":\"string\"},\"ignoreRestSiblings\":{\"type\":\"boolean\"},\"ignoreClassWithStaticInitBlock\":{\"type\":\"boolean\"},\"reportUsedIgnorePattern\":{\"type\":\"boolean\"}},\"additionalProperties\":false},\"vue/prefer-const\":{\"type\":\"object\",\"properties\":{\"destructuring\":{\"type\":\"string\",\"enum\":[\"any\",\"all\"]},\"ignoreReadBeforeAssign\":{\"type\":\"boolean\"}},\"additionalProperties\":false},\"script/consistent-type-imports\":{\"type\":\"object\",\"properties\":{\"prefer\":{\"type\":\"string\",\"enum\":[\"type-imports\",\"no-type-imports\"]},\"fixStyle\":{\"type\":\"string\",\"enum\":[\"separate-type-imports\",\"inline-type-imports\"]},\"disallowTypeAnnotations\":{\"type\":\"boolean\"},\"emitDecoratorMetadata\":{\"type\":\"boolean\"}},\"additionalProperties\":false},\"vue/v-on-handler-style\":{\"oneOf\":[{\"type\":\"string\",\"enum\":[\"method\",\"inline\",\"inline-function\"]},{\"type\":\"array\",\"items\":{\"type\":\"string\",\"enum\":[\"method\",\"inline\",\"inline-function\"]},\"uniqueItems\":true},{\"type\":\"object\",\"properties\":{\"style\":{\"oneOf\":[{\"type\":\"string\",\"enum\":[\"method\",\"inline\",\"inline-function\"]},{\"type\":\"array\",\"items\":{\"type\":\"string\",\"enum\":[\"method\",\"inline\",\"inline-function\"]},\"uniqueItems\":true}]},\"ignoreIncludesComment\":{\"type\":\"boolean\"}},\"additionalProperties\":false}]},\"vue/enforce-style-attribute\":{\"type\":\"object\",\"properties\":{\"allow\":{\"type\":\"array\",\"items\":{\"type\":\"string\",\"enum\":[\"plain\",\"scoped\",\"module\"]},\"uniqueItems\":true}},\"additionalProperties\":false},\"vue/no-restricted-syntax\":{\"oneOf\":[{\"type\":\"array\",\"items\":{\"oneOf\":[{\"type\":\"string\",\"minLength\":1},{\"type\":\"object\",\"properties\":{\"selector\":{\"type\":\"string\",\"minLength\":1},\"message\":{\"type\":\"string\"}},\"additionalProperties\":false,\"required\":[\"selector\"]}]}},{\"type\":\"object\",\"properties\":{\"selectors\":{\"type\":\"array\",\"items\":{\"oneOf\":[{\"type\":\"string\",\"minLength\":1},{\"type\":\"object\",\"properties\":{\"selector\":{\"type\":\"string\",\"minLength\":1},\"message\":{\"type\":\"string\"}},\"additionalProperties\":false,\"required\":[\"selector\"]}]}}},\"additionalProperties\":false}]},\"vue/quote-props\":{\"type\":\"string\",\"enum\":[\"as-needed\"]},\"vue/sort-keys\":{\"type\":\"object\",\"properties\":{\"order\":{\"type\":\"string\",\"enum\":[\"asc\",\"desc\"]},\"caseSensitive\":{\"type\":\"boolean\"},\"natural\":{\"type\":\"boolean\"}},\"additionalProperties\":false},\"vue/require-component-registration\":{\"type\":\"object\",\"properties\":{\"globals\":{\"type\":\"array\",\"items\":{\"type\":\"string\"}},\"ignorePatterns\":{\"type\":\"array\",\"items\":{\"type\":\"string\"}}},\"additionalProperties\":false},\"vue/no-undefined-refs\":{\"type\":\"object\",\"properties\":{\"globals\":{\"type\":\"array\",\"items\":{\"type\":\"string\"}}},\"additionalProperties\":false},\"vue/sfc-element-order\":{\"type\":\"object\",\"properties\":{\"order\":{\"type\":\"array\",\"items\":{\"oneOf\":[{\"type\":\"string\"},{\"type\":\"array\",\"items\":{\"type\":\"string\"}}]}}},\"additionalProperties\":false},\"vue/html-self-closing\":{\"type\":\"object\",\"properties\":{\"html\":{\"type\":\"object\",\"properties\":{\"void\":{\"type\":\"string\",\"enum\":[\"always\",\"never\",\"any\"]},\"normal\":{\"type\":\"string\",\"enum\":[\"always\",\"never\",\"any\"]},\"component\":{\"type\":\"string\",\"enum\":[\"always\",\"never\",\"any\"]}},\"additionalProperties\":false},\"svg\":{\"type\":\"string\",\"enum\":[\"always\",\"never\",\"any\"]},\"math\":{\"type\":\"string\",\"enum\":[\"always\",\"never\",\"any\"]}},\"additionalProperties\":false},\"vue/html-button-has-type\":{\"type\":\"object\",\"properties\":{\"button\":{\"type\":\"boolean\"},\"submit\":{\"type\":\"boolean\"},\"reset\":{\"type\":\"boolean\"}},\"additionalProperties\":false},\"vue/no-use-v-if-with-v-for\":{\"type\":\"object\",\"properties\":{\"allowUsingIterationVar\":{\"type\":\"boolean\"}},\"additionalProperties\":false},\"vue/html-quotes\":{\"oneOf\":[{\"type\":\"string\",\"enum\":[\"double\",\"single\"]},{\"type\":\"object\",\"properties\":{\"style\":{\"type\":\"string\",\"enum\":[\"double\",\"single\"]},\"avoidEscape\":{\"type\":\"boolean\"}},\"additionalProperties\":false}]},\"vue/mustache-interpolation-spacing\":{\"type\":\"string\",\"enum\":[\"always\",\"never\"]},\"vue/v-on-event-hyphenation\":{\"oneOf\":[{\"type\":\"string\",\"enum\":[\"always\",\"never\"]},{\"type\":\"object\",\"properties\":{\"style\":{\"type\":\"string\",\"enum\":[\"always\",\"never\"]},\"ignore\":{\"type\":\"array\",\"items\":{\"type\":\"string\",\"pattern\":\"^(?!\\\\s*$)(?![\\\\s\\\\S]*:exit$)\"},\"uniqueItems\":true},\"autofix\":{\"type\":\"boolean\"}},\"additionalProperties\":false}]},\"vue/v-bind-style\":{\"oneOf\":[{\"type\":\"string\",\"enum\":[\"shorthand\",\"longform\"]},{\"type\":\"array\",\"items\":[{\"type\":\"string\",\"enum\":[\"shorthand\",\"longform\"]},{\"type\":\"object\",\"properties\":{\"sameNameShorthand\":{\"type\":\"string\",\"enum\":[\"always\",\"never\",\"ignore\"]}},\"additionalProperties\":false}],\"additionalItems\":false,\"minItems\":1}]},\"vue/v-on-style\":{\"type\":\"string\",\"enum\":[\"shorthand\",\"longform\"]},\"vue/v-slot-style\":{\"oneOf\":[{\"type\":\"string\",\"enum\":[\"shorthand\",\"longform\"]},{\"type\":\"object\",\"properties\":{\"atComponent\":{\"type\":\"string\",\"enum\":[\"shorthand\",\"longform\",\"v-slot\"]},\"default\":{\"type\":\"string\",\"enum\":[\"shorthand\",\"longform\",\"v-slot\"]},\"named\":{\"type\":\"string\",\"enum\":[\"shorthand\",\"longform\"]}},\"additionalProperties\":false}]},\"vue/attribute-hyphenation\":{\"oneOf\":[{\"type\":\"string\",\"enum\":[\"always\",\"never\"]},{\"type\":\"object\",\"properties\":{\"style\":{\"type\":\"string\",\"enum\":[\"always\",\"never\"]},\"ignore\":{\"type\":\"array\",\"items\":{\"type\":\"string\",\"pattern\":\"^(?!\\\\s*$)(?![\\\\s\\\\S]*:exit$)\"},\"uniqueItems\":true},\"ignoreTags\":{\"type\":\"array\",\"items\":{\"type\":\"string\"},\"uniqueItems\":true}},\"additionalProperties\":false}]},\"vue/valid-v-on\":{\"type\":\"object\",\"properties\":{\"modifiers\":{\"type\":\"array\",\"items\":{\"type\":\"string\"}}},\"additionalProperties\":false},\"vue/valid-v-slot\":{\"type\":\"object\",\"properties\":{\"allowModifiers\":{\"type\":\"boolean\"}},\"additionalProperties\":false},\"musea/prefer-design-tokens\":{\"$ref\":\"#/definitions/MuseaPreferDesignTokensOptions\"},\"vue/no-duplicate-attributes\":{\"type\":\"object\",\"properties\":{\"allowCoexistClass\":{\"type\":\"boolean\"},\"allowCoexistStyle\":{\"type\":\"boolean\"}},\"additionalProperties\":false},\"vue/no-multiple-template-root\":{\"type\":\"object\",\"properties\":{\"disallowComments\":{\"type\":\"boolean\"}},\"additionalProperties\":false},\"vue/no-lone-template\":{\"type\":\"object\",\"properties\":{\"ignoreAccessible\":{\"type\":\"boolean\"}},\"additionalProperties\":false},\"vue/no-static-inline-styles\":{\"type\":\"object\",\"properties\":{\"allowBinding\":{\"type\":\"boolean\"}},\"additionalProperties\":false},\"vue/no-unused-components\":{\"type\":\"object\",\"properties\":{\"ignoreWhenBindingPresent\":{\"type\":\"boolean\"}},\"additionalProperties\":false},\"vue/no-v-html\":{\"type\":\"object\",\"properties\":{\"ignorePattern\":{\"type\":\"string\"}},\"additionalProperties\":false},\"ecosystem/tailwind-no-unknown-classes\":{\"type\":\"object\",\"properties\":{\"ignore\":{\"type\":\"array\",\"items\":{\"type\":\"string\"}}},\"additionalProperties\":false},\"ecosystem/tailwind-enforce-consistent-line-wrapping\":{\"type\":\"object\",\"properties\":{\"printWidth\":{\"type\":\"integer\",\"minimum\":1},\"classesPerLine\":{\"type\":\"integer\",\"minimum\":0}},\"additionalProperties\":false}},\"additionalProperties\":false},\"NoRestrictedGlobalsOptions\":{\"type\":\"object\",\"properties\":{\"globals\":{\"type\":\"array\",\"items\":{\"$ref\":\"#/definitions/RestrictedGlobal\"}}},\"additionalProperties\":false},\"RestrictedGlobal\":{\"type\":\"object\",\"properties\":{\"name\":{\"type\":\"string\"},\"message\":{\"type\":\"string\"}},\"additionalProperties\":false,\"required\":[\"name\"]},\"NoRestrictedMembersOptions\":{\"type\":\"object\",\"properties\":{\"members\":{\"type\":\"array\",\"items\":{\"$ref\":\"#/definitions/RestrictedMember\"}}},\"additionalProperties\":false},\"RestrictedMember\":{\"type\":\"object\",\"properties\":{\"object\":{\"type\":\"string\"},\"property\":{\"type\":\"string\"},\"message\":{\"type\":\"string\"}},\"additionalProperties\":false,\"required\":[\"object\",\"property\"]},\"MuseaPreferDesignTokensOptions\":{\"type\":\"object\",\"properties\":{\"tokens\":{\"type\":\"array\",\"items\":{\"$ref\":\"#/definitions/MuseaDesignToken\"}}},\"additionalProperties\":false},\"MuseaDesignToken\":{\"type\":\"object\",\"properties\":{\"path\":{\"type\":\"string\"},\"value\":{\"type\":\"string\"},\"tier\":{\"type\":\"string\"}},\"additionalProperties\":false,\"required\":[\"path\",\"value\"]},\"FormatterConfig\":{\"type\":\"object\",\"properties\":{\"ignorePatterns\":{\"type\":\"array\",\"items\":{\"type\":\"string\"}},\"preset\":{\"type\":\"string\",\"enum\":[\"vize\",\"prettier\",\"compact\",\"documentation\"]},\"sortImports\":{\"oneOf\":[{\"type\":\"boolean\",\"enum\":[false]},{\"$ref\":\"#/definitions/SortImportsConfig\"}]},\"printWidth\":{\"type\":\"integer\"},\"tabWidth\":{\"type\":\"integer\"},\"useTabs\":{\"type\":\"boolean\"},\"semi\":{\"type\":\"boolean\"},\"singleQuote\":{\"type\":\"boolean\"},\"jsxSingleQuote\":{\"type\":\"boolean\"},\"trailingComma\":{\"type\":\"string\",\"enum\":[\"all\",\"none\",\"es5\"]},\"bracketSpacing\":{\"type\":\"boolean\"},\"bracketSameLine\":{\"type\":\"boolean\"},\"arrowParens\":{\"type\":\"string\",\"enum\":[\"always\",\"avoid\"]},\"endOfLine\":{\"type\":\"string\",\"enum\":[\"lf\",\"crlf\",\"cr\",\"auto\"]},\"quoteProps\":{\"type\":\"string\",\"enum\":[\"as-needed\",\"consistent\",\"preserve\"]},\"objectWrap\":{\"type\":\"string\",\"enum\":[\"preserve\",\"collapse\"]},\"singleAttributePerLine\":{\"type\":\"boolean\"},\"vueIndentScriptAndStyle\":{\"type\":\"boolean\"},\"sortAttributes\":{\"type\":\"boolean\"},\"attributeSortOrder\":{\"type\":\"string\",\"enum\":[\"alphabetical\",\"as-written\"]},\"mergeBindAndNonBindAttrs\":{\"type\":\"boolean\"},\"maxAttributesPerLine\":{\"type\":\"integer\"},\"attributeGroups\":{\"type\":\"array\",\"items\":{\"type\":\"array\",\"items\":{\"type\":\"string\"}}},\"normalizeDirectiveShorthands\":{\"type\":\"boolean\"},\"sortBlocks\":{\"type\":\"boolean\"},\"blockSpacing\":{\"type\":\"string\",\"enum\":[\"blank-line\",\"preserve\"]},\"normalizeCssQuotes\":{\"type\":\"boolean\"},\"normalizeInlineStyles\":{\"type\":\"boolean\"},\"normalizeVForParens\":{\"type\":\"boolean\"},\"selfCloseVoidElements\":{\"type\":\"boolean\"},\"reindentPreprocessorStyles\":{\"type\":\"boolean\"}},\"additionalProperties\":false},\"SortImportsConfig\":{\"type\":\"object\",\"properties\":{\"partitionByNewline\":{\"type\":\"boolean\"},\"partitionByComment\":{\"type\":\"boolean\"},\"sortSideEffects\":{\"type\":\"boolean\"},\"order\":{\"type\":\"string\",\"enum\":[\"asc\",\"desc\"]},\"ignoreCase\":{\"type\":\"boolean\"},\"newlinesBetween\":{\"type\":\"boolean\"},\"internalPattern\":{\"type\":\"array\",\"items\":{\"type\":\"string\"}},\"groups\":{\"type\":\"array\",\"items\":{\"oneOf\":[{\"type\":\"string\"},{\"type\":\"array\",\"items\":{\"type\":\"string\"}},{\"type\":\"object\",\"properties\":{\"newlinesBetween\":{\"type\":\"boolean\"}},\"additionalProperties\":false,\"required\":[\"newlinesBetween\"]}]}},\"customGroups\":{\"type\":\"array\",\"items\":{\"$ref\":\"#/definitions/ImportSortCustomGroup\"}}},\"additionalProperties\":false},\"ImportSortCustomGroup\":{\"type\":\"object\",\"properties\":{\"groupName\":{\"type\":\"string\"},\"elementNamePattern\":{\"type\":\"array\",\"items\":{\"type\":\"string\"}},\"selector\":{\"type\":\"string\"},\"modifiers\":{\"type\":\"array\",\"items\":{\"type\":\"string\"}}},\"additionalProperties\":false,\"required\":[\"groupName\"]},\"LanguageServerConfig\":{\"type\":\"object\",\"properties\":{\"enabled\":{\"type\":\"boolean\"},\"lint\":{\"type\":\"boolean\"},\"diagnostics\":{\"type\":\"boolean\"},\"typecheck\":{\"type\":\"boolean\"},\"editor\":{\"type\":\"boolean\"},\"ecosystem\":{\"type\":\"boolean\"},\"crossFile\":{\"type\":\"boolean\"},\"legacyVue2\":{\"type\":\"boolean\"},\"completion\":{\"type\":\"boolean\"},\"signatureHelp\":{\"type\":\"boolean\"},\"hover\":{\"type\":\"boolean\"},\"definition\":{\"type\":\"boolean\"},\"references\":{\"type\":\"boolean\"},\"documentSymbols\":{\"type\":\"boolean\"},\"workspaceSymbols\":{\"type\":\"boolean\"},\"formatting\":{\"type\":\"boolean\"},\"codeActions\":{\"type\":\"boolean\"},\"rename\":{\"type\":\"boolean\"},\"codeLens\":{\"type\":\"boolean\"},\"semanticTokens\":{\"type\":\"boolean\"},\"documentLinks\":{\"type\":\"boolean\"},\"foldingRanges\":{\"type\":\"boolean\"},\"inlayHints\":{\"type\":\"boolean\"},\"fileRename\":{\"type\":\"boolean\"},\"corsa\":{\"type\":\"boolean\"},\"tsgo\":{\"type\":\"boolean\"}},\"additionalProperties\":false},\"GlobalTypesConfig\":{\"type\":\"object\",\"additionalProperties\":{\"oneOf\":[{\"type\":\"string\"},{\"$ref\":\"#/definitions/GlobalTypeDeclaration\"}]}},\"GlobalTypeDeclaration\":{\"type\":\"object\",\"properties\":{\"type\":{\"type\":\"string\"},\"defaultValue\":{\"type\":\"string\"}},\"additionalProperties\":false,\"required\":[\"type\"]},\"LibConfig\":{\"type\":\"object\",\"properties\":{\"dir\":{\"type\":\"string\"},\"uiDir\":{\"type\":\"string\"},\"composableDir\":{\"type\":\"string\"},\"lockfile\":{\"type\":\"string\"},\"registries\":{\"type\":\"object\",\"additionalProperties\":{\"oneOf\":[{\"type\":\"string\"},{\"type\":\"object\",\"properties\":{\"source\":{\"type\":\"string\"},\"dir\":{\"type\":\"string\"}},\"additionalProperties\":false,\"required\":[\"source\"]}]},\"propertyNames\":{\"pattern\":\"^@[a-z0-9][a-z0-9._-]*$\"}}},\"additionalProperties\":false}}}");

// Read the source of our Vite+ factory without starting Vite, plugins or tasks.
const sourceConfigKey = Symbol.for("@vizejs/vite-plugin/vite-plus/source");

function object(value) {
  if (value === null || typeof value !== "object") return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function merge(base, own) {
  const result = { ...base };
  for (const [key, value] of Object.entries(own)) {
    result[key] = object(value) && object(result[key]) ? merge(result[key], value) : value;
  }
  return result;
}

async function resolveSource(value, env, parents = new Set()) {
  value = await value;
  if (parents.has(value)) throw new Error("Circular Vue configuration source");
  parents.add(value);
  try {
    if ((typeof value === "function" || object(value)) && sourceConfigKey in value) {
      return await resolveSource(value[sourceConfigKey], env, parents);
    }
    const config = await (typeof value === "function" ? value(env) : value);
    if (!object(config)) throw new Error("Vite config must export an object or a config function");
    rejectLegacyConfig(config);
    return config;
  } finally {
    parents.delete(value);
  }
}

function rejectLegacyConfig(source) {
  // Vitest owns boolean `extends` on inline project configs. It may retain
  // that field on the Vite config passed to configResolved. Native config
  // exports still reject extends in their own normalizer, and vue: remains
  // independently schema-validated below.
  if (Object.hasOwn(source, "extends") && typeof source.extends !== "boolean") {
    throw new Error(
      "Custom config extends is no longer supported; use defineConfig(vpConfig).withVue(vueConfig)",
    );
  }
  if (Object.hasOwn(source, "vize")) {
    throw new Error(
      "vize: configuration is no longer supported; move Vue settings to vue: in vite.config.*",
    );
  }
  for (const key of ["lint", "fmt", "pack"]) {
    const values = Array.isArray(source[key]) ? source[key] : [source[key]];
    if (values.some((value) => object(value) && Object.hasOwn(value, "vize"))) {
      throw new Error(
        key === "lint"
          ? "lint.vize is no longer supported; pass { lint: false } as defineConfig's integration options to disable the Vite+ native lint task while keeping CLI lint enabled, and put shared lint settings in vue.linter"
          : `${key}.vize: configuration is no longer supported; move Vue settings to vue: in vite.config.*`,
      );
    }
  }
}

export const VITE_CONFIG_FILE_NAMES = [
  "vite.config.ts",
  "vite.config.js",
  "vite.config.mjs",
  "vite.config.cjs",
  "vite.config.mts",
  "vite.config.cts",
];

export function isViteConfigFile(filePath) {
  return /(?:^|[/\\])vite\.config\.(?:[cm]?[jt]s)$/.test(filePath);
}

/** Project workflows support JSX without an extra feature flag. Legacy config stays unchanged. */
export function projectConfigDefaults() {
  return { typeChecker: { jsxTypecheck: true } };
}

/** Resolve just the native settings from an ordinary Vite or Vite+ export. */
export async function resolveViteConfigExport(exported, env, configDir) {
  env ??= { mode: "development", command: "serve" };
  // Dedicated Vize workflows also use commands such as lint and check. A Vite
  // function receives only Vite's serve/build discriminator, without mutation.
  if (env.command !== "build" && env.command !== "serve") {
    env = { ...env, command: "serve" };
  }
  const source = await resolveViteConfigSource(exported, env);
  return projectViteConfigSource(source, env, configDir);
}

/** Resolve an authored Vite export without projecting away Vite-owned task settings. */
export async function resolveViteConfigSource(exported, env) {
  env ??= { mode: "development", command: "serve" };
  if (env.command !== "build" && env.command !== "serve") {
    env = { ...env, command: "serve" };
  }
  return resolveSource(exported, env);
}

/** Resolve an explicitly selected CLI config as Vite config independent of its basename. */
export async function resolveExplicitViteConfigExport(exported, env, configDir) {
  env ??= { mode: "development", command: "serve" };
  if (env.command !== "build" && env.command !== "serve") {
    env = { ...env, command: "serve" };
  }
  const source = await resolveViteConfigSource(exported, env);
  return projectExplicitViteConfigSource(source, env, configDir);
}

/** Preserve an archived native export only when its shape proves that role. */
export async function resolveExplicitSerializedConfigExport(exported, env, configDir) {
  env ??= { mode: "development", command: "serve" };
  if (env.command !== "build" && env.command !== "serve") {
    env = { ...env, command: "serve" };
  }
  const source = await resolveViteConfigSource(exported, env);
  if (
    [
      "compiler",
      "typeChecker",
      "linter",
      "formatter",
      "languageServer",
      "globalTypes",
      "files",
      "ignores",
      "entries",
    ].some((key) => Object.hasOwn(source, key))
  ) {
    return source;
  }
  return projectExplicitViteConfigSource(source, env, configDir);
}

function projectExplicitViteConfigSource(source, env, configDir) {
  if (
    ["linter", "formatter", "languageServer", "globalTypes", "files", "ignores", "entries"].some(
      (key) => Object.hasOwn(source, key),
    )
  ) {
    throw new Error(
      "vize.config.* is no longer supported; move Vue settings to vue: in vite.config.* and TypeScript settings to tsconfig.json",
    );
  }
  return projectViteConfigSource(source, env, configDir);
}

/** Project already evaluated settings; the owning adapter evaluates its Vite export once. */
export async function projectViteConfigSource(source, env, configDir) {
  if (!object(source)) throw new TypeError("Vite config source must be an object");
  env ??= { mode: "development", command: "serve" };
  // Adapters may pass a native task environment after evaluating the Vite source.
  // Its legacy native callback shares the same idempotent Vite command mapping.
  if (env.command !== "build" && env.command !== "serve") env = { ...env, command: "serve" };
  rejectLegacyConfig(source);
  const selected = normalizeVueConfigOptions(source);
  const plugins = await resolveVuePlugins(selected);
  const canonical = selected === undefined ? {} : flatVueOptions(withoutPlugins(selected));
  const overrides = {};
  if (object(source.compiler)) {
    const { vueVersion, ...compiler } = source.compiler;
    const version = vueVersion ?? compiler.compatibility?.vueVersion;
    overrides.compiler = merge(
      compiler,
      version === undefined
        ? {}
        : {
            // Numeric 0.1 is the newly public spelling of Vue 0.10.
            compatibility: {
              vueVersion: String(version === 0.1 ? "0.10" : version === "legacy" ? 2 : version),
            },
          },
    );
  }
  if (typeof source.typecheck === "boolean") overrides.typeChecker = { enabled: source.typecheck };
  else if (object(source.typecheck)) overrides.typeChecker = source.typecheck;
  if (object(source.lint)) {
    const linter = projectVitePlusLintConfig(source.lint);
    validateVueOption(linter, { $ref: "#/definitions/LinterConfig" }, "lint");
    if (Object.keys(linter).length !== 0) overrides.linter = linter;
    // Host overrides stay on the untouched Vite source. Their lint-only
    // excludeFiles scopes cannot use shared entries without changing other
    // commands' file selection. Only the global controls are projected here.
  }
  const lint = source.lint?.vue;
  if (typeof lint === "boolean") {
    overrides.linter = overlayVueOptions(overrides.linter ?? {}, { enabled: lint });
  } else if (object(lint)) {
    const { typecheck: _typecheck, locale: _locale, helpLevel: _helpLevel, ...native } = lint;
    overrides.linter = overlayVueOptions(overrides.linter ?? {}, native, "linter");
  }
  if (object(source.fmt)) {
    // Share supported formatter controls without forwarding host-owned tasks,
    // language switches, or options that the native formatter does not expose.
    const keys = vueOptionSchema.definitions.FormatterConfig.properties;
    const common = Object.fromEntries(
      Object.entries(source.fmt).filter(([key]) => Object.hasOwn(keys, key)),
    );
    // Excluding every Vue file from Oxfmt hands `.vue` to Vize, like the
    // integration's own `**/*.vue` entry; it never excludes them from Vize.
    if (Array.isArray(common.ignorePatterns)) {
      common.ignorePatterns = common.ignorePatterns.filter(
        (pattern) => !excludesEveryVueFile(pattern),
      );
    }
    overrides.formatter = overlayVueOptions(common, object(source.fmt.vue) ? source.fmt.vue : {});
    validateVueOption(overrides.formatter, { $ref: "#/definitions/FormatterConfig" }, "fmt");
  }
  const root = typeof source.root === "string" ? resolve(configDir ?? ".", source.root) : configDir;
  const config = overlayVueOptions(merge(projectConfigDefaults(), overrides), canonical);
  return withPluginPlan(
    root ? { ...projectPaths(config, root, false), __vizeProjectRoot: root } : config,
    plugins,
  );
}

// Separate functions, so configs without plugins never compile these imports.
function pluginHost() {
  return import("./plugin-host.js");
}

function pluginTools() {
  return import("./plugin-tools.js");
}

/** The native lint sidecar: resolve the plan of an authored Vite export once and
 * return the function that runs each plugin lint request against it. */
export async function openViteConfigPluginLint(exported, configPath) {
  const projected = await resolveViteConfigExport(exported, undefined, resolve(configPath, ".."));
  const tools = await pluginTools();
  const plan = projected[RESOLVED_PLUGIN_PLAN];
  return (request) => tools.runPluginLintJobs(plan, request);
}

/** In-process hosts read the resolved plan, including callbacks, under this key. */
export const RESOLVED_PLUGIN_PLAN = Symbol.for("vize.plugin.plan");

// `vue.plugins` is resolved once into the canonical plan. A list without entries
// never loads the plugin host and leaves the projection byte-identical; a
// non-empty plan travels as canonical data.
async function resolveVuePlugins(selected) {
  const entries = object(selected) ? selected.plugins : undefined;
  if (entries === undefined) return undefined;
  if (Array.isArray(entries) && entries.every((entry) => entry === false || entry == null))
    return undefined;
  const host = await pluginHost();
  const resolved = host.resolvePluginPlan(entries);
  if (host.isEmptyPluginPlan(resolved.plan)) return undefined;
  host.refuseUnimplementedCapabilities(resolved.plan);
  return resolved;
}

function withPluginPlan(config, resolved) {
  if (resolved === undefined) return config;
  const projected = {
    ...config,
    __vizePluginPlan: { digest: resolved.digest, plan: resolved.plan },
  };
  Object.defineProperty(projected, RESOLVED_PLUGIN_PLAN, { value: resolved });
  return projected;
}

function withoutPlugins(selected) {
  if (!object(selected) || !Object.hasOwn(selected, "plugins")) return selected;
  const { plugins: _plugins, ...rest } = selected;
  return rest;
}

/** `vize plugin inspect`: the plan and per-product admission, refused capabilities included. */
export async function inspectViteConfigPlugins(exported, env) {
  const source = await resolveViteConfigSource(exported, env);
  rejectLegacyConfig(source);
  const selected = normalizeVueConfigOptions(source);
  const [host, tools] = await Promise.all([pluginHost(), pluginTools()]);
  return tools.inspectPluginPlan(
    host.resolvePluginPlan(object(selected) ? selected.plugins : undefined),
  );
}

// `*.vue` and `**/*.vue` match Vue files at every depth.
function excludesEveryVueFile(pattern) {
  if (typeof pattern !== "string") return false;
  let rest = pattern;
  while (rest.startsWith("**/")) rest = rest.slice(3);
  return rest === "*.vue";
}

/** Validate only canonical settings; selecting them never evaluates a legacy callback. */
export function vueConfigOptions(source) {
  const selected = source.vue;
  if (selected !== undefined) {
    // The plugin resolver owns `plugins`; entries carry callbacks, not schema data.
    validateVueOption(withoutPlugins(selected), vueOptionSchema, "vue");
    assertVueActionAliases(selected, "vue");
  }
  return selected;
}

/** Resolve preferred action names to the native section names without mutating authored input. */
function normalizeVueConfigOptions(source) {
  const selected = vueConfigOptions(source);
  return selected === undefined ? undefined : normalizeVueActionAliases(selected, "vue");
}

/** Share canonical composition with adapters while their other Vite fields keep Vite merging. */
export function mergeVueConfigOptions(base, own) {
  vueConfigOptions({ vue: base });
  vueConfigOptions({ vue: own });
  if (base === undefined) return own;
  if (own === undefined) return base;
  const result = overlayVueOptions(base, own);
  vueConfigOptions({ vue: result });
  return result;
}

const vueActionAliases = [
  ["compile", "compiler"],
  ["typeCheck", "typeChecker"],
  ["fmt", "formatter"],
];

function assertVueActionAliases(value, label) {
  for (const [action, compatibility] of vueActionAliases) {
    if (value[action] !== undefined && value[compatibility] !== undefined) {
      throw new TypeError(
        `${label}.${action}: conflicts with compatibility alias ${label}.${compatibility}; remove ${label}.${compatibility} and use ${label}.${action}`,
      );
    }
  }
  if (value.lint !== undefined && value.linter !== undefined) {
    throw new TypeError(
      `${label}.lint: conflicts with compatibility alias ${label}.linter; remove ${label}.linter and use ${label}.lint, with native rules under settings.vize`,
    );
  }
  for (let index = 0; index < (value.entries?.length ?? 0); index++) {
    assertVueActionAliases(value.entries[index], `${label}.entries[${index}]`);
  }
}

function normalizeVueActionAliases(value, label) {
  assertVueActionAliases(value, label);
  const result = { ...value };
  for (const [action, compatibility] of vueActionAliases) {
    if (result[action] === undefined) continue;
    result[compatibility] = result[action];
    delete result[action];
  }
  if (result.lint !== undefined) {
    const lint = result.lint;
    const linter = projectVitePlusLintConfig(lint);
    validateVueOption(linter, { $ref: "#/definitions/LinterConfig" }, `${label}.lint`);
    result.linter = linter;
    delete result.lint;
    const projectedEntries = projectVitePlusLintOverrides(lint, `${label}.lint`);
    if (projectedEntries.length !== 0) {
      result.entries = [...projectedEntries, ...(result.entries ?? [])];
    }
  }
  if (Array.isArray(result.entries)) {
    result.entries = result.entries.map((entry, index) =>
      normalizeVueActionAliases(entry, `${label}.entries[${index}]`),
    );
  }
  return result;
}

function projectVitePlusLintConfig(lint) {
  const settings = object(lint.settings?.vize) ? lint.settings.vize : {};
  const linter = {};
  for (const key of ["preset", "typeAware"]) {
    if (settings[key] !== undefined) linter[key] = settings[key];
  }
  const rules = {};
  const ruleOptions = {};
  for (const [id, entry] of Object.entries(object(lint.rules) ? lint.rules : {})) {
    if (!id.startsWith("vize/")) continue;
    const name = id.slice("vize/".length);
    const rawSeverity = Array.isArray(entry) ? entry[0] : entry;
    const severity =
      rawSeverity === 0
        ? "off"
        : rawSeverity === 1
          ? "warn"
          : rawSeverity === 2
            ? "error"
            : rawSeverity;
    if (severity === "off" || severity === "warn" || severity === "error") {
      rules[name] = severity;
    } else {
      throw new TypeError(`lint.rules.${id}: unsupported rule severity`);
    }
    if (Array.isArray(entry) && entry[1] !== undefined) {
      ruleOptions[name] = entry[1];
    }
  }
  if (Object.keys(rules).length !== 0) linter.rules = rules;
  if (Object.keys(ruleOptions).length !== 0) linter.ruleOptions = ruleOptions;
  return linter;
}

function projectVitePlusLintOverrides(lint, label) {
  if (!Array.isArray(lint.overrides)) return [];
  return lint.overrides.flatMap((override, index) => {
    if (!object(override)) return [];
    const linter = projectVitePlusLintConfig(override);
    if (linter.rules === undefined && linter.ruleOptions === undefined) return [];
    validateVueOption(
      linter,
      { $ref: "#/definitions/LinterConfig" },
      `${label}.overrides[${index}]`,
    );
    const files = stringArray(override.files, `${label}.overrides[${index}].files`);
    const ignores =
      override.excludeFiles === undefined
        ? undefined
        : stringArray(override.excludeFiles, `${label}.overrides[${index}].excludeFiles`);
    return [{ files, ...(ignores === undefined ? {} : { ignores }), linter }];
  });
}

function stringArray(value, label) {
  if (!Array.isArray(value) || !value.every((entry) => typeof entry === "string")) {
    throw new TypeError(`${label}: must be an array of strings to project vize/* rules`);
  }
  return [...value];
}

function flatVueOptions(selected) {
  const { version, entries, ...sections } = selected;
  return {
    ...sections,
    ...(version === undefined ? {} : { vue: { version } }),
    ...(entries === undefined ? {} : { entries: entries.map(flatVueOptions) }),
  };
}

// Native arrays and whole rule policies replace; undefined remains absent.
function overlayVueOptions(base, own, path = "") {
  const result = { ...base };
  for (const [key, value] of Object.entries(own)) {
    if (value === undefined) continue;
    const previous = Object.hasOwn(result, key) ? result[key] : undefined;
    Object.defineProperty(result, key, {
      value:
        path !== "linter.ruleOptions" && object(value) && object(previous)
          ? overlayVueOptions(previous, value, path ? `${path}.${key}` : key)
          : value,
      enumerable: true,
      configurable: true,
      writable: true,
    });
  }
  return result;
}

const validateVueOption = createVueOptionValidator(
  vueOptionSchema.definitions,
  object,
  vueOptionSchema.definitions.LintRuleOptions.properties["vue/attribute-hyphenation"],
);

// Vite-owned settings use its root. Dedicated Vize files keep their established
// config-directory path contract, and CLI arguments never pass through here.
function projectPaths(config, root, entry) {
  if (!root || !object(config)) return config;
  const result = { ...config };
  if (
    typeof config.basePath === "string" ||
    config.files !== undefined ||
    (entry && config.ignores !== undefined)
  ) {
    result.basePath = resolve(root, config.basePath ?? ".");
  }
  if (Array.isArray(config.entries)) {
    result.entries = config.entries.map((value) => projectPaths(value, root, true));
  }
  if (object(config.typeChecker)) {
    result.typeChecker = { ...config.typeChecker };
    for (const key of ["tsconfig", "corsaPath", "tsgoPath", "tsrsPath", "globalsFile"]) {
      if (typeof config.typeChecker[key] === "string") {
        result.typeChecker[key] = resolve(root, config.typeChecker[key]);
      }
    }
  }
  return result;
}
