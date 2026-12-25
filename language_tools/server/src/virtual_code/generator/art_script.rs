//! Decomposition of art (`*.art.vue`) `<script setup>` blocks into compiler-macro
//! metadata, shared imports, and variant-local setup bodies.

/// A source-backed slice of an art `<script setup>` block.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ArtScriptChunk {
    /// Absolute byte offset where the chunk starts in the art file.
    pub source_start: usize,
    /// Absolute byte offset where the chunk ends in the art file.
    pub source_end: usize,
    /// Chunk source text.
    pub text: String,
}

/// Script setup decomposition for `.art.vue`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ArtScriptSetupParts {
    /// The inferred component tag from `defineArt(...)`, if present.
    pub component_name: Option<String>,
    /// The component source from `defineArt(...)`, if present.
    pub component_source: Option<String>,
    /// Whether the setup body should be isolated per variant.
    pub isolate: bool,
    /// Imports that are safe to keep at module level for generated variant setup functions.
    pub shared_imports: Vec<ArtScriptChunk>,
    /// Top-level setup code used as variant-local state.
    pub isolated_body: Vec<ArtScriptChunk>,
}

/// Component target declared by art metadata.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ArtTargetComponent {
    /// Template binding name used for the target component.
    pub name: String,
    /// Import source of the target component.
    pub source: String,
}

impl ArtScriptSetupParts {
    /// Concatenate isolated body chunks.
    pub fn isolated_body_text(&self) -> String {
        let mut text = String::new();
        for chunk in &self.isolated_body {
            text.push_str(&chunk.text);
            if !text.ends_with('\n') {
                text.push('\n');
            }
        }
        text
    }
}

/// Split art `<script setup>` into compiler-macro metadata, shared imports, and
/// variant-local setup body.
pub fn analyze_art_script_setup(
    script: &str,
    source_start: usize,
    isolate: bool,
) -> ArtScriptSetupParts {
    let parsed = vize_semantic::script_parser::parse_script_setup(script);
    let define_art = parsed.macros.define_art();
    let component_name = define_art.map(|art| art.component_name.to_string());
    let component_source =
        define_art.and_then(|art| art.component_source.as_ref().map(ToString::to_string));
    let define_art_range = parsed
        .macros
        .define_art_call()
        .map(|call| (call.start as usize, call.end as usize));
    let define_art_meta_range = parsed
        .macros
        .all_calls()
        .iter()
        .find(|call| call.name.as_str() == vize_semantic::macros::DEFINE_ART_META)
        .map(|call| (call.start as usize, call.end as usize));
    let component_binding_range = component_name
        .as_ref()
        .and_then(|name| parsed.binding_spans.get(name.as_str()))
        .map(|(start, end)| (*start as usize, *end as usize));
    let statements = split_top_level_statements(script, source_start);
    let mut shared_imports = Vec::new();
    let mut isolated_body = Vec::new();

    for statement in statements {
        let relative_start = statement.source_start.saturating_sub(source_start);
        let relative_end = statement.source_end.saturating_sub(source_start);
        let trimmed = statement.text.trim();
        if trimmed.is_empty()
            || define_art_range
                .is_some_and(|range| ranges_overlap(range, (relative_start, relative_end)))
            || define_art_meta_range
                .is_some_and(|range| ranges_overlap(range, (relative_start, relative_end)))
        {
            continue;
        }

        if trimmed.starts_with("import ") {
            if isolate
                && component_binding_range.is_some_and(|range| {
                    parsed.import_statements.iter().any(|import| {
                        let import_range = (import.start as usize, import.end as usize);
                        contains_range(import_range, range)
                            && ranges_overlap(import_range, (relative_start, relative_end))
                    })
                })
            {
                continue;
            }
            shared_imports.push(statement);
            continue;
        }

        isolated_body.push(statement);
    }

    ArtScriptSetupParts {
        component_name,
        component_source,
        isolate,
        shared_imports,
        isolated_body,
    }
}

/// Find the component tag inferred from `defineArt(...)`.
pub fn find_define_art_component_name(script: &str) -> Option<String> {
    vize_semantic::script_parser::parse_script_setup(script)
        .macros
        .define_art()
        .map(|art| art.component_name.to_string())
}

