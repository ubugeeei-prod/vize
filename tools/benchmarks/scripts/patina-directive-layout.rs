#[cfg(test)]
mod directive_layout_probe {
    use super::*;

    #[test]
    fn record_default_plans() {
        let registry = crate::RuleRegistry::default();
        for jsx in [false, true] {
            let selected = registry
                .rules()
                .iter()
                .enumerate()
                .filter(|(_, rule)| !jsx || !rule.jsx_needs_lowering())
                .filter_map(|(rank, rule)| {
                    rule.as_markup_rule()
                        .map(|rule| RankedMarkupRule::new(rank, rule))
                });
            let hint = selected.size_hint();
            let rules: Vec<_> = selected.collect();
            let batch = MarkupRules::new(&rules);
            let buffer = |len, capacity, spilled| {
                serde_json::json!({
                    "len": len, "capacity": capacity, "spilled": spilled,
                })
            };
            println!(
                "PLAN {}",
                serde_json::json!({
                    "jsx": jsx,
                    "selected": rules.len(),
                    "collectSizeHint": [Some(hint.0), hint.1],
                    "markupRulesBytes": core::mem::size_of::<MarkupRules<'_>>(),
                    "rankedRuleBytes": core::mem::size_of::<RankedMarkupRule<'_>>(),
                    "markupElementBytes": core::mem::size_of::<MarkupElement<'_>>(),
                    "directives": buffer(batch.directives.len(), batch.directives.capacity(), batch.directives.spilled()),
                    "directiveNames": batch.directives.iter().map(|entry| entry.name()).collect::<Vec<_>>(),
                    "elementsAndBindings": buffer(batch.elements_and_bindings.len(), batch.elements_and_bindings.capacity(), batch.elements_and_bindings.spilled()),
                    "attributesAndLists": buffer(batch.attributes_and_lists.len(), batch.attributes_and_lists.capacity(), batch.attributes_and_lists.spilled()),
                    "textAndExits": buffer(batch.text_and_exits.len(), batch.text_and_exits.capacity(), batch.text_and_exits.spilled()),
                    "interpolations": buffer(batch.interpolations.len(), batch.interpolations.capacity(), batch.interpolations.spilled()),
                    "conditionals": buffer(batch.conditionals.len(), batch.conditionals.capacity(), batch.conditionals.spilled()),
                })
            );
        }
    }
}
