//! Stable registry names for the built-in script rules.
//!
//! Each rule has a `RULE_*` identifier and an entry in the ordered name lists.
//! When adding a rule, add its `RULE_*` const here and append the name to
//! [`ALL_BUILTIN_SCRIPT_RULE_NAMES`] (and, unless it is one of the first two
//! opinionated rules, to the test-only [`OPT_IN_SCRIPT_RULE_NAMES`]), matching
//! the entry order used in `rules.rs`.

pub const RULE_NO_OPTIONS_API: &str = "script/no-options-api";
pub const RULE_NO_GET_CURRENT_INSTANCE: &str = "script/no-get-current-instance";
pub const RULE_NO_NEXT_TICK: &str = "script/no-next-tick";
pub const RULE_PINIA_PREFER_STORE_TO_REFS: &str = "ecosystem/pinia-prefer-store-to-refs";
pub const RULE_VUE_ROUTER_PREFER_NAMED_PUSH: &str = "ecosystem/vue-router-prefer-named-push";
pub const RULE_VUE_TEST_UTILS_NO_HTML_SNAPSHOT: &str = "ecosystem/vue-test-utils-no-html-snapshot";
pub const RULE_NUXT_PREFER_IMPORT_META: &str = "nuxt/prefer-import-meta";
pub const RULE_NUXT_NO_PAGE_META_RUNTIME_VALUES: &str = "nuxt/no-page-meta-runtime-values";
pub const RULE_NUXT_NO_CONFIG_TEST_KEY: &str = "nuxt/no-nuxt-config-test-key";
pub const RULE_NUXT_CONFIG_KEYS_ORDER: &str = "nuxt/nuxt-config-keys-order";
pub const RULE_PREFER_COMPUTED: &str = "script/prefer-computed";
pub const RULE_NO_ASYNC_IN_COMPUTED: &str = "script/no-async-in-computed";
pub const RULE_NO_REACTIVE_DESTRUCTURE: &str = "script/no-reactive-destructure";
pub const RULE_NO_TOP_LEVEL_REF_IN_SCRIPT: &str = "script/no-top-level-ref-in-script";
pub const RULE_PREFER_REF_OVER_REACTIVE: &str = "script/prefer-ref-over-reactive";
pub const RULE_PREFER_USE_TEMPLATE_REF: &str = "script/prefer-use-template-ref";
pub const RULE_PREFER_USE_SLOTS: &str = "script/prefer-use-slots";
pub const RULE_PREFER_USE_ATTRS: &str = "script/prefer-use-attrs";
pub const RULE_PREFER_USE_ID: &str = "script/prefer-use-id";
pub const RULE_PREFER_IMPORT_FROM_VUE: &str = "script/prefer-import-from-vue";
pub const RULE_NO_WITH_DEFAULTS: &str = "script/no-with-defaults";
pub const RULE_NO_DEEP_DESTRUCTURE_IN_PROPS: &str = "script/no-deep-destructure-in-props";
pub const RULE_NO_INTERNAL_IMPORTS: &str = "script/no-internal-imports";
pub const RULE_NO_IMPORT_COMPILER_MACROS: &str = "script/no-import-compiler-macros";
pub const RULE_NO_RESERVED_IDENTIFIERS: &str = "script/no-reserved-identifiers";
pub const RULE_NO_RESTRICTED_GLOBALS: &str = "script/no-restricted-globals";
pub const RULE_NO_RESTRICTED_MEMBERS: &str = "script/no-restricted-members";
pub const RULE_NO_RESERVED_KEYS: &str = "script/no-reserved-keys";
pub const RULE_REQUIRE_SYMBOL_PROVIDE: &str = "script/require-symbol-provide";
pub const RULE_REQUIRE_FUNCTION_RETURN_TYPE: &str = "script/require-function-return-type";
pub const RULE_NO_DUPE_KEYS: &str = "script/no-dupe-keys";
pub const RULE_NO_SIDE_EFFECTS_IN_COMPUTED: &str = "script/no-side-effects-in-computed-properties";
pub const RULE_NO_ARROW_FUNCTIONS_IN_WATCH: &str = "script/no-arrow-functions-in-watch";
pub const RULE_NO_EXPORT_IN_SCRIPT_SETUP: &str = "script/no-export-in-script-setup";
pub const RULE_NO_DEPRECATED_DOLLAR_LISTENERS_API: &str =
    "script/no-deprecated-dollar-listeners-api";