/// Find the component target inferred from `defineArt(...)`.
pub fn find_define_art_target_component(script: &str) -> Option<ArtTargetComponent> {
    let parsed = vize_semantic::script_parser::parse_script_setup(script);
    let art = parsed.macros.define_art()?;
    let source = art.component_source.as_ref()?;
    Some(ArtTargetComponent {
        name: art.component_name.to_string(),
        source: source.to_string(),
    })
}

/// Infer the component target from a legacy `<art component="...">` source.
pub fn art_target_component_from_source(source: &str) -> Option<ArtTargetComponent> {
    let name = component_name_from_source(source);
    if source.trim().is_empty() {
        return None;
    }
    Some(ArtTargetComponent {
        name,
        source: source.to_string(),
    })
}

fn component_name_from_source(source: &str) -> String {
    let without_query = source.split(['?', '#']).next().unwrap_or(source);
    let filename = without_query
        .rsplit(['/', '\\'])
        .next()
        .filter(|name| !name.is_empty())
        .unwrap_or("Component");
    let stem = filename
        .rsplit_once('.')
        .map_or(filename, |(name, _extension)| name);

    let mut component_name = String::new();
    for segment in stem.split(|ch: char| !ch.is_ascii_alphanumeric()) {
        if segment.is_empty() {
            continue;
        }

        let mut chars = segment.chars();
        if let Some(first) = chars.next() {
            component_name.push(first.to_ascii_uppercase());
            component_name.extend(chars);
        }
    }

    if component_name.is_empty() {
        "Component".to_string()
    } else {
        component_name
    }
}

fn split_top_level_statements(script: &str, source_start: usize) -> Vec<ArtScriptChunk> {
    let mut statements = Vec::new();
    let mut start = 0usize;
    let mut state = StatementState::default();

    for (idx, ch) in script.char_indices() {
        state.accept(ch, script, idx);
        if state.is_boundary(ch) {
            let end = idx + ch.len_utf8();
            push_statement(&mut statements, script, source_start, start, end);
            start = end;
        }
    }

    push_statement(&mut statements, script, source_start, start, script.len());
    statements
}

fn push_statement(
    statements: &mut Vec<ArtScriptChunk>,
    script: &str,
    source_start: usize,
    start: usize,
    end: usize,
) {
    let Some(text) = script.get(start..end) else {
        return;
    };
    if text.trim().is_empty() {
        return;
    }
    statements.push(ArtScriptChunk {
        source_start: source_start + start,
        source_end: source_start + end,
        text: text.to_string(),
    });
}

#[derive(Default)]
struct StatementState {
    brace_depth: i32,
    bracket_depth: i32,
    paren_depth: i32,
    quote: Option<char>,
}

impl StatementState {
    fn accept(&mut self, ch: char, source: &str, idx: usize) {
        if let Some(quote) = self.quote {
            if ch == quote && !is_escaped(source, idx) {
                self.quote = None;
            }
            return;
        }

        match ch {
            '"' | '\'' | '`' => self.quote = Some(ch),
            '{' => self.brace_depth += 1,
            '}' => self.brace_depth = self.brace_depth.saturating_sub(1),
            '[' => self.bracket_depth += 1,
            ']' => self.bracket_depth = self.bracket_depth.saturating_sub(1),
            '(' => self.paren_depth += 1,
            ')' => self.paren_depth = self.paren_depth.saturating_sub(1),
            _ => {}
        }
    }

    fn is_boundary(&self, ch: char) -> bool {
        self.quote.is_none()
            && self.brace_depth == 0
            && self.bracket_depth == 0
            && self.paren_depth == 0
            && (ch == ';' || ch == '\n')
    }
}

fn ranges_overlap(a: (usize, usize), b: (usize, usize)) -> bool {
    a.0 < b.1 && b.0 < a.1
}

fn contains_range(outer: (usize, usize), inner: (usize, usize)) -> bool {
    outer.0 <= inner.0 && inner.1 <= outer.1
}

fn is_escaped(source: &str, idx: usize) -> bool {
    let mut count = 0usize;
    let mut pos = idx;
    while pos > 0 && source.as_bytes().get(pos - 1) == Some(&b'\\') {
        count += 1;
        pos -= 1;
    }
    count % 2 == 1
}
