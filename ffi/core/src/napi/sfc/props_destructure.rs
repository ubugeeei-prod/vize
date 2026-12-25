use napi::{Result, Status, bindgen_prelude::Either};
use vize_compiler_sfc::PropsDestructure;

pub(super) fn resolve<T: AsRef<str>>(value: Option<&Either<bool, T>>) -> Result<PropsDestructure> {
    match value {
        None | Some(Either::A(true)) => Ok(PropsDestructure::True),
        Some(Either::A(false)) => Ok(PropsDestructure::False),
        Some(Either::B(value)) if value.as_ref() == "error" => Ok(PropsDestructure::Error),
        Some(Either::B(_)) => Err(napi::Error::new(
            Status::InvalidArg,
            "propsDestructure must be true, false, or \"error\"",
        )),
    }
}
