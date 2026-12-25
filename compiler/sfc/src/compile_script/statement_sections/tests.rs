use super::extract_script_sections;

#[test]
fn disabled_props_sections_preserve_order_and_authored_token_locations() {
    let content = "const before = trace('before'), { count: initial = 3, ...rest } = defineProps(['count']), after = trace('after');";
    let mut trace = super::SectionTrace::default();
    let sections =
        super::extract_nonreactive_props_sections(content, false, None, false, Some(&mut trace))
            .unwrap();
    let expected = "const before = trace('before'), { count: initial = 3, ...rest } = __props, after = trace('after');";
    assert_eq!(sections.0.len(), 0);
    assert_eq!(sections.1.as_slice(), [expected]);
    assert_eq!(sections.2.len(), 0);
    let runs = trace.setup_lines.first().unwrap();
    assert_eq!(
        runs.lookup(expected.find("initial").unwrap()),
        content.find("initial")
    );
    assert_eq!(
        runs.lookup(expected.find("__props").unwrap()),
        content.find("defineProps")
    );
}

#[test]
fn disabled_props_sections_retain_a_sibling_slots_destructure() {
    let source = "const { count } = defineProps(['count']), { header } = defineSlots();";
    let (imports, setup, declarations) =
        super::extract_nonreactive_props_sections(source, false, None, false, None).unwrap();
    assert_eq!(imports.len(), 0);
    assert_eq!(declarations.len(), 0);
    assert_eq!(
        setup.as_slice(),
        ["const { count } = __props, { header } = _useSlots();"]
    );
}

#[test]
fn skips_next_line_macro_assignment() {
    let content = r#"const props =
  defineProps<{
    name: string
  }>()

const count = 1
"#;
    let (_, setup, module) = extract_script_sections(content, true).unwrap();

    assert_eq!(setup.as_slice(), ["const count = 1"]);
    assert_eq!(module.len(), 0);
}

#[test]
fn trims_leading_blank_lines_from_type_declarations() {
    let content = r#"import { useStore } from 'vuex'

interface RootState {
  count: number
}

const store = useStore<RootState>()
"#;
    let (_, _, module) = extract_script_sections(content, true).unwrap();

    assert_eq!(
        module.as_slice(),
        ["interface RootState {\n  count: number\n}"]
    );
}

#[test]
fn hoists_only_static_runtime_enums() {
    let content = r#"const seed = runtime()

enum StaticStep { Name, General = 1 + 1 }
enum DynamicStep { Name = seed }
"#;
    let (_, setup, module) = extract_script_sections(content, false).unwrap();

    assert_eq!(
        module.as_slice(),
        ["enum StaticStep { Name, General = 1 + 1 }"]
    );
    assert_eq!(
        setup.as_slice(),
        ["const seed = runtime()", "enum DynamicStep { Name = seed }"]
    );
}

#[test]
fn skips_ecosystem_compile_time_macro() {
    let content = r#"definePage({
  name: 'home',
  meta: {
    requiresAuth: true,
  },
})

const msg = 'ready'
"#;
    let (_, setup, module) = extract_script_sections(content, true).unwrap();

    assert_eq!(setup.as_slice(), ["const msg = 'ready'"]);
    assert_eq!(module.len(), 0);
}

#[test]
fn preserves_imported_define_page() {
    let content = r#"import { definePage } from '@/page.js'

definePage(() => ({
  title: 'runtime page',
}))

const msg = 'ready'
"#;
    let (imports, setup, module) = extract_script_sections(content, true).unwrap();

    assert_eq!(imports.len(), 1);
    assert_eq!(
        setup,
        [
            "definePage(() => ({",
            "  title: 'runtime page',",
            "}))",
            "const msg = 'ready'"
        ]
    );
    assert_eq!(module.len(), 0);
}

#[test]
fn preserves_define_page_meta_outside_nuxt() {
    let content = r#"definePageMeta({
  name: 'docs',
  meta: {
    scrollMargin: 180,
  },
})

const msg = 'ready'
"#;
    let (_, setup, module) = extract_script_sections(content, true).unwrap();

    assert_eq!(
        setup,
        content
            .lines()
            .filter(|line| !line.trim().is_empty())
            .collect::<Vec<_>>()
    );
    assert_eq!(module.len(), 0);
}

#[test]
fn skips_define_route_rules() {
    let content = r#"defineRouteRules({
  prerender: true,
  cache: {
    maxAge: 60,
  },
})

const msg = 'ready'
"#;
    let (_, setup, module) = extract_script_sections(content, true).unwrap();

    assert_eq!(setup.as_slice(), ["const msg = 'ready'"]);
    assert_eq!(module.len(), 0);
}
