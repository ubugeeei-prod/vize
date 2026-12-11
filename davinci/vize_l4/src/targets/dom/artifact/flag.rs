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

/// The whole `, N /* NAME */` text of a flag with one named bit, which most
/// patch flags are, so it is appended once instead of piece by piece.
fn single_flag_text(flag: i32) -> Option<&'static str> {
    Some(match flag {
        1 => ", 1 /* TEXT */",
        2 => ", 2 /* CLASS */",
        4 => ", 4 /* STYLE */",
        8 => ", 8 /* PROPS */",
        16 => ", 16 /* FULL_PROPS */",
        32 => ", 32 /* NEED_HYDRATION */",
        64 => ", 64 /* STABLE_FRAGMENT */",
        512 => ", 512 /* NEED_PATCH */",
        1024 => ", 1024 /* DYNAMIC_SLOTS */",
        2048 => ", 2048 /* DEV_ROOT_FRAGMENT */",
        _ => return None,
    })
}

pub(super) fn emit_patch_flag<L: DomLinks>(cx: &mut EmitCx<'_, L>, flag: i32) {
    if let Some(text) = single_flag_text(flag) {
        cx.buf.push(text);
        return;
    }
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

#[cfg(test)]
mod tests {
    use super::{PATCH_NAMES, single_flag_text};

    #[test]
    fn single_flag_texts_spell_the_general_comment() {
        for (bit, name) in PATCH_NAMES {
            let expected = vize_l0::cstr!(", {bit} /* {name} */");
            assert_eq!(single_flag_text(bit), Some(expected.as_str()));
        }
        assert_eq!(single_flag_text(3), None);
        assert_eq!(single_flag_text(0), None);
    }
}
