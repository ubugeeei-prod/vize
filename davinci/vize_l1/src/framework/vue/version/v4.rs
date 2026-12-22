//! Vue 4 template capability table.
//!
//! Vue 4 has no release, so this mode starts with Vue 3's table. Record a
//! released difference here and select this table in `registry::capabilities`,
//! which reads the Vue 3 one while both are equal.

use crate::framework::vue::LegacyDialectCapabilities;

/// Vue 3's syntax until a Vue 4 release defines a difference.
pub const CAPABILITIES: LegacyDialectCapabilities = super::v3::CAPABILITIES;
