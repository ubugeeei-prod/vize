use vize_patina::markup::{MarkupRules, RankedMarkupRule};
fn main() {
    println!(
        "{{\"pointer\":{},\"batch\":{},\"batchAlign\":{},\"ranked\":{},\"rankedAlign\":{}}}",
        core::mem::size_of::<usize>(),
        core::mem::size_of::<MarkupRules<'static>>(),
        core::mem::align_of::<MarkupRules<'static>>(),
        core::mem::size_of::<RankedMarkupRule<'static>>(),
        core::mem::align_of::<RankedMarkupRule<'static>>()
    );
}
