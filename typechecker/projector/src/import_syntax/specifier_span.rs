use vize_carton::String;

#[derive(Debug, PartialEq, Eq)]
pub struct ModuleSpecifierSpan {
    start: u32,
    end: u32,
    mode: crate::PackageResolutionMode,
    /// The parser-decoded spelling only when it differs from authored bytes.
    /// Common literals stay span-only and retain no duplicate path string.
    decoded: Option<String>,
}

impl ModuleSpecifierSpan {
    pub fn new(
        source: &str,
        start: u32,
        end: u32,
        decoded: String,
        mode: crate::PackageResolutionMode,
    ) -> Self {
        let authored = source.get(start as usize..end as usize);
        let decoded = (authored != Some(decoded.as_str())).then_some(decoded);
        Self {
            start,
            end,
            mode,
            decoded,
        }
    }

    pub fn specifier<'a>(&'a self, source: &'a str) -> Option<&'a str> {
        self.decoded
            .as_deref()
            .or_else(|| source.get(self.start as usize..self.end as usize))
    }

    pub fn mode(&self) -> crate::PackageResolutionMode {
        self.mode
    }
}

pub type ModuleSpecifierSpans = Vec<ModuleSpecifierSpan>;
