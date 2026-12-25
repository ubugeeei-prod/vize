use super::{
    Property, RuleRun, ScssProgram, ScssRefusal, Variable, VariableUse,
    locals::{LocalPolicy, Mode},
    syntax,
};
use alloc::{collections::BTreeMap, vec::Vec};
use vize_ir_l1::css::{
    StyleNodeKind,
    lang::{OriginalStyleStructure, StyleLanguage},
};
use vize_shared_lib::{Span, String};

struct Selector {
    text: String,
    span: Span,
    group: usize,
}

struct Variables<'a, const LOCAL_VARIABLES: bool>
where
    Mode<LOCAL_VARIABLES>: LocalPolicy<'a>,
{
    visible: BTreeMap<String, usize>,
    rows: Vec<Variable<'a>>,
    uses: Vec<VariableUse>,
    locals: <Mode<LOCAL_VARIABLES> as LocalPolicy<'a>>::State,
}

impl<'a, const LOCAL_VARIABLES: bool> Variables<'a, LOCAL_VARIABLES>
where
    Mode<LOCAL_VARIABLES>: LocalPolicy<'a>,
{
    fn atom(&mut self, word: &'a str, span: Span) -> Result<&'a str, ScssRefusal> {
        if let Some(name) = word
            .strip_prefix('$')
            .filter(|name| syntax::identifier(name))
        {
            let declaration = if LOCAL_VARIABLES {
                <Mode<LOCAL_VARIABLES> as LocalPolicy<'a>>::get(&self.locals, name)
                    .or_else(|| self.visible.get(&syntax::variable_key(name)).copied())
                    .ok_or(ScssRefusal::MissingVariable(span))?
            } else {
                *self
                    .visible
                    .get(&syntax::variable_key(name))
                    .ok_or(ScssRefusal::MissingVariable(span))?
            };
            let variable = self
                .rows
                .get(declaration)
                .ok_or(ScssRefusal::MissingVariable(span))?;
            self.uses.push(VariableUse { span, declaration });
            Ok(variable.value)
        } else if syntax::literal(word) {
            Ok(word)
        } else {
            Err(ScssRefusal::Value(span))
        }
    }

    fn declare(
        &mut self,
        name: &'a str,
        span: Span,
        value: &'a str,
        value_span: Span,
        scope_end: Option<u32>,
    ) -> Result<(), ScssRefusal> {
        let variable = name
            .strip_prefix('$')
            .filter(|name| syntax::identifier(name))
            .ok_or(ScssRefusal::Statement(span))?;
        let value = self.atom(value, value_span)?;
        if LOCAL_VARIABLES && let Some(end) = scope_end {
            <Mode<LOCAL_VARIABLES> as LocalPolicy<'a>>::assign(
                &mut self.locals,
                variable,
                self.rows.len(),
                end,
            );
        } else {
            self.visible
                .insert(syntax::variable_key(variable), self.rows.len());
        }
        self.rows.push(Variable { name, span, value });
        Ok(())
    }

    fn value(
        &mut self,
        text: &'a str,
        span: Span,
        budget: &mut usize,
    ) -> Result<String, ScssRefusal> {
        let mut result = String::default();
        for word in text.split_ascii_whitespace() {
            let start = span.start + (word.as_ptr() as usize - text.as_ptr() as usize) as u32;
            let part = self.atom(word, Span::new(start, start + word.len() as u32))?;
            let space = usize::from(!result.is_empty());
            *budget = budget
                .checked_sub(part.len() + space)
                .ok_or(ScssRefusal::Expansion(span))?;
            if space != 0 {
                result.push(' ');
            }
            result.push_str(part);
        }
        if result.is_empty() {
            Err(ScssRefusal::Value(span))
        } else {
            Ok(result)
        }
    }
}

