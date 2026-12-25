use super::{
    CliCheckFailure, CliCheckResult, CorsaError, CorsaResult, Path, TypeCheckResult,
    VirtualProject, partition_virtual_files, profile, run_cli_for_config,
};

pub(in crate::batch::executor) fn check_with_cli(
    corsa_path: &Path,
    project: &VirtualProject,
    checkers: usize,
) -> CorsaResult<TypeCheckResult> {
    check_with_cli_classified(corsa_path, project, checkers).map_err(CliCheckFailure::into_error)
}

pub(in crate::batch::executor) fn check_with_cli_classified(
    corsa_path: &Path,
    project: &VirtualProject,
    checkers: usize,
) -> CliCheckResult {
    let config_path = project.generated_tsconfig_path();
    run_cli_for_config(corsa_path, project, &config_path, checkers, &|_| true)
}

/// Run the project check partitioned across `servers` concurrent Corsa CLI
/// processes. Only an explicit `--servers` asks for this.
///
/// Ambient `.d.ts` files and sources carrying module/global declarations are
/// included in every shard, and each diagnostic is reported by the shard that
/// owns its file. The result can still differ from a single program: a global
/// that a package declares is known only to the shard whose files load that
/// package, so another shard can report a false TS2304.
pub(in crate::batch::executor) fn check_with_cli_sharded(
    corsa_path: &Path,
    project: &VirtualProject,
    servers: usize,
    (checkers, unsharded_checkers): (usize, usize),
) -> CliCheckResult {
    let plan = partition_virtual_files(project, servers);
    if plan.shards.len() <= 1 {
        // An interconnected project collapses into one program; give it the
        // width the shards would have shared.
        return check_with_cli_classified(corsa_path, project, unsharded_checkers);
    }

    let mut config_paths = Vec::with_capacity(plan.shards.len());
    for (index, shard) in plan.shards.iter().enumerate() {
        config_paths.push(profile!(
            "canon.corsa.cli.write_shard_tsconfig",
            project.write_shard_tsconfig(index, shard)
        )?);
    }

    let owners = &plan.owners;
    // Shards already parallelize across processes; each process keeps the
    // deterministic per-program checker count (see `checker_count`).
    let results = profile!("canon.corsa.cli.sharded", {
        std::thread::scope(|scope| {
            let handles: Vec<_> = config_paths
                .iter()
                .enumerate()
                .map(|(index, config_path)| {
                    scope.spawn(move || {
                        // Each shard evaluates the template directives of the
                        // files it owns; the merge keeps only the owner's.
                        let owns = |path: &Path| {
                            !matches!(owners.get(path), Some(owner) if *owner != index)
                        };
                        run_cli_for_config(corsa_path, project, config_path, checkers, &owns)
                    })
                })
                .collect();
            handles
                .into_iter()
                .map(|handle| {
                    handle.join().unwrap_or_else(|_| {
                        Err(CorsaError::CorsaExecution {
                            exit_code: -1,
                            message: "sharded corsa CLI worker panicked".into(),
                        }
                        .into())
                    })
                })
                .collect::<Vec<_>>()
        })
    });

    let mut merged = TypeCheckResult {
        exit_code: 0,
        success: true,
        diagnostics: Vec::new(),
    };
    let mut completion_required = None;
    for (index, result) in results.into_iter().enumerate() {
        let result = match result {
            Ok(result) => result,
            // An earlier shard's normal parser abort must not hide a later
            // shard's runtime degradation or consume its warning instead.
            Err(error @ CliCheckFailure::Runtime(_)) => return Err(error),
            Err(error @ CliCheckFailure::SemanticCompletionRequired(_)) => {
                completion_required.get_or_insert(error);
                continue;
            }
        };
        merged.exit_code = merged.exit_code.max(result.exit_code);
        merged.success = merged.success && result.success;
        merged
            .diagnostics
            .extend(result.diagnostics.into_iter().filter(
            |diagnostic| !matches!(owners.get(&diagnostic.file), Some(owner) if *owner != index),
        ));
    }
    if let Some(error) = completion_required {
        return Err(error);
    }
    Ok(merged)
}
