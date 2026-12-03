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
    original_script_context::AdmittedJavaScriptContext,
};

fn main() {
    let source = "<!--🧪--><script>const outside=1;</script><script setup>/** @type {never[]} */ const items=[];</script><template>{{ items }}</template>";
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
    {
        let context = AdmittedJavaScriptContext::from_observation(&owner).unwrap();
        let setup = owner
            .scripts()
            .iter()
            .find(|script| script.role() == ScriptRole::Setup)
            .unwrap();
        let file = owner.file().unwrap();
        let unit = file
            .l2ir()
            .units()
            .iter()
            .find(|unit| unit.id == file.setup().unwrap().unit())
            .unwrap();
        assert!(core::ptr::eq(context.observation(), &owner));
        assert!(core::ptr::eq(context.original(), setup.syntax().unwrap()));
        assert!(core::ptr::eq(context.unit_record(), unit));
        assert_eq!(context.container_index(), 1);
        assert_eq!(context.unit_record().id.index(), 1);
        assert_eq!(context.source().block.span(), setup.block().span());
        assert!(core::ptr::eq(context.source().block.root_source(), source));
        assert_eq!(context.original().comments().count(), 1);
        assert_eq!(context.original().diagnostics().count(), 0);
        let mut names = ["items"].into_iter();
        context.visit_bindings(|row| {
            assert_eq!(Some(row.name), names.next());
            assert_eq!(row.span.slice(source), row.name);
        });
        assert_eq!(names.next(), None);
    }
    assert!(owner.admitted().is_some());
    drop(owner);
    println!("original-js-positive:file_context_lifetime:linked-owner-ok");
}
