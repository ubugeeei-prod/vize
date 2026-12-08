//! Descriptions for the eslint-plugin-vue compatibility rules.

/// `(key, en)`.
pub(crate) static ENTRIES: &[(&str, &str)] = &[
    (
        "vue/enforce-style-attribute.description",
        "Enforce allowed style-block attributes",
    ),
    (
        "vue/next-tick-style.description",
        "Enforce Promise-style nextTick usage",
    ),
    (
        "vue/no-define-model-default.description",
        "Disallow default values in defineModel",
    ),
    (
        "vue/require-macro-variable-name.description",
        "Require conventional macro variable names",
    ),
    (
        "vue/camelcase.description",
        "Require camelCase identifiers in template expressions",
    ),
    (
        "vue/dot-notation.description",
        "Prefer dot notation in template expressions",
    ),
    (
        "vue/eqeqeq.description",
        "Require strict equality in template expressions",
    ),
    (
        "vue/no-console.description",
        "Disallow console access in template expressions",
    ),
    (
        "vue/no-constant-condition.description",
        "Disallow constant conditions in template expressions",
    ),
    (
        "vue/no-empty-pattern.description",
        "Disallow empty destructuring patterns in template expressions",
    ),
    (
        "vue/no-implicit-coercion.description",
        "Disallow implicit coercion in template expressions",
    ),
    (
        "vue/no-irregular-whitespace.description",
        "Disallow irregular whitespace in script blocks and templates",
    ),
    (
        "vue/no-loss-of-precision.description",
        "Disallow numeric literals that lose precision",
    ),
    (
        "vue/no-negated-condition.description",
        "Disallow negated ternary conditions in template expressions",
    ),
    (
        "vue/no-sparse-arrays.description",
        "Disallow sparse arrays in template expressions",
    ),
    (
        "vue/no-useless-concat.description",
        "Disallow useless string concatenation in template expressions",
    ),
    (
        "vue/object-shorthand.description",
        "Require object shorthand in template expressions",
    ),
    (
        "vue/prefer-template.description",
        "Prefer template literals in template expressions",
    ),
    (
        "vue/quote-props.description",
        "Disallow unnecessary quoted object properties in template expressions",
    ),
    (
        "vue/no-literals-in-template.description",
        "Disallow object, array and function literals in v-bind",
    ),
    (
        "vue/no-restricted-v-bind.description",
        "Disallow restricted v-bind arguments",
    ),
    (
        "vue/prefer-v-model.description",
        "Prefer v-model over matching bind and update listeners",
    ),
    (
        "vue/v-if-else-key.description",
        "Require keys on repeated conditional components",
    ),
    (
        "vue/no-content-outside-block.description",
        "Disallow content outside SFC top-level blocks",
    ),
    (
        "vue/no-props-shadow.description",
        "Disallow setup declarations that shadow props",
    ),
    (
        "vue/no-restricted-syntax.description",
        "Disallow configured syntax in the template",
    ),
    (
        "vue/no-shadow-native-events.description",
        "Disallow component events that shadow native events",
    ),
    (
        "vue/sort-keys.description",
        "Require sorted object keys, compatible with component option order",
    ),
    (
        "vue/block-lang.description",
        "Disallow languages other than the configured lang on an SFC block",
    ),
    (
        "vue/require-default-export.description",
        "Require a component's script to be the default export",
    ),
    (
        "vue/require-prop-comment.description",
        "Require a JSDoc comment on each declared prop",
    ),
    (
        "max-lines.description",
        "Enforce a maximum number of lines in a file",
    ),
    (
        "vue/max-lines-per-block.description",
        "Enforce a maximum number of lines in each Vue SFC block",
    ),
    (
        "vue/max-props.description",
        "enforce maximum number of props in Vue component",
    ),
    (
        "vue/max-template-depth.description",
        "enforce maximum depth of template",
    ),
    (
        "vue/no-restricted-block.description",
        "disallow specific block",
    ),
    (
        "vue/no-restricted-call-after-await.description",
        "disallow asynchronously called restricted methods",
    ),
    (
        "vue/no-restricted-class.description",
        "disallow specific classes in Vue components",
    ),
    (
        "vue/no-restricted-component-names.description",
        "disallow specific component names",
    ),
    (
        "vue/no-restricted-component-options.description",
        "disallow specific component option",
    ),
    (
        "vue/no-restricted-custom-event.description",
        "disallow specific custom event",
    ),
    (
        "vue/no-restricted-html-elements.description",
        "disallow specific elements",
    ),
    (
        "vue/no-restricted-props.description",
        "disallow specific props",
    ),
    (
        "vue/no-restricted-static-attribute.description",
        "disallow specific attribute",
    ),
    (
        "vue/no-restricted-v-on.description",
        "disallow specific argument in `v-on`",
    ),
    (
        "vue/no-unsupported-features.description",
        "disallow unsupported Vue.js syntax on the specified version",
    ),
    (
        "vue/prefer-single-event-payload.description",
        "Enforce passing a single argument to custom event emissions",
    ),
];
