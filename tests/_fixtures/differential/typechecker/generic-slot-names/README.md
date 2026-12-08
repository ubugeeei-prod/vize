# Unknown slot names on generic components

A `<template #name>` that names a slot the child does not declare is reported,
on by default. A generic child carried its slots only through the resolver its
parent calls with the use-site props, so slot-name navigation found no slots
and accepted every name: `#nope` passed on `GenericBox` while the same slot on
a non-generic component was reported.

`UseGeneric.vue` uses three generic children: `GenericBox` with template-inferred
slots, `GenericList` with `defineSlots`, and `GenericTable`, whose slot names
depend on its type argument (`cell-${keyof T}`). The unknown `#nope` on the
first two is reported at its name. Declared slots, scoped slot payloads and the
type-dependent `#cell-name` stay valid. Against vue-tsc 3.3.13 (TypeScript
6.0.3, Vue 3.5.46) both reports have the same code and position.
