use vize_l0::{Allocator, SourceRoot};
use vize_l1::embed::{
    EmbedSource, Lang,
    authored_program::declarations::AdmittedScriptDeclarations,
    syntax::{ProgramOptions, parse_program_once},
};

fn main() {
    let body = "/** source comment */ const rows=[]; function keep(){return rows;}";
    let source = format!("<!--🧪-->\r\n<script setup>{body}</script>");
    let at = source.find(body).unwrap();
    let block = SourceRoot::new(&source)
        .unwrap()
        .block(&source[at..at + body.len()], u32::try_from(at).unwrap())
        .unwrap();
    assert!(block.start() > 0);
    let arena = Allocator::default();
    let original = parse_program_once(
        &arena,
        EmbedSource::authored(&source, block.span()).unwrap(),
        ProgramOptions::module(Lang::Js),
    );
    {
        let view = AdmittedScriptDeclarations::new(&original, block).unwrap();
        assert!(core::ptr::eq(view.original(), &original));
        assert!(core::ptr::eq(view.program(), original.program().unwrap()));
        assert!(core::ptr::eq(view.block().root_source(), source.as_str()));
        assert_eq!(view.block().source(), body);
        assert_eq!(view.original().diagnostics().count(), 0);
        assert_eq!(view.original().comments().count(), 1);
        let mut names = ["rows", "keep"].into_iter();
        view.visit(|row| {
            assert_eq!(Some(row.name), names.next());
            assert_eq!(row.span.slice(&source), row.name);
        });
        assert_eq!(names.next(), None);
        let borrowed_program = view.program();
        assert_eq!(borrowed_program.body.len(), 2);
        assert_eq!(borrowed_program.source_text, body);
    }
    drop(original);
    println!("original-js-positive:declarations_owner_drop:linked-owner-ok");
}
