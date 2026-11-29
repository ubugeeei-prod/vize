//! Bound only contiguous, generated native-name checks, after actual admission.
use crate::virtual_ts::{TextBuf, VizeMapping};
use vize_carton::append;

const CHUNK: usize = 256;
const THRESHOLD: usize = CHUNK * 2;
const OPEN: &str = "  void (() => {\n";
const CLOSE: &str = "  });\n";

fn may_isolate(root: &vize_relief::RootNode<'_>, summary: &vize_croquis::Croquis) -> bool {
    !root.source.contains("__vize_native_key_")
        && crate::virtual_ts::script_facts::with_bindings(summary, |bindings| {
            bindings.is_script_setup()
                && !bindings
                    .spans()
                    .any(|(name, _)| name == "undefined" || name.starts_with("__vize_native_key_"))
        })
}

#[derive(Default)]
pub(super) struct NameCheckChunks {
    checks: usize,
    enabled: bool,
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
        if self.enabled && self.checks % CHUNK == 0 {
            ts.push_str(OPEN);
        }
    }

    pub(super) fn after_check(
        &mut self,
        ts: &mut TextBuf,
        mappings: &mut [VizeMapping],
        (root, summary): (&vize_relief::RootNode<'_>, &vize_croquis::Croquis),
    ) {
        self.checks += 1;
        if self.checks == CHUNK {
            self.split = ts.len();
            self.split_mapping = mappings.len();
        }
        if self.checks == THRESHOLD && may_isolate(root, summary) {
            // Only this proven prefix is copied, once. Ordinary SFCs keep a
            // single walk and their original bytes without a temporary buffer.
            let prefix = TextBuf::from_text(ts.get(self.start..).expect("owned name prefix"));
            let split = self.split - self.start;
            let first = prefix.get(..split).expect("first owned name chunk");
            let second = prefix.get(split..).expect("second owned name chunk");
            ts.truncate(self.start);
            append!(*ts, "{OPEN}{first}{CLOSE}{OPEN}{second}{CLOSE}");
            for (range, shift) in [
                (self.first_mapping..self.split_mapping, OPEN.len()),
                (
                    self.split_mapping..mappings.len(),
                    OPEN.len() * 2 + CLOSE.len(),
                ),
            ] {
                for mapping in mappings.get_mut(range).expect("owned native key mappings") {
                    mapping.gen_range.start += shift;
                    mapping.gen_range.end += shift;
                }
            }
            self.enabled = true;
            return;
        }
        if self.enabled && self.checks % CHUNK == 0 {
            ts.push_str(CLOSE);
        }
    }

    /// A DOM-property/fragment check is a barrier. Its previous text and
    /// mapping stay outside these packets; later ordinary names start a new run.
    pub(super) fn finish_run(&mut self, ts: &mut TextBuf) {
        if self.enabled && self.checks % CHUNK != 0 {
            ts.push_str(CLOSE);
        }
        *self = Self::default();
    }
}
