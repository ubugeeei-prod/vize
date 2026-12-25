//! Reuse primitive strings from the preceding result's dependency list.
//!
//! The result arrays remain distinct and mutable. Their elements are primitive
//! strings, which JavaScript cannot mutate, so equal paths may safely reuse
//! their string handles. Only the preceding list is retained: distinct lists
//! need no hash index or growing lookup. Handles live only for this call on
//! its JavaScript thread; no environment-bound value enters a worker or a
//! process-wide cache.
//!
//! A host that only reads the lists may ask for shared arrays instead
//! (`shareDependencyArrays`): a result whose list equals the preceding one's
//! then gets that same array, frozen, and no element is set again.

use napi::{
    Env, JsString, Property,
    bindgen_prelude::{Array, Error, JsObjectValue, Object, Result, Status, ToNapiValue},
};

use super::batch_targets::BatchCompileTargetsResultNapi;
use super::types::{BatchCompileOptionsNapi, BatchCompileResultWithFilesNapi, BatchFileResultNapi};

mod shared_products;

/// Whether the call asked for one frozen array per run of equal lists.
pub(super) fn shares_dependency_arrays(options: Option<&BatchCompileOptionsNapi>) -> bool {
    options
        .and_then(|options| options.share_dependency_arrays)
        .unwrap_or(false)
}

pub(super) fn with_shared_results<'env>(
    env: &'env Env,
    packet: super::batch_products::SharedBatch,
    share: bool,
) -> Result<Object<'env>> {
    shared_products::with_results(env, packet, share)
}

pub(super) fn with_shared_targets<'env>(
    env: &'env Env,
    packet: super::batch_target_products::SharedTargetsBatch,
    share: bool,
) -> Result<Object<'env>> {
    shared_products::for_targets(env, packet, share)
}

/// The array the preceding result got, for the next result with the same list.
#[derive(Clone, Copy)]
struct LastArray<'env> {
    array: Array<'env>,
    frozen: bool,
}

impl<'env> LastArray<'env> {
    fn new(array: Array<'env>) -> Self {
        Self {
            array,
            frozen: false,
        }
    }

    /// The same array again, frozen before it is handed out a second time:
    /// a host that wrote into one result's list would change the others'.
    fn shared(&mut self) -> Result<Array<'env>> {
        if !self.frozen {
            self.array.freeze()?;
            self.frozen = true;
        }
        Ok(self.array)
    }
}

fn required<T>(value: Option<T>, message: &'static str) -> Result<T> {
    value.ok_or_else(|| Error::new(Status::GenericFailure, message))
}

/// Keep the derive-generated field conversion for every non-dependency field.
/// The temporary holder is not returned; it only invokes that conversion through
/// napi's safe object API, without calling `ToNapiValue` through a raw handle.
fn object<'env, T: ToNapiValue>(env: &'env Env, packet: T) -> Result<Object<'env>> {
    let mut holder = Object::new(env)?;
    let property = Property::new()
        .with_utf8_name("packet")?
        .with_napi_value(env, packet)?;
    holder.define_properties(&[property])?;
    required(holder.get("packet")?, "compiled batch packet is missing")
}

/// Reuse one private holder while converting complete rows in input order.
/// Its own writable data property keeps inherited `packet` setters unobserved.
struct RowConversion<'env> {
    holder: Object<'env>,
}

impl<'env> RowConversion<'env> {
    fn new(env: &'env Env) -> Result<Self> {
        let mut holder = Object::new(env)?;
        holder.define_properties(&[Property::new()
            .with_utf8_name("packet")?
            .with_napi_value(env, ())?])?;
        Ok(Self { holder })
    }

    fn object<T: ToNapiValue>(&mut self, packet: T) -> Result<Object<'env>> {
        self.holder.set_c_named_property(c"packet", packet)?;
        self.holder.get_c_named_property(c"packet")
    }
}

fn field<T: ToNapiValue>(env: &Env, name: &str, value: T) -> Result<Property> {
    Property::new()
        .with_utf8_name(name)?
        .with_napi_value(env, value)
}

fn fields<'env>(env: &'env Env, values: &[Property]) -> Result<Object<'env>> {
    let mut object = Object::new(env)?;
    // These required fields use the same own data-property attributes as derive.
    object.define_properties(values)?;
    Ok(object)
}

struct DependencyStrings<'env> {
    env: &'env Env,
    share: bool,
    previous: Option<(Vec<String>, Vec<JsString<'env>>, LastArray<'env>)>,
}

