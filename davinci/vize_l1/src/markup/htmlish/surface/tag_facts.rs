//! Private facts produced only by selected Vue 3 complete-header construction.

#[derive(Clone, Copy)]
#[repr(u8)]
pub(crate) enum TagKindInfo {
    Element = 1,
    Component = 2,
    Slot = 3,
    Template = 4,
    AmbiguousVerbatim = 5,
    InheritedTemplate = 6,
    // Preserve the old lint refusal and the independent default parser kind.
    DiagnosticAmbiguousElement = 7,
    DiagnosticAmbiguousComponent = 8,
    DiagnosticAmbiguousSlot = 9,
    DiagnosticAmbiguousTemplate = 10,
}

impl TagKindInfo {
    pub(crate) fn from_diagnostic_aux(aux: u8) -> Option<Self> {
        match ((aux >> 1) & 7) | ((aux >> 4) & 8) {
            7 => Some(Self::DiagnosticAmbiguousElement),
            8 => Some(Self::DiagnosticAmbiguousComponent),
            9 => Some(Self::DiagnosticAmbiguousSlot),
            10 => Some(Self::DiagnosticAmbiguousTemplate),
            1..=6 => Self::from_aux(aux),
            _ => None,
        }
    }

    pub(crate) fn from_aux(aux: u8) -> Option<Self> {
        match (aux >> 1) & 7 {
            1 => Some(Self::Element),
            2 => Some(Self::Component),
            3 => Some(Self::Slot),
            4 => Some(Self::Template),
            5 => Some(Self::AmbiguousVerbatim),
            6 => Some(Self::InheritedTemplate),
            _ => None,
        }
    }
}

/// Private facts captured together by one original selected opening event.
#[derive(Default)]
pub(crate) struct HeaderAnalysis {
    pub kind: Option<TagKindInfo>,
    pub literal: bool,
    pub table_context: bool,
    pub recovery_context: bool,
}