pub const RULE_NO_POTENTIAL_COMPONENT_OPTION_TYPO: &str =
    "script/no-potential-component-option-typo";
pub const RULE_RETURN_IN_COMPUTED_PROPERTY: &str = "script/return-in-computed-property";
pub const RULE_NO_DEPRECATED_DOLLAR_SCOPEDSLOTS_API: &str =
    "script/no-deprecated-dollar-scopedslots-api";
pub const RULE_NO_DEPRECATED_DATA_OBJECT_DECLARATION: &str =
    "script/no-deprecated-data-object-declaration";
pub const RULE_NO_DEPRECATED_DESTROYED_LIFECYCLE: &str = "script/no-deprecated-destroyed-lifecycle";
pub const RULE_NO_DEPRECATED_EVENTS_API: &str = "script/no-deprecated-events-api";
pub const RULE_COMPONENT_OPTIONS_NAME_CASING: &str = "script/component-options-name-casing";
pub const RULE_REQUIRE_PROP_TYPE_CONSTRUCTOR: &str = "script/require-prop-type-constructor";
pub const RULE_DEFINE_MACROS_ORDER: &str = "script/define-macros-order";
pub const RULE_DEFINE_EMITS_DECLARATION: &str = "script/define-emits-declaration";
pub const RULE_NO_USE_COMPUTED_PROPERTY_LIKE_METHOD: &str =
    "script/no-use-computed-property-like-method";
