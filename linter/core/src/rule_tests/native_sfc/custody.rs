use super::support::*;
use crate::{HelpLevel, Severity};
use vize_ir_l2::{
    file::vue::ExposureIssueKind,
    lang::js::{
        CallEvent, DeclaredEvent, L2IrObserver, L2IrProducer, ProgramInput, ProgramScope,
        SetupIssue, SetupIssueKind, StatementEvent, VueSetup,
    },
};
use vize_linter_rule::native::sfc::*;
use vize_shared_lib::Allocator;

#[test]
fn same_buffer_foreign_sealed_setup_cannot_report_and_pending_result_stays_empty() {
    let arena = Allocator::new();
    let first = NativeSfcLintOwner::parse_in(&arena, SOURCE).unwrap();
    let foreign = NativeSfcLintOwner::parse_in(&arena, SOURCE).unwrap();
    assert!(core::ptr::eq(first.source(), foreign.source()));
    assert!(!core::ptr::eq(&first, &foreign));
    let configured = crate::Linter::new();
    let mut context = NativeSfcLintContext::for_test(configured.native_lint_policy(), &first, FILE);
    context.set_rule(RULE);
    assert_eq!(
        context.warn_setup_with_help(
            &foreign.setup().unwrap(),
            "vue/component-file-name-casing.message",
            &[("name", "foreign")],
            "vue/component-file-name-casing.help"
        ),
        Err(NativeSfcLintRefusal::SourceMismatch)
    );
    assert_eq!(complete(&context.into_result()), empty(FILE));
}

#[test]
fn original_program_body_identity_survives_equal_source_and_equal_file_indices() {
    let arena = Allocator::new();
    let first = NativeSfcLintOwner::parse_in(&arena, SOURCE).unwrap();
    let foreign = NativeSfcLintOwner::parse_in(&arena, SOURCE).unwrap();
    let script = first.l1ir().admitted().unwrap().setup().unwrap();
    let expected = SetupIssue {
        span: script_span(SOURCE),
        kind: SetupIssueKind::Exposure(ExposureIssueKind::ProgramOrigin),
    };
    assert_eq!(
        VueSetup::checked(
            first.l2ir(),
            script,
            foreign.syntax().admitted_program().unwrap()
        )
        .err()
        .unwrap(),
        expected
    );
    assert_eq!(
        VueSetup::checked(
            foreign.l2ir(),
            script,
            first.syntax().admitted_program().unwrap()
        )
        .err()
        .unwrap(),
        expected
    );
}

#[test]
fn selected_child_custody_refuses_another_original_component_even_in_same_source_buffer() {
    let arena = Allocator::new();
    let first = NativeSfcLintOwner::parse_in(&arena, SOURCE).unwrap();
    let foreign = NativeSfcLintOwner::parse_in(&arena, SOURCE).unwrap();
    let mut visited = Vec::new();
    assert_eq!(
        vize_linter_rule::native::test_support::admission::children(
            first.template().component(),
            foreign.template().children(),
            vize_linter_rule::native::template::NativeTemplateAttributeProfile::StaticOnly,
            &mut |element| {
                visited.push(element.original().ordinal());
                Ok(())
            }
        ),
        Err(vize_linter_rule::native::template::NativeTemplateLintRefusal::SourceMismatch)
    );
    assert_eq!(visited, Vec::<usize>::new());
}

struct Interrupt;
impl<'a> L2IrObserver<'a> for Interrupt {
    type Checkpoint = ();
    fn unit(&mut self, _: &vize_ir_l2::file::ScriptUnit) {}
    fn statement(&mut self, _: StatementEvent<'_, 'a>) {}
    fn declared(&mut self, _: DeclaredEvent<'_, 'a>) {
        panic!("authentic interruption");
    }
    fn checkpoint(&self) {}
    fn call(
        &mut self,
        _: CallEvent<'_, 'a>,
    ) -> Result<(), vize_ir_l2::resolution::ResolutionErrorKind> {
        Ok(())
    }
    fn rollback(&mut self, _: ()) {}
}

#[test]
fn actual_declaration_interruption_cannot_become_a_whole_primitive_setup_receipt() {
    let arena = Allocator::new();
    let original = NativeSfcLintOwner::parse_in(&arena, SOURCE).unwrap();
    let script = original.l1ir().admitted().unwrap().setup().unwrap();
    let program = original.syntax().admitted_program().unwrap();
    let mut producer = L2IrProducer::new(&arena, SOURCE).unwrap();
    let panic = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
        let input =
            ProgramInput::checked(program, script.block(), script.container_index()).unwrap();
        producer
            .program_observed(input, ProgramScope::Nested, &mut Interrupt)
            .unwrap();
    }));
    assert_eq!(
        panic.err().unwrap().downcast_ref::<&str>(),
        Some(&"authentic interruption")
    );
    let file = producer.finish().unwrap();
    let interruptions: Vec<_> = file
        .interrupted_programs()
        .map(|i| (i.unit.index(), i.span, i.kind))
        .collect();
    assert_eq!(
        interruptions,
        [(
            0,
            script_span(SOURCE),
            vize_ir_l2::file::L2IrIssueKind::InterruptedProgram
        )]
    );
    assert_eq!(file.issues(), []);
    assert_eq!(
        VueSetup::checked(&file, script, original.syntax().admitted_program().unwrap())
            .err()
            .unwrap(),
        SetupIssue {
            span: script_span(SOURCE),
            kind: SetupIssueKind::Exposure(ExposureIssueKind::IncompleteFile)
        }
    );
}

#[test]
fn same_original_setup_reports_only_its_physical_point_and_full_configured_metadata() {
    let arena = Allocator::new();
    let original = NativeSfcLintOwner::parse_in(&arena, SOURCE).unwrap();
    let configured =
        crate::Linter::new().with_rule_severity_overrides(vec![(RULE.into(), Severity::Error)]);
    let mut context =
        NativeSfcLintContext::for_test(configured.native_lint_policy(), &original, FILE);
    context.set_rule(RULE);
    context
        .warn_setup_with_help(
            &original.setup().unwrap(),
            "vue/component-file-name-casing.message",
            &[("name", "actual")],
            "vue/component-file-name-casing.help",
        )
        .unwrap();
    assert_eq!(
        complete(&context.into_result()),
        expected(
            FILE,
            vec![diagnostic(
                RULE,
                crate::Locale::En,
                HelpLevel::Full,
                "actual",
                script_span(SOURCE).start,
                Severity::Error
            )]
        )
    );
}
