//! Patch-flag comment emission (`8 /* PROPS */`, `16 /* FULL_PROPS */`, …).

use crate::targets::dom::artifact::buf::DomLinks;
use vize_l0::{PatchFlags, ToCompactString};

use super::EmitCx;

/// Each named bit with the text that opens the comment with it and the text
/// that continues the comment with it, so a name is one append.
const PATCH_NAMES: [(i32, &str, &str); 10] = [
    (1, " /* TEXT", ", TEXT"),
    (2, " /* CLASS", ", CLASS"),
    (4, " /* STYLE", ", STYLE"),
    (8, " /* PROPS", ", PROPS"),
    (16, " /* FULL_PROPS", ", FULL_PROPS"),
    (32, " /* NEED_HYDRATION", ", NEED_HYDRATION"),
    (
        PatchFlags::STABLE_FRAGMENT.bits(),
        " /* STABLE_FRAGMENT",
        ", STABLE_FRAGMENT",
    ),
    (512, " /* NEED_PATCH", ", NEED_PATCH"),
    (1024, " /* DYNAMIC_SLOTS", ", DYNAMIC_SLOTS"),
    (
        PatchFlags::DEV_ROOT_FRAGMENT.bits(),
        " /* DEV_ROOT_FRAGMENT",
        ", DEV_ROOT_FRAGMENT",
    ),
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

/// Hand `, N /* NAMES */` to `push` in as few pieces as the flag allows.
#[inline(always)]
fn write_patch_flag(flag: i32, mut push: impl FnMut(&str)) {
    if let Some(text) = single_flag_text(flag) {
        push(text);
        return;
    }
    push(", ");
    push(flag.to_compact_string().as_str());
    let mut first = true;
    for (bit, opening, continuation) in PATCH_NAMES {
        if flag & bit != 0 {
            push(if first { opening } else { continuation });
            first = false;
        }
    }
    push(if first { " /* UNKNOWN */" } else { " */" });
}

pub(super) fn emit_patch_flag<L: DomLinks>(cx: &mut EmitCx<'_, L>, flag: i32) {
    write_patch_flag(flag, |text| cx.buf.push(text));
}

#[cfg(test)]
mod tests {
    use super::{PATCH_NAMES, write_patch_flag};

    /// The spelling the emitter has always produced, one piece at a time.
    fn reference(flag: i32) -> vize_l0::String {
        let mut out = vize_l0::cstr!(", {flag} /* ");
        let mut first = true;
        for (bit, opening, _) in PATCH_NAMES {
            if flag & bit != 0 {
                if !first {
                    out.push_str(", ");
                }
                first = false;
                out.push_str(opening.trim_start_matches(" /* "));
            }
        }
        if first {
            out.push_str("UNKNOWN");
        }
        out.push_str(" */");
        out
    }

    #[test]
    fn every_flag_keeps_its_spelling() {
        for (_, opening, continuation) in PATCH_NAMES {
            let name = opening.trim_start_matches(" /* ");
            assert_eq!(continuation.trim_start_matches(", "), name);
        }
        for flag in (-2..4096).chain([i32::MAX]) {
            let mut out = vize_l0::String::default();
            write_patch_flag(flag, |text| out.push_str(text));
            assert_eq!(out, reference(flag), "{flag}");
        }
    }
}
