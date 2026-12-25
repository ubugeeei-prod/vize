//! `<rule>.description` for script rules `script/no-restricted-globals`
//! onward, and the type-aware rules. Registered by
//! [`crate::i18n_rules_markup`], whose module docs state the contract.

/// `(key, en)`.
pub(crate) static ENTRIES: &[(&str, &str)] = &[
    (
        "type/strict-boolean-expressions.description",
        "Require safe boolean expressions in script and template conditions",
    ),
    (
        "script/no-restricted-globals.description",
        "Disallow references to runtime-environment globals that must go through a typed wrapper",
    ),
    (
        "script/no-restricted-members.description",
        "Disallow project-configured object.property member accesses",
    ),
    (
        "script/no-side-effects-in-computed-properties.description",
        "Disallow side effects in Options API computed getters",
    ),
    (
        "script/no-template-ref-outside-instance.description",
        "Disallow useTemplateRef() where no component instance runs it",
    ),
    (
        "script/no-top-level-ref-in-script.description",
        "Disallow top-level ref/reactive to prevent Cross-Request State Pollution",
    ),
    (
        "script/no-unstable-nested-components.description",
        "Disallow component definitions inside setup or render functions",
    ),
    (
        "script/no-unused-emit-declarations.description",
        "Flag declared events that are never emitted",
    ),
    (
        "script/no-use-computed-property-like-method.description",
        "Disallow calling an Options API computed property like a method",
    ),
    (
        "script/no-watch-after-await.description",
        "Disallow watchers registered after an await in setup() without keeping their stop handle",
    ),
    (
        "script/no-with-defaults.description",
        "Discourage withDefaults in favor of destructuring defaults (Vue 3.5+)",
    ),
    (
        "script/one-component-per-file.description",
        "Disallow more than one component definition in a file",
    ),
    (
        "script/order-in-components.description",
        "Enforce the default order of properties in component options",
    ),
    (
        "script/prefer-computed.description",
        "Prefer computed() for derived reactive state",
    ),
    (
        "script/prefer-define-emits-binding.description",
        "Prefer the captured defineEmits function over template $emit",
    ),
    (
        "script/prefer-define-options.description",
        "Prefer defineOptions() over a default export paired with <script setup>",
    ),
    (
        "script/prefer-import-from-vue.description",
        "Prefer importing from 'vue' instead of internal packages",
    ),
    (
        "script/prefer-ref-over-reactive.description",
        "Recommend using ref() over reactive() for state management",
    ),
    (
        "script/prefer-use-attrs.description",
        "Recommend using useAttrs() over context.attrs",
    ),
    (
        "script/prefer-use-id.description",
        "Recommend using useId() for generating unique IDs (Vue 3.5+)",
    ),
    (
        "script/prefer-use-slots.description",
        "Recommend using useSlots() over context.slots",
    ),
    (
        "script/prefer-use-template-ref.description",
        "Recommend useTemplateRef over ref for template references (Vue 3.5+)",
    ),
    (
        "script/require-default-prop.description",
        "Require a default value for every optional, non-Boolean prop",
    ),
    (
        "script/require-define-component.description",
        "Require defineComponent() for TypeScript SFC default exports",
    ),
    (
        "script/require-explicit-emits.description",
        "Require emitted events to be declared in defineEmits or the emits option",
    ),
    (
        "script/require-explicit-slots.description",
        "Require slots consumed via useSlots() to be explicitly typed with defineSlots<...>()",
    ),
    (
        "script/require-function-return-type.description",
        "Require return type annotations on functions",
    ),
    (
        "script/require-prop-type-constructor.description",
        "Require prop `type` values to be constructors rather than string literals",
    ),
    (
        "script/require-prop-types.description",
        "Require every prop to declare a type",
    ),
    (
        "script/require-render-return.description",
        "Require the component render function to return a value",
    ),
    (
        "script/require-slots-as-functions.description",
        "Require $slots properties to be called as functions",
    ),
    (
        "script/require-symbol-provide.description",
        "Recommend using Symbol as injection key for provide/inject",
    ),
    (
        "script/require-typed-object-prop.description",
        "Require an explicit type on a prop whose runtime type is `Object` or `Array`",
    ),
    (
        "script/require-typed-ref.description",
        "Require an explicit type argument on a ref() initialized with no value, null, or undefined",
    ),
    (
        "script/require-valid-default-prop.description",
        "Require a prop's default value to be valid for its declared type",
    ),
    (
        "script/return-in-computed-property.description",
        "Require a return value in every computed getter",
    ),
    (
        "script/return-in-emits-validator.description",
        "Require a return value in every Vue emits validator",
    ),
    (
        "script/valid-define-emits.description",
        "Enforce valid defineEmits() usage (no type+runtime args, no local references, single call)",
    ),
    (
        "script/valid-define-options.description",
        "Enforce valid defineOptions() usage (single object arg, no props/emits/expose/slots)",
    ),
    (
        "script/valid-define-props.description",
        "Enforce valid defineProps() usage (single call, not both type and runtime args, no local references)",
    ),
    (
        "script/valid-next-tick.description",
        "Require the result of a nextTick() call to be awaited, chained, or given a callback",
    ),
    (
        "type/no-floating-promises.description",
        "Disallow floating (unhandled) Promises",
    ),
    (
        "type/no-unnecessary-type-parameters.description",
        "Disallow type parameters that are not used more than once.",
    ),
    (
        "type/no-reactivity-loss.description",
        "Disallow plain snapshots of reactive values across assignments and calls",
    ),
    (
        "type/no-unsafe-template-binding.description",
        "Disallow template bindings that resolve to unsafe types",
    ),
    (
        "type/require-typed-emits.description",
        "Require type definition for defineEmits",
    ),
    (
        "type/require-typed-props.description",
        "Require type definition for defineProps",
    ),
];