pub const RULE_DEFINE_PROPS_DECLARATION: &str = "script/define-props-declaration";
pub const RULE_NO_REQUIRED_PROP_WITH_DEFAULT: &str = "script/no-required-prop-with-default";
pub const RULE_NO_DEPRECATED_PROPS_DEFAULT_THIS: &str = "script/no-deprecated-props-default-this";
pub const RULE_NO_BOOLEAN_DEFAULT: &str = "script/no-boolean-default";
pub const RULE_VALID_NEXT_TICK: &str = "script/valid-next-tick";
pub const RULE_VALID_DEFINE_OPTIONS: &str = "script/valid-define-options";
pub const RULE_DEFINE_PROPS_DESTRUCTURING: &str = "script/define-props-destructuring";
pub const RULE_REQUIRE_TYPED_REF: &str = "script/require-typed-ref";
pub const RULE_PREFER_DEFINE_OPTIONS: &str = "script/prefer-define-options";
pub const RULE_REQUIRE_DEFAULT_PROP: &str = "script/require-default-prop";
pub const RULE_REQUIRE_PROP_TYPES: &str = "script/require-prop-types";
pub const RULE_NO_RESERVED_PROPS: &str = "script/no-reserved-props";
pub const RULE_NO_UNUSED_EMIT_DECLARATIONS: &str = "script/no-unused-emit-declarations";
pub const RULE_RETURN_IN_EMITS_VALIDATOR: &str = "script/return-in-emits-validator";
pub const RULE_VALID_DEFINE_PROPS: &str = "script/valid-define-props";
pub const RULE_VALID_DEFINE_EMITS: &str = "script/valid-define-emits";
pub const RULE_REQUIRE_VALID_DEFAULT_PROP: &str = "script/require-valid-default-prop";
pub const RULE_REQUIRE_TYPED_OBJECT_PROP: &str = "script/require-typed-object-prop";
pub const RULE_CUSTOM_EVENT_NAME_CASING: &str = "script/custom-event-name-casing";
pub const RULE_CONSISTENT_PROPS_EMITS_KEY_QUOTES: &str = "script/consistent-props-emits-key-quotes";
pub const RULE_NO_REF_AS_OPERAND: &str = "script/no-ref-as-operand";
pub const RULE_REQUIRE_EXPLICIT_SLOTS: &str = "script/require-explicit-slots";
pub const RULE_NO_DUPLICATE_ATTR_INHERITANCE: &str = "script/no-duplicate-attr-inheritance";
pub const RULE_NO_MULTIPLE_SLOT_ARGS: &str = "script/no-multiple-slot-args";
pub const RULE_REQUIRE_EXPLICIT_EMITS: &str = "script/require-explicit-emits";
pub const RULE_NO_UNSTABLE_NESTED_COMPONENTS: &str = "script/no-unstable-nested-components";
pub const RULE_REQUIRE_DEFINE_COMPONENT: &str = "script/require-define-component";
pub const RULE_NO_LIFECYCLE_AFTER_AWAIT: &str = "script/no-lifecycle-after-await";
pub const RULE_NO_WATCH_AFTER_AWAIT: &str = "script/no-watch-after-await";
pub const RULE_NO_EXPOSE_AFTER_AWAIT: &str = "script/no-expose-after-await";
pub const RULE_NO_COMPUTED_PROPERTIES_IN_DATA: &str = "script/no-computed-properties-in-data";
pub const RULE_NO_DEPRECATED_DELETE_SET: &str = "script/no-deprecated-delete-set";
pub const RULE_NO_DEPRECATED_MODEL_DEFINITION: &str = "script/no-deprecated-model-definition";
pub const RULE_NO_DEPRECATED_VUE_CONFIG_KEYCODES: &str = "script/no-deprecated-vue-config-keycodes";
pub const RULE_REQUIRE_RENDER_RETURN: &str = "script/require-render-return";
pub const RULE_JSX_USES_VARS: &str = "vue/jsx-uses-vars";
pub const RULE_REQUIRE_SLOTS_AS_FUNCTIONS: &str = "script/require-slots-as-functions";
pub const RULE_ONE_COMPONENT_PER_FILE: &str = "script/one-component-per-file";
pub const RULE_ORDER_IN_COMPONENTS: &str = "script/order-in-components";
pub const RULE_PREFER_DEFINE_EMITS_BINDING: &str = "script/prefer-define-emits-binding";
pub const RULE_NO_REF_OBJECT_REACTIVITY_LOSS: &str = "vue/no-ref-object-reactivity-loss";
pub const RULE_NO_SETUP_PROPS_REACTIVITY_LOSS: &str = "vue/no-setup-props-reactivity-loss";
pub const RULE_NO_THIS_IN_BEFORE_ROUTE_ENTER: &str = "vue/no-this-in-before-route-enter";
pub const RULE_REQUIRE_EXPOSE: &str = "vue/require-expose";
pub const RULE_PREFER_PROP_TYPE_BOOLEAN_FIRST: &str = "vue/prefer-prop-type-boolean-first";
pub const RULE_VALID_MODEL_DEFINITION: &str = "vue/valid-model-definition";
pub const RULE_CONSISTENT_TYPE_IMPORTS: &str = "script/consistent-type-imports";
pub const RULE_NO_TEMPLATE_REF_OUTSIDE_INSTANCE: &str = "script/no-template-ref-outside-instance";

