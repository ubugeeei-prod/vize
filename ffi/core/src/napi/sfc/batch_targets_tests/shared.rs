//! Native target products must preserve the public owned Rust reference.

use super::super::batch_products::SharedProducts;
use super::super::batch_targets::compile_sfc_batch_for_target_products;
use super::super::{BatchCompileTargetNapi, BatchCompileTargetsResultNapi};
use super::{Build, assert_same, inputs, options};
use crate::dependency_paths::Paths;

pub(super) fn assert_shared_products(
    files: &[(String, String)],
    build: Build,
    order: Vec<BatchCompileTargetNapi>,
    owned: &BatchCompileTargetsResultNapi,
) {
    let shared = vize_compiler_sfc::with_batch_dependency_names(files.len(), |names| {
        compile_sfc_batch_for_target_products(
            inputs(files),
            Some(options(build, None)),
            order,
            SharedProducts(names),
        )
    })
    .expect("shared target products");
    assert_eq!(shared.dependencies_shared, owned.dependencies_shared);
    assert_eq!(shared.targets.len(), owned.targets.len());
    for (index, (shared, owned)) in shared.targets.into_iter().zip(&owned.targets).enumerate() {
        let results = shared
            .results
            .into_iter()
            .map(|mut result| {
                if result.paths.is_some() || result.row.dependencies.is_some() {
                    let paths = Paths::new(
                        result.paths.map_or_else(Default::default, |paths| *paths),
                        result.row.dependencies.take(),
                        None,
                    );
                    result.row.dependencies = Some(paths.iter().map(str::to_owned).collect());
                }
                result.row
            })
            .collect();
        let actual = super::super::BatchCompileResultWithFilesNapi {
            results,
            success_count: shared.success_count,
            failed_count: shared.failed_count,
            time_ms: shared.time_ms,
        };
        assert_same(build, index, &actual, owned);
    }
}

#[test]
fn shared_names_preserve_single_and_three_target_dependency_placement() {
    let project = tempfile::tempdir().expect("temporary project");
    let files = super::typed_project(project.path());
    let build = super::BUILDS[1];
    let target = |ssr, inline_template| BatchCompileTargetNapi {
        ssr: Some(ssr),
        vapor: Some(false),
        inline_template: Some(inline_template),
    };
    for order in [
        vec![target(false, true)],
        vec![
            target(false, true),
            target(true, false),
            target(false, false),
        ],
        vec![
            target(true, false),
            target(false, false),
            target(false, true),
        ],
    ] {
        super::assert_order_compiles_apart(&files, build, order);
    }
    super::assert_order_compiles_apart(&[], build, vec![target(false, true), target(true, false)]);
}
