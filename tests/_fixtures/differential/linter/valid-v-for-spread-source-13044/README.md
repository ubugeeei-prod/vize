# Nested loop source with a spread call argument

`vue/valid-v-for` skips the iteration-key check for a nested loop whose source reads the parent `<template v-for>` alias. The template identifier walk now reads the operand of a spread call argument instead of refusing it, so `pick(...row.cells)` is a read of `row` and `pick(...columns)` is not.
