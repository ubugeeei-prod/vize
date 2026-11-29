//! Patch-flag comment emission (`8 /* PROPS */`, `16 /* FULL_PROPS */`, …).

use crate::targets::dom::artifact::buf::DomLinks;
use vize_l0::{PatchFlags, ToCompactString};

use super::EmitCx;

const PATCH_NAMES: [(i32, &str); 10] = [
    (1, "TEXT"),
    (2, "CLASS"),
    (4, "STYLE"),
    (8, "PROPS"),
    (16, "FULL_PROPS"),
    (32, "NEED_HYDRATION"),
    (PatchFlags::STABLE_FRAGMENT.bits(), "STABLE_FRAGMENT"),
    (512, "NEED_PATCH"),
    (1024, "DYNAMIC_SLOTS"),
    (PatchFlags::DEV_ROOT_FRAGMENT.bits(), "DEV_ROOT_FRAGMENT"),
];

pub(super) fn emit_patch_flag<L: DomLinks>(cx: &mut EmitCx<'_, L>, flag: i32) {
    cx.buf.push(", ");
    cx.buf.push(flag.to_compact_string().as_str());
    cx.buf.push(" /* ");
    let mut first = true;
    for (bit, name) in PATCH_NAMES {
        if flag & bit == 0 {
            continue;
        }
        if !first {
            cx.buf.push(", ");
        }
        first = false;
        cx.buf.push(name);
    }
    if first {
        cx.buf.push("UNKNOWN");
    }
    cx.buf.push(" */");
}
