# CSS `v-bind()` arguments in the template scope

The SFC compiler reads every `v-bind()` argument in `<style>` off the
component's render context, so an undeclared name or a missing member is a type
error, as it is in the template. Vize used the arguments only to mark setup
bindings as read, so `v-bind(nopeColor)` and `v-bind('theme.nope')` passed.

`StyleVBind.vue` covers an undeclared name, a missing member, a setup constant,
an object member, a ref read through its unwrapped value, a prop by name and
through `props`, a JavaScript global and a commented-out call. Against vue-tsc
3.3.13 (TypeScript 6.0.3, Vue 3.5.46) on the same file, both diagnostics have
the same code and position. The undeclared-name message names Vize's instance
type, `$CssBindInstance`, where vue-tsc prints the component's
`ComponentPublicInstance`.

`OptionsVBind.vue` is an Options API component, whose arguments stay unchecked.