impl<'env> DependencyStrings<'env> {
    fn new(env: &'env Env, share: bool) -> Self {
        Self {
            env,
            share,
            previous: None,
        }
    }

    fn array(&mut self, paths: Vec<String>) -> Result<Array<'env>> {
        let length = u32::try_from(paths.len())
            .map_err(|_| Error::new(Status::InvalidArg, "too many dependency paths"))?;
        let env = self.env;
        if self.share
            && let Some((previous, _, last)) = &mut self.previous
            && previous == &paths
        {
            return last.shared();
        }
        let mut array = env.create_array(length)?;
        if let Some((previous, values, _)) = &self.previous
            && previous == &paths
        {
            for (index, value) in values.iter().enumerate() {
                array.set(index as u32, value)?;
            }
            return Ok(array);
        }
        // Dependency names are normally sorted. Merge against the preceding
        // list to reuse a shared barrel even when a component's config probes
        // differ. An unsorted list can miss reuse, but an exact equality is
        // always required before a handle is reused, so order and duplicates
        // remain unchanged for those lists too.
        let previous = self.previous.take();
        let mut cursor = 0;
        let mut values = Vec::with_capacity(paths.len());
        for (index, path) in paths.iter().enumerate() {
            let reused = previous.as_ref().and_then(|(previous, values, _)| {
                while previous.get(cursor).is_some_and(|old| old < path) {
                    cursor += 1;
                }
                if previous.get(cursor) == Some(path) {
                    values.get(cursor).copied()
                } else {
                    None
                }
            });
            let value = match reused {
                Some(value) => value,
                None => env.create_string(path)?,
            };
            array.set(index as u32, &value)?;
            values.push(value);
        }
        self.previous = Some((paths, values, LastArray::new(array)));
        Ok(array)
    }

    fn rows(
        &mut self,
        conversion: &mut RowConversion<'env>,
        rows: Vec<BatchFileResultNapi>,
    ) -> Result<Array<'env>> {
        let length = u32::try_from(rows.len())
            .map_err(|_| Error::new(Status::InvalidArg, "too many compiled batch rows"))?;
        let mut array = self.env.create_array(length)?;
        for (index, mut row) in rows.into_iter().enumerate() {
            let paths = row.dependencies.take();
            let mut row = conversion.object(row)?;
            if let Some(paths) = paths {
                // This is the last optional field of BatchFileResultNapi.
                // Restore it before the row's array insertion or the next row:
                // all three steps can invoke inherited JavaScript setters.
                row.set_c_named_property(c"dependencies", self.array(paths)?)?;
            }
            array.set(index as u32, row)?;
        }
        Ok(array)
    }

    fn packet(
        &mut self,
        conversion: &mut RowConversion<'env>,
        packet: BatchCompileResultWithFilesNapi,
    ) -> Result<Object<'env>> {
        let BatchCompileResultWithFilesNapi {
            results,
            success_count,
            failed_count,
            time_ms,
        } = packet;
        let results = self.rows(conversion, results)?;
        fields(
            self.env,
            &[
                field(self.env, "results", results)?,
                field(self.env, "successCount", success_count)?,
                field(self.env, "failedCount", failed_count)?,
                field(self.env, "timeMs", time_ms)?,
            ],
        )
    }
}

pub(super) fn with_results<'env>(
    env: &'env Env,
    packet: BatchCompileResultWithFilesNapi,
    share: bool,
) -> Result<Object<'env>> {
    if packet.results.iter().all(|row| row.dependencies.is_none()) {
        return object(env, packet);
    }
    DependencyStrings::new(env, share).packet(&mut RowConversion::new(env)?, packet)
}

pub(super) fn for_targets<'env>(
    env: &'env Env,
    packet: BatchCompileTargetsResultNapi,
    share: bool,
) -> Result<Object<'env>> {
    if packet
        .targets
        .iter()
        .flat_map(|target| &target.results)
        .all(|row| row.dependencies.is_none())
    {
        return object(env, packet);
    }
    let BatchCompileTargetsResultNapi {
        targets,
        dependencies_shared,
        time_ms,
    } = packet;
    let length = u32::try_from(targets.len())
        .map_err(|_| Error::new(Status::InvalidArg, "too many compiled batch targets"))?;
    let mut array = env.create_array(length)?;
    let mut conversion = RowConversion::new(env)?;
    let mut strings = DependencyStrings::new(env, share);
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
