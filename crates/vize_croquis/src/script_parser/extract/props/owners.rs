//! Summarize later writes once, rather than rescanning every null prop suffix.
use oxc_ast::ast::{Expression, ObjectExpression, ObjectPropertyKind};
use vize_carton::{CompactString, FxHashMap};

pub(super) struct RuntimePropWrites {
    last: FxHashMap<CompactString, usize>,
    unknown: Option<usize>,
}
impl RuntimePropWrites {
    pub(super) fn collect(object: &ObjectExpression<'_>) -> Self {
        let mut result = Self {
            last: FxHashMap::default(),
            unknown: None,
        };
        for (index, property) in object.properties.iter().enumerate() {
            result.record(property, index);
        }
        result
    }
    pub(super) fn may_override(&self, index: usize, name: &str) -> bool {
        self.unknown.is_some_and(|later| later > index)
            || self.last.get(name).is_some_and(|later| *later > index)
    }
    fn record(&mut self, property: &ObjectPropertyKind<'_>, index: usize) {
        match property {
            ObjectPropertyKind::ObjectProperty(prop) => {
                if let Some(name) = super::runtime_object_property_name(&prop.key) {
                    self.last.insert(name.into(), index);
                } else {
                    self.unknown = Some(index);
                }
            }
            ObjectPropertyKind::SpreadProperty(spread) => {
                if let Some(object) = literal(&spread.argument) {
                    for property in &object.properties {
                        self.record(property, index);
                    }
                } else {
                    self.unknown = Some(index);
                }
            }
        }
    }
}

// An assertion can declare keys absent from its literal; leave it opaque.
fn literal<'a, 'b>(expression: &'b Expression<'a>) -> Option<&'b ObjectExpression<'a>> {
    match expression {
        Expression::ObjectExpression(object) => Some(object),
        Expression::ParenthesizedExpression(inner) => literal(&inner.expression),
        _ => None,
    }
}
