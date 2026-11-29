//! Bound only contiguous, generated native-name checks, after actual admission.
use crate::virtual_ts::{TextBuf, VizeMapping};
use vize_carton::append;
use vize_croquis::script_parser::ScriptParses;

const CHUNK: usize = 256;
const THRESHOLD: usize = CHUNK * 2;
const OPEN: &str = "  void (() => {\n";
const CLOSE: &str = "  });\n";

pub(super) fn may_isolate(
    root: &vize_relief::RootNode<'_>,
    summary: &vize_croquis::Croquis,
    script: Option<&str>,
    parses: Option<&ScriptParses<'_>>,
) -> bool {
    let private = |name: &str| name == "undefined" || name.starts_with("__vize_native_key_");
    if root.source.contains("__vize_native_key_")
        || root.source.contains('\\')
        || root.source.contains('&')
        || !crate::virtual_ts::script_facts::with_bindings(summary, |bindings| {
            bindings.is_script_setup() && !bindings.spans().any(|(name, _)| private(name))
        })
    {
        return false;
    }
    let Some(reads) = &summary.template_expression_reads else {
        return false;
    };
    if reads.values().flatten().any(|name| private(name)) {
        return false;
    }
    let Some(script) = script else {
        return false;
    };
    let Some(names) = super::super::globals::script_top_level_binding_names(parses, script) else {
        return false;
    };
    !names.iter().any(|name| private(name))
}

#[derive(Default)]
pub(super) struct NameCheckChunks {
    checks: usize,
    enabled: bool,
    eligibility: Option<bool>,
    start: usize,
    split: usize,
    first_mapping: usize,
    split_mapping: usize,
}

impl NameCheckChunks {
    pub(super) fn before_check(&mut self, ts: &mut TextBuf, mappings: usize) {
        if self.checks == 0 {
            self.start = ts.len();
            self.first_mapping = mappings;
        }
        if self.enabled && self.checks.is_multiple_of(CHUNK) {
            ts.push_str(OPEN);
        }
    }

    pub(super) fn after_check(
        &mut self,
        ts: &mut TextBuf,
        mappings: &mut [VizeMapping],
        (root, summary, script, parses): (
            &vize_relief::RootNode<'_>,
            &vize_croquis::Croquis,
            Option<&str>,
            Option<&ScriptParses<'_>>,
        ),
    ) {
        self.checks += 1;
        if self.checks == CHUNK {
            self.split = ts.len();
            self.split_mapping = mappings.len();
        }
        if self.checks == THRESHOLD
            && *self
                .eligibility
                .get_or_insert_with(|| may_isolate(root, summary, script, parses))
        {
            // Only this proven prefix is copied, once. Ordinary SFCs keep a
            // single walk and their original bytes without a temporary buffer.
            let Some(source) = ts.get(self.start..) else {
                return;
            };
            let prefix = TextBuf::from_text(source);
            let Some(split) = self.split.checked_sub(self.start) else {
                return;
            };
            let Some((first, second)) = prefix.split_at_checked(split) else {
                return;
            };
            let Some(owned) = mappings.get_mut(self.first_mapping..) else {
                return;
            };
            let Some(split_mapping) = self.split_mapping.checked_sub(self.first_mapping) else {
                return;
            };
            if owned.len() != THRESHOLD || split_mapping != CHUNK {
                return;
            }
            let Some((first_maps, second_maps)) = owned.split_at_mut_checked(split_mapping) else {
                return;
            };
            if !first_maps.iter().all(|mapping| {
                mapping.gen_range.start >= self.start
                    && mapping.gen_range.start <= mapping.gen_range.end
                    && mapping.gen_range.end <= self.split
                    && mapping.sub_spans.is_empty()
            }) || !second_maps.iter().all(|mapping| {
                mapping.gen_range.start >= self.split
                    && mapping.gen_range.start <= mapping.gen_range.end
                    && mapping.gen_range.end <= ts.len()
                    && mapping.sub_spans.is_empty()
            }) {
                return;
            }
            ts.truncate(self.start);
            append!(*ts, "{OPEN}{first}{CLOSE}{OPEN}{second}{CLOSE}");
            for (rows, shift) in [
                (first_maps, OPEN.len()),
                (second_maps, OPEN.len() * 2 + CLOSE.len()),
            ] {
                for mapping in rows {
                    mapping.gen_range.start += shift;
                    mapping.gen_range.end += shift;
                }
            }
            self.enabled = true;
            return;
        }
        if self.enabled && self.checks.is_multiple_of(CHUNK) {
            ts.push_str(CLOSE);
        }
    }

    /// A DOM-property/fragment check is a barrier. Its previous text and
    /// mapping stay outside these packets; later ordinary names start a new run.
    pub(super) fn finish_run(&mut self, ts: &mut TextBuf) {
        if self.enabled && !self.checks.is_multiple_of(CHUNK) {
            ts.push_str(CLOSE);
        }
        *self = Self {
            eligibility: self.eligibility,
            ..Self::default()
        };
    }
}
