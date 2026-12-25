//! P2-11 named / scoped slot witness: `<template #name>` groups,
//! component-root `v-slot` (bare defaults, named keys preserved), dynamic
//! names, simple scoped params, and `createSlots` (`v-if` / `v-for`
//! slot templates), compared **byte-for-byte** including helper usage.

#![expect(
    clippy::disallowed_macros,
    clippy::disallowed_methods,
    reason = "insta and fixtures use format!; fixtures use std strings"
)]

use crate::support;

use vize_compiler_emitter::targets::dom::artifact::emit_dom_source;
use vize_shared_lib::Allocator;

mod battery;
mod patch_sites;
mod unsupported;
