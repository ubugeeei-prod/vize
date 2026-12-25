//! Direct lexical calls that initialize top-level setup identifiers.
use crate::Croquis;
use vize_carton::CompactString;
use vize_shared_lib::analysis::{
    Analysis, AnalysisProducer, AnalysisTable, AnalysisView, Demand, ids,
};
use vize_shared_lib::pass::AnalysisId;

/// Authored call syntax; the callee is not an import-resolution or reactivity proof.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct BindingInitializerFact {
    /// The direct identifier written as the call's callee.
    pub callee: CompactString,
    /// The half-open call span, relative to the owning script view.
    pub span: (u32, u32),
}

/// Direct, non-optional identifier calls initializing one setup binding.
pub struct BindingInitializers;
impl Analysis for BindingInitializers {
    const ID: AnalysisId = ids::BINDING_INITIALIZERS;
    const NAME: &'static str = "binding-initializers";
    const STRATUM: u8 = 0;
    const DEPENDS: Demand = Demand::NONE;
    type Key = CompactString;
    type Value = BindingInitializerFact;
}
impl AnalysisProducer<Croquis> for BindingInitializers {
    fn produce(croquis: &Croquis, _: &AnalysisView<'_>) -> AnalysisTable<Self> {
        if croquis.source_program_count != 1 || !croquis.bindings.is_script_setup {
            return AnalysisTable::default();
        }
        croquis
            .binding_initializers
            .as_deref()
            .into_iter()
            .flat_map(|entries| entries.iter())
            .map(|(name, fact)| (name.clone(), fact.clone()))
            .collect()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{
        Drawer,
        facts::{AnalysisConsumer, CroquisFacts},
    };
    struct Reader;
    impl AnalysisConsumer for Reader {
        const NAME: &'static str = "initializer-spec";
        const DEMAND: Demand = Demand::NONE.with(BindingInitializers::ID);
    }
    #[test]
    fn existing_walk_agrees_with_the_independent_declaration_spec_in_both_parser_modes() {
        let source = "// 🦀 Unicode byte offsets\nvar repeated = a(); var repeated = b(); const tab = useQueryRef('tab'); const count = ref(0); const typed = (useTableView<number>()) as unknown; let changed = factory(); changed = null; const alias = tab; const { destructured } = factory(); const member = api.factory(); const optional = factory?.(); function f() { const nested = useQueryRef(); } { const blocked = useTableView(); }";
        let expected = crate::facts::spec::binding_initializers::evaluate(source);
        assert_eq!(expected.len(), 5);
        for builtin in [false, true] {
            let mut drawer =
                Drawer::with_options(crate::DrawerOptions::full()).with_binding_initializers();
            if builtin {
                drawer.draw_script_setup_with_builtin_types(source);
            } else {
                drawer.draw_script_setup(source);
            }
            let croquis = drawer.finish();
            let mut facts = CroquisFacts::new(&croquis);
            let table = facts
                .prepare::<Reader>()
                .get::<BindingInitializers>()
                .unwrap();
            assert_eq!(
                table
                    .iter()
                    .map(|(name, fact)| (name.clone(), fact.clone()))
                    .collect::<Vec<_>>(),
                expected
            );
        }
    }
    #[test]
    fn opt_in_preserves_semantic_snapshots_and_the_ordinary_route_has_no_initializer_rows() {
        let source = "const tab = useQueryRef('tab'); const count = ref(0);";
        let mut ordinary = Drawer::with_options(crate::DrawerOptions::full());
        ordinary.draw_script_setup(source);
        let ordinary = ordinary.finish();
        let mut captured =
            Drawer::with_options(crate::DrawerOptions::full()).with_binding_initializers();
        captured.draw_script_setup(source);
        let captured = captured.finish();
        assert_eq!(ordinary.to_vir(), captured.to_vir());
        assert_eq!(
            serde_json::to_value(ordinary.semantic_snapshot()).unwrap(),
            serde_json::to_value(captured.semantic_snapshot()).unwrap()
        );
        assert_eq!(
            ordinary.get_binding_type("tab"),
            Some(vize_ast::BindingType::SetupMaybeRef)
        );
        assert!(ordinary.binding_initializers.is_none());
        let mut facts = CroquisFacts::new(&ordinary);
        assert!(
            facts
                .prepare::<Reader>()
                .get::<BindingInitializers>()
                .unwrap()
                .is_empty()
        );
    }
    #[test]
    fn caller_owned_programs_honor_the_same_initializer_demand() {
        let source = "const tab = useQueryRef('tab'); const count = ref(0);";
        let allocator = oxc_allocator::Allocator::default();
        let parsed =
            oxc_parser::Parser::new(&allocator, source, oxc_span::SourceType::ts()).parse();
        assert!(parsed.diagnostics.is_empty());
        for demanded in [false, true] {
            let mut drawer = Drawer::with_options(crate::DrawerOptions::full());
            if demanded {
                drawer = drawer.with_binding_initializers();
            }
            drawer.draw_script_setup_program(&parsed.program, source, None);
            let croquis = drawer.finish();
            let mut facts = CroquisFacts::new(&croquis);
            let table = facts
                .prepare::<Reader>()
                .get::<BindingInitializers>()
                .unwrap();
            let actual = table
                .iter()
                .map(|(name, fact)| (name.clone(), fact.clone()))
                .collect::<Vec<_>>();
            assert_eq!(
                actual,
                if demanded {
                    crate::facts::spec::binding_initializers::evaluate(source)
                } else {
                    Vec::new()
                }
            );
        }
    }

    #[test]
    fn errored_parser_results_never_expose_initializer_facts_on_either_admitted_route() {
        let source = "const tab = useQueryRef('tab'); const broken = ;";
        let allocator = oxc_allocator::Allocator::default();
        let parsed =
            oxc_parser::Parser::new(&allocator, source, oxc_span::SourceType::ts()).parse();
        assert!(!parsed.diagnostics.is_empty());
        for caller_parsed in [false, true] {
            let mut drawer =
                Drawer::with_options(crate::DrawerOptions::full()).with_binding_initializers();
            if caller_parsed {
                drawer.draw_script_setup_parsed(source, None, &parsed);
            } else {
                drawer.draw_script_setup(source);
            }
            let croquis = drawer.finish();
            let mut facts = CroquisFacts::new(&croquis);
            assert_eq!(
                facts
                    .prepare::<Reader>()
                    .get::<BindingInitializers>()
                    .unwrap()
                    .iter()
                    .map(|(name, fact)| (name.clone(), fact.clone()))
                    .collect::<Vec<_>>(),
                Vec::new()
            );
        }
    }
}
