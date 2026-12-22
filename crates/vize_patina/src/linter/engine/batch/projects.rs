use super::{LintResult, Linter, PreparedLint, TypeAwareFailure};
use crate::linter::{corsa_session, corsa_session_pool::CorsaSessionKey, native_type_aware};
use rayon::prelude::*;
use std::path::PathBuf;
use vize_l0::{FxHashMap, ToCompactString, profile};

#[derive(Eq, PartialEq, Hash)]
struct ProjectKey {
    session: CorsaSessionKey,
    runtime: Option<PathBuf>,
}

type Input<'a> = (usize, &'a Linter, PreparedLint);

pub(super) fn finish(inputs: Vec<(&Linter, PreparedLint)>) -> Vec<LintResult> {
    let count = inputs.len();
    let mut groups: FxHashMap<ProjectKey, Vec<Input<'_>>> = FxHashMap::default();
    let mut results = Vec::with_capacity(count);
    for (index, (linter, prepared)) in inputs.into_iter().enumerate() {
        if prepared.virtual_content().is_none() {
            results.push((index, prepared.finish(linter, None)));
            continue;
        }
        match project_key(linter, &prepared.filename) {
            Ok(key) => groups
                .entry(key)
                .or_default()
                .push((index, linter, prepared)),
            Err(failure) => results.push((index, prepared.finish(linter, Some(failure)))),
        }
    }
    // Share the caller's concurrency budget across independent projects.
    let workers = rayon::current_num_threads() / groups.len().max(1);
    let projects: Vec<_> = groups
        .into_values()
        .collect::<Vec<_>>()
        .into_par_iter()
        .map(|inputs| finish_project(inputs, workers))
        .collect();
    results.extend(projects.into_iter().flatten());
    results.sort_unstable_by_key(|(index, _)| *index);
    results.into_iter().map(|(_, result)| result).collect()
}

fn project_key(linter: &Linter, filename: &str) -> Result<ProjectKey, TypeAwareFailure> {
    let mut ownership = linter.type_aware_project_ownership.lock().map_err(|_| {
        TypeAwareFailure::Runtime("Failed to lock type-aware project ownership".to_compact_string())
    })?;
    let tsconfig = corsa_session::effective_tsconfig_for_source(
        filename,
        linter.type_aware_tsconfig.as_deref(),
        &mut ownership,
    );
    Ok(ProjectKey {
        session: CorsaSessionKey {
            project_root: corsa_session::resolve_project_root(filename),
            tsconfig,
        },
        runtime: linter.corsa_path.clone(),
    })
}

fn finish_project(mut inputs: Vec<Input<'_>>, workers: usize) -> Vec<(usize, LintResult)> {
    let Some((_, owner, first)) = inputs.first() else {
        return Vec::new();
    };
    let owner = *owner;
    let filename = first.filename.clone();
    let mut published = false;
    let mut failures = vec![None; inputs.len()];
    let outcome = native_type_aware::with_corsa_session(owner, &filename, |session| {
        let documents: Vec<_> = inputs
            .iter()
            .filter_map(|(_, _, prepared)| {
                prepared
                    .virtual_content()
                    .map(|source| (source, prepared.filename.as_str()))
            })
            .collect();
        profile!(
            "patina.type_aware.project.publish",
            session.open_virtual_projects(&documents)
        )?;
        published = true;
        let evaluate = |(_, linter, prepared): &mut Input<'_>| {
            profile!(
                "patina.type_aware.project.evaluate",
                prepared.evaluate(linter, session)
            )
            .err()
            .map(|error| session.query_error(&error))
        };
        // The session mutex stays held until every reader has finished.
        // Nested Rayon work could steal a task waiting for that same mutex.
        // Use disjoint scoped chunks and keep the caller on the first one.
        let lanes = workers.clamp(1, 8).min(inputs.len().div_ceil(4));
        let size = inputs.len().div_ceil(lanes);
        let run = |chunk: &mut [Input<'_>], errors: &mut [Option<vize_l0::String>]| {
            for (input, error) in chunk.iter_mut().zip(errors) {
                *error = evaluate(input);
            }
        };
        std::thread::scope(|scope| {
            let (first, rest) = inputs.split_at_mut(size);
            let (first_errors, others) = failures.split_at_mut(size);
            for (chunk, errors) in rest.chunks_mut(size).zip(others.chunks_mut(size)) {
                scope.spawn(move || run(chunk, errors));
            }
            run(first, first_errors);
        });
        // Keep independent file queries available, then retire a suspect session.
        failures
            .iter()
            .find_map(Option::as_ref)
            .cloned()
            .map_or(Ok(()), Err)
    });

    inputs
        .into_iter()
        .enumerate()
        .map(|(position, (index, linter, prepared))| {
            let failure = if published {
                failures
                    .get_mut(position)
                    .and_then(Option::take)
                    .map(TypeAwareFailure::Query)
            } else {
                outcome.as_ref().err().map(|failure| match failure {
                    TypeAwareFailure::Runtime(message) => {
                        TypeAwareFailure::Runtime(message.clone())
                    }
                    TypeAwareFailure::Query(message) => TypeAwareFailure::Query(message.clone()),
                    TypeAwareFailure::ProjectConfiguration { message, report } => {
                        TypeAwareFailure::ProjectConfiguration {
                            message: message.clone(),
                            report: *report && position == 0,
                        }
                    }
                })
            };
            (index, prepared.finish(linter, failure))
        })
        .collect()
}
