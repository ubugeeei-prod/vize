//! Rebind prepared constraints without reparsing or expanding dependency trees.

use super::GenericParameters;
use vize_carton::String;

impl GenericParameters {
    /// Bind each referenced parameter to its admissible alias in a local
    /// inference scope. Keeping the authored constraint inside that scope
    /// preserves conditional distribution and nested shadowing. Back edges
    /// remain conservative without recursive expansion or another parse.
    pub(crate) fn constraint_types<'a>(
        &'a self,
        unconstrained: &'a str,
        aliases: &'a [String],
    ) -> impl Iterator<Item = String> + 'a {
        let recursive = recursive_edges(self);
        self.parameters
            .iter()
            .enumerate()
            .map(move |(index, parameter)| {
                let Some(range) = &parameter.constraint else {
                    return String::from(unconstrained);
                };
                let skipped = recursive
                    .get(index)
                    .map_or(&[][..], |edges| edges.as_slice());
                let mut dependencies = Vec::new();
                let mut authored = String::default();
                let mut cursor = range.start;
                for (reference, target) in &parameter.constraint_references {
                    if skipped.binary_search(target).is_ok() {
                        authored
                            .push_str(self.raw.get(cursor..reference.start).unwrap_or_default());
                        authored.push_str(unconstrained);
                        cursor = reference.end;
                    } else {
                        dependencies.push(*target);
                    }
                }
                authored.push_str(self.raw.get(cursor..range.end).unwrap_or_default());
                dependencies.sort_unstable();
                dependencies.dedup();
                let mut bound = String::default();
                for &target in &dependencies {
                    let Some(parameter) = self.parameters.get(target) else {
                        return String::from(unconstrained);
                    };
                    let alias = aliases
                        .get(target)
                        .map_or(unconstrained, |alias| alias.as_str());
                    bound.push_str(alias);
                    bound.push_str(" extends infer ");
                    bound.push_str(&parameter.name);
                    bound.push_str(" extends ");
                    bound.push_str(alias);
                    bound.push_str(" ? (");
                }
                bound.push_str(&authored);
                for _ in dependencies {
                    bound.push_str(") : never");
                }
                bound
            })
    }
}

/// Break dependency back edges once, retaining all acyclic references. An
/// iterative walk keeps recursive authored constraints off the Rust stack.
fn recursive_edges(plan: &GenericParameters) -> Vec<Vec<usize>> {
    if plan
        .parameters
        .iter()
        .all(|parameter| parameter.constraint_references.is_empty())
    {
        return Vec::new();
    }
    let mut states = vec![0u8; plan.parameters.len()];
    let mut recursive = vec![Vec::new(); plan.parameters.len()];
    let mut stack = Vec::new();
    for root in 0..plan.parameters.len() {
        let Some(state) = states.get_mut(root) else {
            continue;
        };
        if *state != 0 {
            continue;
        }
        *state = 1;
        stack.push((root, 0));
        while let Some((index, cursor)) = stack.last_mut() {
            let index = *index;
            let reference = plan
                .parameters
                .get(index)
                .and_then(|parameter| parameter.constraint_references.get(*cursor));
            let Some((_, target)) = reference else {
                if let Some(state) = states.get_mut(index) {
                    *state = 2;
                }
                stack.pop();
                continue;
            };
            *cursor += 1;
            let Some(state) = states.get_mut(*target) else {
                continue;
            };
            if *state == 0 {
                *state = 1;
                stack.push((*target, 0));
            } else if *state == 1
                && let Some(edges) = recursive.get_mut(index)
            {
                edges.push(*target);
            }
        }
    }
    for edges in &mut recursive {
        edges.sort_unstable();
        edges.dedup();
    }
    recursive
}
