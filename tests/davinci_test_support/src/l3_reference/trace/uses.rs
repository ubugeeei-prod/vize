//! Bounded original-value/use equations, independent of compiler labels.
//!
//! These identities stand for ordinary already-classified runtime values;
//! this is not a JavaScript evaluator or a replacement for the pinned engine
//! fixtures. In particular, proxy/toStringTag classification, function bodies,
//! getter receivers and property-key evaluation remain the engine's work.
//! The model tests when the owning expression is read, which identity is
//! forwarded, and when an installed accessor is invoked. It never traverses
//! an owned render region merely because the region exists in the graph.

use crate::l3_reference::program::OpKind;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Value {
    Scalar(u32),
    Function(u32),
    Object(u32),
    VNode(u32),
}

impl Value {
    fn is_slot(self) -> bool {
        matches!(self, Self::Function(_) | Self::Object(_))
    }
}

/// A direct operand is evaluated before the argument objects. No resolver,
/// falsy substitution or synthetic property participates in this equation.
pub fn component_arguments<T, P, C, E>(
    callee: impl FnOnce() -> Result<T, E>,
    props: impl FnOnce() -> Result<P, E>,
    children: impl FnOnce() -> Result<C, E>,
) -> Result<(T, P, C), E> {
    let callee = callee()?;
    let props = props()?;
    let children = children()?;
    Ok((callee, props, children))
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum SlotArgument {
    Forwarded(Value),
    ReadLate,
    Captured(Value),
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ProbeError<E> {
    NotProbe,
    Evaluation(E),
}

/// A late probe is `isSlot(read()) ? read() : default(() => [read()])`.
/// A once probe first captures one value, then probes and uses that value.
/// A retained call has the same capture law; its original host controls any
/// region invocations while `read` runs, before classification and capture.
pub fn probe<E>(
    kind: OpKind,
    mut read: impl FnMut() -> Result<Value, E>,
) -> Result<SlotArgument, ProbeError<E>> {
    let late = match kind {
        OpKind::SlotProbeLate => true,
        OpKind::SlotProbeOnce | OpKind::RenderSlotProbeOnce => false,
        _ => return Err(ProbeError::NotProbe),
    };
    let value = read().map_err(ProbeError::Evaluation)?;
    if value.is_slot() {
        let forwarded = if late {
            read().map_err(ProbeError::Evaluation)?
        } else {
            value
        };
        Ok(SlotArgument::Forwarded(forwarded))
    } else if late {
        Ok(SlotArgument::ReadLate)
    } else {
        Ok(SlotArgument::Captured(value))
    }
}

impl SlotArgument {
    /// One invocation's sole child. This model does not record the surrounding
    /// array's identity; forwarding a slot value does not synthesize a default.
    pub fn default_value<E>(
        self,
        mut read: impl FnMut() -> Result<Value, E>,
    ) -> Result<Option<Value>, E> {
        match self {
            Self::Forwarded(_) => Ok(None),
            Self::ReadLate => read().map(Some),
            Self::Captured(value) => Ok(Some(value)),
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum PropertyValue {
    Data(Value),
    Getter(u32),
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Property<'a> {
    pub key: &'a str,
    pub value: PropertyValue,
}

/// The whole original function is the default value, not a call of its body.
pub fn default_slot_value<E>(
    evaluate: impl FnOnce() -> Result<Value, E>,
) -> Result<Property<'static>, E> {
    Ok(Property {
        key: "default",
        value: PropertyValue::Data(evaluate()?),
    })
}

#[derive(Default)]
pub struct SlotObject<'a> {
    properties: Vec<Property<'a>>,
}

impl<'a> SlotObject<'a> {
    /// Define the authored property sequence in the destination itself.
    /// A getter descriptor is installed without reading a temporary object.
    pub fn install(&mut self, properties: impl IntoIterator<Item = Property<'a>>) {
        for property in properties {
            if let Some(previous) = self.properties.iter_mut().find(|p| p.key == property.key) {
                *previous = property;
            } else {
                self.properties.push(property);
            }
        }
    }

    #[must_use]
    pub fn keys(&self) -> Vec<&'a str> {
        self.properties
            .iter()
            .map(|property| property.key)
            .collect()
    }

    pub fn read(&self, key: &str, mut getter: impl FnMut(u32) -> Value) -> Option<Value> {
        self.properties
            .iter()
            .find(|property| property.key == key)
            .map(|property| match property.value {
                PropertyValue::Data(value) => value,
                PropertyValue::Getter(id) => getter(id),
            })
    }
}
