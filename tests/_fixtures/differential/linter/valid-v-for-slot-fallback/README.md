# Slot fallback inside a template loop

A `<slot>` repeated by a parent `<template v-for>` is an outlet, not a component vnode, so `vue/valid-v-for` never asks it for a key. When its fallback content has no key, the defect is reported once, by `vue/require-v-for-key` on the fallback element, as eslint-plugin-vue 10.9.2 does. The last loop keys its fallback and stays clean.
