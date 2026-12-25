//! Convert rows in derive order while keeping shared paths as Rust products.

use napi::{
    Env, JsString,
    bindgen_prelude::{Array, Error, JsObjectValue, Object, Result, Status},
};
use vize_compiler_sfc::SharedDependencyPaths;

use super::{LastArray, RowConversion, field, fields};
use crate::dependency_paths::Paths;
use crate::napi::sfc::batch_products::{SharedBatch, SharedRow};

struct Strings<'env> {
    env: &'env Env,
    share: bool,
    previous: Option<(Paths, Vec<JsString<'env>>, LastArray<'env>)>,
}

impl<'env> Strings<'env> {
    fn array(
        &mut self,
        paths: SharedDependencyPaths,
        regular: Option<Vec<String>>,
    ) -> Result<Array<'env>> {
        let paths = Paths::new(
            paths,
            regular,
            self.previous.as_ref().map(|(paths, _, _)| paths),
        );
        if self.share
            && let Some((previous, _, last)) = &mut self.previous
            && paths.same_names(previous)
        {
            return last.shared();
        }
        if let Some((previous, values, _)) = &self.previous
            && paths.same_names(previous)
        {
            let mut array = self.env.create_array(length(values.len())?)?;
            for (index, value) in values.iter().enumerate() {
                array.set(index as u32, value)?;
            }
            return Ok(array);
        }
        let mut array = self.env.create_array(length(paths.iter().count())?)?;
        let previous = self.previous.take();
        let mut old = previous
            .as_ref()
            .map(|(paths, _, _)| paths.iter().enumerate().peekable());
        let mut values = Vec::with_capacity(array.len() as usize);
        for (index, path) in paths.iter().enumerate() {
            let reused = old.as_mut().and_then(|old| {
                while old.peek().is_some_and(|(_, name)| *name < path) {
                    old.next();
                }
                let (index, name) = old.peek()?;
                (*name == path)
                    .then(|| previous.as_ref()?.1.get(*index).copied())
                    .flatten()
            });
            let value = match reused {
                Some(value) => value,
                None => self.env.create_string(path)?,
            };
            array.set(index as u32, &value)?;
            values.push(value);
        }
        self.previous = Some((paths, values, LastArray::new(array)));
        Ok(array)
    }

    fn packet(
        &mut self,
        conversion: &mut RowConversion<'env>,
        packet: SharedBatch,
    ) -> Result<Object<'env>> {
        let SharedBatch {
            results,
            success_count,
            failed_count,
            time_ms,
        } = packet;
        let mut array = self.env.create_array(length(results.len())?)?;
        for (index, SharedRow { mut row, paths }) in results.into_iter().enumerate() {
            let regular = row.dependencies.take();
            let mut row = conversion.object(row)?;
            if paths.is_some() || regular.is_some() {
                // The original final optional field precedes row insertion.
                let paths = paths.map_or_else(SharedDependencyPaths::default, |paths| *paths);
                row.set_c_named_property(c"dependencies", self.array(paths, regular)?)?;
            }
            array.set(index as u32, row)?;
        }
        fields(
            self.env,
            &[
                field(self.env, "results", array)?,
                field(self.env, "successCount", success_count)?,
                field(self.env, "failedCount", failed_count)?,
                field(self.env, "timeMs", time_ms)?,
            ],
        )
    }
}

fn length(length: usize) -> Result<u32> {
    u32::try_from(length)
        .map_err(|_| Error::new(Status::InvalidArg, "too many dependency paths or rows"))
}

pub(super) fn with_results<'env>(
    env: &'env Env,
    packet: SharedBatch,
    share: bool,
) -> Result<Object<'env>> {
    if packet.results.iter().all(|row| row.paths.is_none()) {
        return super::with_results(
            env,
            super::BatchCompileResultWithFilesNapi {
                results: packet.results.into_iter().map(|row| row.row).collect(),
                success_count: packet.success_count,
                failed_count: packet.failed_count,
                time_ms: packet.time_ms,
            },
            share,
        );
    }
    Strings {
        env,
        share,
        previous: None,
    }
    .packet(&mut RowConversion::new(env)?, packet)
}

/// Preserve target-field and callback order while transferring shared names.
pub(super) fn for_targets<'env>(
    env: &'env Env,
    packet: super::super::batch_target_products::SharedTargetsBatch,
    share: bool,
) -> Result<Object<'env>> {
    let super::super::batch_target_products::SharedTargetsBatch {
        targets,
        dependencies_shared,
        time_ms,
    } = packet;
    if targets
        .iter()
        .flat_map(|target| &target.results)
        .all(|row| row.paths.is_none())
    {
        return super::for_targets(
            env,
            super::BatchCompileTargetsResultNapi {
                targets: targets
                    .into_iter()
                    .map(|target| super::BatchCompileResultWithFilesNapi {
                        results: target.results.into_iter().map(|row| row.row).collect(),
                        success_count: target.success_count,
                        failed_count: target.failed_count,
                        time_ms: target.time_ms,
                    })
                    .collect(),
                dependencies_shared,
                time_ms,
            },
            share,
        );
    }
    let mut array = env.create_array(length(targets.len())?)?;
    let mut conversion = RowConversion::new(env)?;
    let mut strings = Strings {
        env,
        share,
        previous: None,
    };
    for (index, target) in targets.into_iter().enumerate() {
        let target = strings.packet(&mut conversion, target)?;
        array.set(index as u32, target)?;
    }
    fields(
        env,
        &[
            field(env, "targets", array)?,
            field(env, "dependenciesShared", dependencies_shared)?,
            field(env, "timeMs", time_ms)?,
        ],
    )
}