pub const ALL_BUILTIN_SCRIPT_RULE_NAMES: &[&str] = &[
    RULE_NO_OPTIONS_API,
    RULE_NO_GET_CURRENT_INSTANCE,
    RULE_NO_NEXT_TICK,
    RULE_PINIA_PREFER_STORE_TO_REFS,
    RULE_VUE_ROUTER_PREFER_NAMED_PUSH,
    RULE_VUE_TEST_UTILS_NO_HTML_SNAPSHOT,
    RULE_NUXT_PREFER_IMPORT_META,
    RULE_NUXT_NO_PAGE_META_RUNTIME_VALUES,
    RULE_NUXT_NO_CONFIG_TEST_KEY,
    RULE_NUXT_CONFIG_KEYS_ORDER,
    RULE_PREFER_COMPUTED,
    RULE_NO_ASYNC_IN_COMPUTED,
    RULE_NO_REACTIVE_DESTRUCTURE,
    RULE_NO_TOP_LEVEL_REF_IN_SCRIPT,
    RULE_PREFER_REF_OVER_REACTIVE,
    RULE_PREFER_USE_TEMPLATE_REF,
    RULE_PREFER_USE_SLOTS,
    RULE_PREFER_USE_ATTRS,
    RULE_PREFER_USE_ID,
    RULE_PREFER_IMPORT_FROM_VUE,
    RULE_NO_WITH_DEFAULTS,
    RULE_NO_DEEP_DESTRUCTURE_IN_PROPS,
    RULE_NO_INTERNAL_IMPORTS,
    RULE_NO_IMPORT_COMPILER_MACROS,
    RULE_NO_RESERVED_IDENTIFIERS,
    RULE_NO_RESTRICTED_GLOBALS,
    RULE_NO_RESTRICTED_MEMBERS,
    RULE_NO_RESERVED_KEYS,
    RULE_REQUIRE_SYMBOL_PROVIDE,
    RULE_REQUIRE_FUNCTION_RETURN_TYPE,
    RULE_NO_DUPE_KEYS,
    RULE_NO_SIDE_EFFECTS_IN_COMPUTED,
    RULE_NO_ARROW_FUNCTIONS_IN_WATCH,
    RULE_NO_EXPORT_IN_SCRIPT_SETUP,
    RULE_NO_DEPRECATED_DOLLAR_LISTENERS_API,
    RULE_NO_POTENTIAL_COMPONENT_OPTION_TYPO,
    RULE_RETURN_IN_COMPUTED_PROPERTY,
    RULE_NO_DEPRECATED_DOLLAR_SCOPEDSLOTS_API,
    RULE_NO_DEPRECATED_DATA_OBJECT_DECLARATION,
    RULE_NO_DEPRECATED_DESTROYED_LIFECYCLE,
    RULE_NO_DEPRECATED_EVENTS_API,
    RULE_COMPONENT_OPTIONS_NAME_CASING,
    RULE_REQUIRE_PROP_TYPE_CONSTRUCTOR,
    RULE_DEFINE_MACROS_ORDER,
    RULE_DEFINE_EMITS_DECLARATION,
    RULE_NO_USE_COMPUTED_PROPERTY_LIKE_METHOD,
    RULE_DEFINE_PROPS_DECLARATION,
    RULE_NO_REQUIRED_PROP_WITH_DEFAULT,
    RULE_NO_DEPRECATED_PROPS_DEFAULT_THIS,
    RULE_NO_BOOLEAN_DEFAULT,
    RULE_VALID_NEXT_TICK,
    RULE_VALID_DEFINE_OPTIONS,
    RULE_DEFINE_PROPS_DESTRUCTURING,
    RULE_REQUIRE_TYPED_REF,
    RULE_PREFER_DEFINE_OPTIONS,
    RULE_REQUIRE_DEFAULT_PROP,
    RULE_REQUIRE_PROP_TYPES,
    RULE_NO_RESERVED_PROPS,
    RULE_NO_UNUSED_EMIT_DECLARATIONS,
    RULE_RETURN_IN_EMITS_VALIDATOR,
    RULE_VALID_DEFINE_PROPS,
    RULE_VALID_DEFINE_EMITS,
    RULE_REQUIRE_VALID_DEFAULT_PROP,
    RULE_REQUIRE_TYPED_OBJECT_PROP,
    RULE_CUSTOM_EVENT_NAME_CASING,
    RULE_CONSISTENT_PROPS_EMITS_KEY_QUOTES,
    RULE_NO_REF_AS_OPERAND,
    RULE_REQUIRE_EXPLICIT_SLOTS,
    RULE_NO_DUPLICATE_ATTR_INHERITANCE,
    RULE_NO_MULTIPLE_SLOT_ARGS,
    RULE_REQUIRE_EXPLICIT_EMITS,
    RULE_NO_UNSTABLE_NESTED_COMPONENTS,
    RULE_REQUIRE_DEFINE_COMPONENT,
    RULE_NO_LIFECYCLE_AFTER_AWAIT,
    RULE_NO_WATCH_AFTER_AWAIT,
    RULE_NO_EXPOSE_AFTER_AWAIT,
    RULE_NO_COMPUTED_PROPERTIES_IN_DATA,
    RULE_NO_DEPRECATED_DELETE_SET,
    RULE_NO_DEPRECATED_MODEL_DEFINITION,
    RULE_NO_DEPRECATED_VUE_CONFIG_KEYCODES,
    RULE_REQUIRE_RENDER_RETURN,
    RULE_JSX_USES_VARS,
    RULE_REQUIRE_SLOTS_AS_FUNCTIONS,
    RULE_ONE_COMPONENT_PER_FILE,
    RULE_ORDER_IN_COMPONENTS,
    RULE_PREFER_DEFINE_EMITS_BINDING,
    RULE_NO_REF_OBJECT_REACTIVITY_LOSS,
    RULE_NO_SETUP_PROPS_REACTIVITY_LOSS,
    RULE_NO_THIS_IN_BEFORE_ROUTE_ENTER,
    RULE_REQUIRE_EXPOSE,
    RULE_PREFER_PROP_TYPE_BOOLEAN_FIRST,
    RULE_VALID_MODEL_DEFINITION,
    RULE_CONSISTENT_TYPE_IMPORTS,
    RULE_NO_TEMPLATE_REF_OUTSIDE_INSTANCE,
];

