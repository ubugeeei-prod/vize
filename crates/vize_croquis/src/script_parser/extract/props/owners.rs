//! Index final runtime prop writers only when null inference needs them.
use super::super::super::super::ScriptParseResult;
use oxc_ast::ast::{Expression, ObjectExpression, ObjectPropertyKind};
use vize_carton::{CompactString, FxHashMap};

// Only the final writer can prove a null constructor. A dynamic key or
// opaque spread can replace any earlier key, but not a later declaration.
#[derive(Default)]
pub(super) struct RuntimePropWrites {
    // Outer property index and offset within a recorded spread.
    last: FxHashMap<CompactString, (usize, usize)>,
    last_unknown: usize,
}

impl RuntimePropWrites {
    pub(super) fn collect(result: &ScriptParseResult, object: &ObjectExpression<'_>) -> Self {
        let mut writers = Self::default();
        for (index, property) in object.properties.iter().enumerate() {
            writers.record(result, property, index);
        }
        writers
    }

    pub(super) fn is_final(&self, name: &str, index: usize, offset: usize) -> bool {
        index >= self.last_unknown && self.last.get(name) == Some(&(index, offset))
    }

    fn record(&mut self, result: &ScriptParseResult, prop: &ObjectPropertyKind<'_>, index: usize) {
        match prop {
            ObjectPropertyKind::ObjectProperty(p) => {
                if let Some(name) = super::runtime_object_property_name(&p.key) {
                    self.last.insert(CompactString::new(name), (index, 0));
                } else {
                    self.last_unknown = index;
                }
            }
            ObjectPropertyKind::SpreadProperty(spread) => {
                match spread.argument.get_inner_expression() {
                    Expression::ObjectExpression(obj) => {
                        for nested in &obj.properties {
                            self.record(result, nested, index);
                        }
                    }
                    Expression::Identifier(id) => {
                        let Some(literal) = result.runtime_object_literals.get(id.name.as_str())
                        else {
                            self.last_unknown = index;
                            return;
                        };
                        if literal.last_unknown_writer.is_some() {
                            self.last_unknown = index;
                        }
                        for (offset, prop) in literal.props.iter().enumerate() {
                            self.last.insert(prop.name.clone(), (index, offset));
                        }
                    }
                    _ => self.last_unknown = index,
                }
            }
        }
    }
}
