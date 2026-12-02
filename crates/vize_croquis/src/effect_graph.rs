//! Compatibility exports for the native L2 reactive dependency graph.
mod builder;

pub use builder::{
    EffectGraphScript, build_effect_graph_from_script, build_effect_graph_from_script_setup,
    build_effect_graph_from_sfc_scripts,
};
pub use vize_l2::analysis::effect_graph::{
    EffectEdge, EffectGraph, EffectGraphSummary, EffectNodeId,
};

#[cfg(feature = "observed-script-effects")]
pub use builder::observed::{ObservedEffectError, ObservedEffectScript, visit_sfc_effect_graph};