pub const OPT_IN_SCRIPT_RULE_NAMES: &[&str] = &[
    RULE_NO_NEXT_TICK,
    RULE_PINIA_PREFER_STORE_TO_REFS,
    RULE_VUE_ROUTER_PREFER_NAMED_PUSH,
    RULE_VUE_TEST_UTILS_NO_HTML_SNAPSHOT,
    RULE_NUXT_PREFER_IMPORT_META,
    RULE_NUXT_NO_PAGE_META_RUNTIME_VALUES,
    RULE_NUXT_NO_CONFIG_TEST_KEY,
    RULE_NUXT_CONFIG_KEYS_ORDER,
    RULE_PREFER_COMPUTED,
    RULE_NO_ASYNC_IN_COMPUTED,
    RULE_NO_REACTIVE_DESTRUCTURE,
    RULE_NO_TOP_LEVEL_REF_IN_SCRIPT,
    RULE_PREFER_REF_OVER_REACTIVE,
    RULE_PREFER_USE_TEMPLATE_REF,
    RULE_PREFER_USE_SLOTS,
    RULE_PREFER_USE_ATTRS,
    RULE_PREFER_USE_ID,
    RULE_PREFER_IMPORT_FROM_VUE,
    RULE_NO_WITH_DEFAULTS,
    RULE_NO_DEEP_DESTRUCTURE_IN_PROPS,
    RULE_NO_INTERNAL_IMPORTS,
    RULE_NO_IMPORT_COMPILER_MACROS,
    RULE_NO_RESERVED_IDENTIFIERS,
    RULE_NO_RESTRICTED_GLOBALS,
    RULE_NO_RESTRICTED_MEMBERS,
    RULE_NO_RESERVED_KEYS,
    RULE_REQUIRE_SYMBOL_PROVIDE,
    RULE_REQUIRE_FUNCTION_RETURN_TYPE,
    RULE_NO_DUPE_KEYS,
    RULE_NO_SIDE_EFFECTS_IN_COMPUTED,
    RULE_NO_ARROW_FUNCTIONS_IN_WATCH,
    RULE_NO_EXPORT_IN_SCRIPT_SETUP,
    RULE_NO_DEPRECATED_DOLLAR_LISTENERS_API,
    RULE_NO_POTENTIAL_COMPONENT_OPTION_TYPO,
    RULE_RETURN_IN_COMPUTED_PROPERTY,
    RULE_NO_DEPRECATED_DOLLAR_SCOPEDSLOTS_API,
    RULE_NO_DEPRECATED_DATA_OBJECT_DECLARATION,
    RULE_NO_DEPRECATED_DESTROYED_LIFECYCLE,
    RULE_NO_DEPRECATED_EVENTS_API,
    RULE_COMPONENT_OPTIONS_NAME_CASING,
    RULE_REQUIRE_PROP_TYPE_CONSTRUCTOR,
    RULE_DEFINE_MACROS_ORDER,
    RULE_DEFINE_EMITS_DECLARATION,
    RULE_NO_USE_COMPUTED_PROPERTY_LIKE_METHOD,
    RULE_DEFINE_PROPS_DECLARATION,
    RULE_NO_REQUIRED_PROP_WITH_DEFAULT,
    RULE_NO_DEPRECATED_PROPS_DEFAULT_THIS,
    RULE_NO_BOOLEAN_DEFAULT,
    RULE_VALID_NEXT_TICK,
    RULE_VALID_DEFINE_OPTIONS,
    RULE_DEFINE_PROPS_DESTRUCTURING,
    RULE_REQUIRE_TYPED_REF,
    RULE_PREFER_DEFINE_OPTIONS,
    RULE_REQUIRE_DEFAULT_PROP,
    RULE_REQUIRE_PROP_TYPES,
    RULE_NO_RESERVED_PROPS,
    RULE_NO_UNUSED_EMIT_DECLARATIONS,
    RULE_RETURN_IN_EMITS_VALIDATOR,
    RULE_VALID_DEFINE_PROPS,
    RULE_VALID_DEFINE_EMITS,
    RULE_REQUIRE_VALID_DEFAULT_PROP,
    RULE_REQUIRE_TYPED_OBJECT_PROP,
    RULE_CUSTOM_EVENT_NAME_CASING,
    RULE_CONSISTENT_PROPS_EMITS_KEY_QUOTES,
    RULE_NO_REF_AS_OPERAND,
    RULE_REQUIRE_EXPLICIT_SLOTS,
    RULE_NO_DUPLICATE_ATTR_INHERITANCE,
    RULE_NO_MULTIPLE_SLOT_ARGS,
    RULE_REQUIRE_EXPLICIT_EMITS,
    RULE_NO_UNSTABLE_NESTED_COMPONENTS,
    RULE_REQUIRE_DEFINE_COMPONENT,
    RULE_NO_LIFECYCLE_AFTER_AWAIT,
    RULE_NO_WATCH_AFTER_AWAIT,
    RULE_NO_EXPOSE_AFTER_AWAIT,
    RULE_NO_COMPUTED_PROPERTIES_IN_DATA,
    RULE_NO_DEPRECATED_DELETE_SET,
    RULE_NO_DEPRECATED_MODEL_DEFINITION,
    RULE_NO_DEPRECATED_VUE_CONFIG_KEYCODES,
    RULE_REQUIRE_RENDER_RETURN,
    RULE_JSX_USES_VARS,
    RULE_REQUIRE_SLOTS_AS_FUNCTIONS,
    RULE_ONE_COMPONENT_PER_FILE,
    RULE_ORDER_IN_COMPONENTS,
    RULE_PREFER_DEFINE_EMITS_BINDING,
    RULE_NO_REF_OBJECT_REACTIVITY_LOSS,
    RULE_NO_SETUP_PROPS_REACTIVITY_LOSS,
    RULE_NO_THIS_IN_BEFORE_ROUTE_ENTER,
    RULE_REQUIRE_EXPOSE,
    RULE_PREFER_PROP_TYPE_BOOLEAN_FIRST,
    RULE_VALID_MODEL_DEFINITION,
    RULE_CONSISTENT_TYPE_IMPORTS,
    RULE_NO_TEMPLATE_REF_OUTSIDE_INSTANCE,
];
