use vize_l0::{
    Allocator,
    config::{VueDialect, VueVersion},
};
use vize_l1::{
    container::vue::{DescriptorOptions, ScriptRole},
    markup::SurfaceParseOptions,
};
use vize_l1_to_l2::{
    native_file::lower_sfc_native,
    original_script_context::{
        AdmittedJavaScriptContext, NativeScriptContextError, OriginalJavaScriptSetup,
    },
};

fn main() {
    let source = "<script setup>/** @returns {never[]} */ function factory(){return [];} const rows=factory();</script><template>{{ rows }}</template>";
    let arena = Allocator::default();
    let owner = lower_sfc_native(
        &arena,
        source,
        DescriptorOptions {
            version: VueVersion::V3,
            dialect: VueDialect::Vue,
            template: SurfaceParseOptions::default(),
        },
    );
    assert_eq!(
        AdmittedJavaScriptContext::from_observation(&owner).err(),
        Some(NativeScriptContextError::WholeSourceNotAdmitted)
    );
    {
        let context = OriginalJavaScriptSetup::from_observation(&owner).unwrap();
        let setup = owner
            .scripts()
            .iter()
            .find(|script| script.role() == ScriptRole::Setup)
            .unwrap();
        assert!(context.belongs_to(&owner));
        assert!(core::ptr::eq(context.original(), setup.syntax().unwrap()));
        assert_eq!(context.container_index(), setup.container_index());
        assert_eq!(context.source().block.span(), setup.block().span());
        assert!(core::ptr::eq(
            context.source().block.source(),
            setup.block().source()
        ));
        assert!(core::ptr::eq(context.source().block.root_source(), source));
        assert_eq!(context.original().comments().count(), 1);
        assert_eq!(context.original().diagnostics().count(), 0);
        let mut names = ["factory", "rows"].into_iter();
        context.visit_bindings(|row| {
            assert_eq!(Some(row.name), names.next());
            assert_eq!(row.span.slice(source), row.name);
        });
        assert_eq!(names.next(), None);
    }
    assert_eq!(
        AdmittedJavaScriptContext::from_observation(&owner).err(),
        Some(NativeScriptContextError::WholeSourceNotAdmitted)
    );
    assert!(owner.admitted().is_none());
    drop(owner);
    println!("original-js-positive:parser_setup_lifetime:linked-owner-ok");
}
