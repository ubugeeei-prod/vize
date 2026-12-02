//! Published compatibility entry over native original-script lowering.
use crate::EffectGraph;
use vize_l1::container::vue::ScriptRole;
pub use vize_l1_to_l2::script_effects::{
    ScriptEffectError as ObservedEffectError, ScriptEffectInput as ObservedEffectScript,
};
use vize_l2::query::script::ScriptDeclaration;

pub fn visit_sfc_effect_graph(
    ordinary: Option<&ObservedEffectScript<'_, '_>>,
    setup: Option<&ObservedEffectScript<'_, '_>>,
    visit: impl FnMut(ScriptRole, ScriptDeclaration<'_>),
) -> Result<EffectGraph, ObservedEffectError> {
    vize_l1_to_l2::script_effects::visit_sfc_effect_facts(ordinary, setup, visit)
}