pub(super) fn program<'a, const LOCAL_VARIABLES: bool>(
    style: OriginalStyleStructure<'_, 'a>,
) -> Result<ScssProgram<'a>, ScssRefusal>
where
    Mode<LOCAL_VARIABLES>: LocalPolicy<'a>,
{
    if style.language() != StyleLanguage::Scss {
        return Err(ScssRefusal::Language);
    }
    let sheet = style.sheet();
    if !sheet.is_balanced() || !sheet.is_terminated() {
        return Err(ScssRefusal::IncompleteStructure);
    }
    if let Some(comment) = sheet.comments().first() {
        return Err(ScssRefusal::Comment(comment.span()));
    }
    let mut variables = Variables::<LOCAL_VARIABLES> {
        visible: BTreeMap::new(),
        rows: Vec::new(),
        uses: Vec::new(),
        locals: <Mode<LOCAL_VARIABLES> as LocalPolicy<'a>>::EMPTY,
    };
    let mut selectors: Vec<Option<Selector>> = Vec::with_capacity(sheet.nodes().len());
    let mut runs: Vec<RuleRun<'a>> = Vec::new();
    let mut previous = None;
    // Bound cumulative selector copies and repeated value expansions before
    // publishing the model. Nested selectors may otherwise grow quadratically.
    let mut budget = sheet.source().len().saturating_mul(32).max(256);
    for (index, node) in sheet.nodes().iter().enumerate() {
        let owner = node.parent();
        let parent = owner
            .and_then(|id| selectors.get(id))
            .and_then(Option::as_ref);
        let span = node.prelude();
        if LOCAL_VARIABLES {
            <Mode<LOCAL_VARIABLES> as LocalPolicy<'a>>::expire(&mut variables.locals, span.start);
        }
        let text = sheet.text(span);
        if node.is_interpolated() {
            return Err(ScssRefusal::Statement(span));
        }
        match sheet.kind(node) {
            StyleNodeKind::Rule if node.block().is_some() => {
                let selector = syntax::selector(text, parent.map(|p| p.text.as_str()))
                    .ok_or(ScssRefusal::Selector(span))?;
                budget = budget
                    .checked_sub(selector.len())
                    .ok_or(ScssRefusal::Expansion(span))?;
                let group = parent.map_or(index, |p| p.group);
                selectors.push(Some(Selector {
                    text: selector,
                    span,
                    group,
                }));
                previous = None;
            }
            StyleNodeKind::Declaration { name, value } if node.block().is_none() => {
                let property = sheet.text(name);
                let raw = sheet.text(value);
                if LOCAL_VARIABLES && property.starts_with('$') {
                    let end = match owner {
                        Some(index) => Some(
                            sheet
                                .nodes()
                                .get(index)
                                .ok_or(ScssRefusal::Statement(name))?
                                .span()
                                .end,
                        ),
                        None => None,
                    };
                    variables.declare(property, name, raw, value, end)?;
                    selectors.push(None);
                    continue;
                }
                if let Some(parent) = parent {
                    if !syntax::identifier(property) {
                        return Err(ScssRefusal::Statement(name));
                    }
                    let resolved = variables.value(raw, value, &mut budget)?;
                    if previous != owner {
                        budget = budget
                            .checked_sub(parent.text.len())
                            .ok_or(ScssRefusal::Expansion(span))?;
                        runs.push(RuleRun {
                            selector: parent.text.clone(),
                            selector_span: parent.span,
                            group: parent.group,
                            declarations: Vec::new(),
                        });
                    }
                    let run = runs.last_mut().ok_or(ScssRefusal::Statement(span))?;
                    run.declarations.push(Property {
                        name: property,
                        value: resolved,
                        name_span: name,
                        value_span: value,
                    });
                    previous = owner;
                } else {
                    variables.declare(property, name, raw, value, None)?;
                }
                selectors.push(None);
            }
            _ => return Err(ScssRefusal::Statement(span)),
        }
    }
    Ok(ScssProgram {
        block: style.block(),
        runs,
        variables: variables.rows,
        uses: variables.uses,
    })
}

// The disabled local policy owns no runtime bytes, initialization call or drop.
// All three original heap-owning fields retain their exact types and footprint.
const _: () = {
    type Disabled = <Mode<false> as LocalPolicy<'static>>::State;
    type Original = (
        BTreeMap<String, usize>,
        Vec<Variable<'static>>,
        Vec<VariableUse>,
    );
    assert!(core::mem::size_of::<Disabled>() == 0);
    assert!(!core::mem::needs_drop::<Disabled>());
    assert!(core::mem::size_of::<Variables<'static, false>>() == core::mem::size_of::<Original>());
    assert!(
        core::mem::align_of::<Variables<'static, false>>() == core::mem::align_of::<Original>()
    );
};
