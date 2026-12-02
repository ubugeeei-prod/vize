//! One private ordering policy for authored bytes and generated LSP positions.
//! This does not validate spans or grant authored snapshot/publication authority.

use tower_lsp::lsp_types::TextEdit;
use vize_l0::diag::TextEdit as AuthoredEdit;

pub(super) trait OrderedEdit: Sized {
    type Endpoint: Copy + Ord;
    fn endpoints(&self) -> (Self::Endpoint, Self::Endpoint);
    fn stable_sort(edits: &mut [Self]);
    fn append_from(&mut self, following: &mut Self);
}

impl OrderedEdit for AuthoredEdit {
    type Endpoint = u32;
    fn endpoints(&self) -> (u32, u32) {
        (self.start, self.end)
    }
    fn stable_sort(edits: &mut [Self]) {
        edits.sort_by_key(Self::endpoints);
    }
    fn append_from(&mut self, following: &mut Self) {
        let replacement = core::mem::take(&mut following.new_text);
        let mut buffer = core::mem::take(&mut self.new_text).into_string();
        buffer.push_str(&replacement);
        self.new_text = vize_l0::String::from_string_buffer(buffer);
    }
}

impl OrderedEdit for TextEdit {
    type Endpoint = (u32, u32);
    fn endpoints(&self) -> (Self::Endpoint, Self::Endpoint) {
        (
            (self.range.start.line, self.range.start.character),
            (self.range.end.line, self.range.end.character),
        )
    }
    fn stable_sort(edits: &mut [Self]) {
        crate::ide::corsa_support::sort_text_edits(edits);
    }
    fn append_from(&mut self, following: &mut Self) {
        let replacement = core::mem::take(&mut following.new_text);
        self.new_text.push_str(&replacement);
    }
}

pub(super) fn ordered_edits<E: OrderedEdit>(mut edits: Vec<E>) -> Option<Vec<E>> {
    E::stable_sort(&mut edits);
    let mut retained = 0;
    for index in 0..edits.len() {
        if retained > 0 {
            let previous = edits.get(retained - 1)?.endpoints();
            let current = edits.get(index)?.endpoints();
            if previous == current && current.0 == current.1 {
                // Preserve reporting order for equal-position insertions in
                // BOTH coordinate policies, without converting either domain.
                let (before, following) = edits.split_at_mut_checked(index)?;
                before
                    .get_mut(retained - 1)?
                    .append_from(following.first_mut()?);
                continue;
            }
            if previous.1 > current.0 || previous.0 == current.0 {
                return None;
            }
        }
        if retained != index {
            edits.swap(retained, index);
        }
        retained += 1;
    }
    edits.truncate(retained);
    Some(edits)
}

#[cfg(test)]
mod tests;
