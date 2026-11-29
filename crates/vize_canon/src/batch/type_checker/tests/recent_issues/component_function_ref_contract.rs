use super::super::{resolve_test_tsgo_binary, snapshot_project_diagnostics};
use super::real_vue::create_project_case;

macro_rules! fixture {
    ($name:literal) => {
        include_str!(concat!(
            "../../../../../../../tests/_fixtures/differential/typechecker/component-function-ref-contract/",
            $name,
            ".txt"
        ))
    };
}

/// A callback written against Vue's `VNodeRef` contract accepts the instance of
/// every child: with `emits`, generic, Options API, async, functional, dynamic.
/// `Contract.vue` is what vue-tsc accepts. `Precise.vue` also reads the exact
/// instance, which vue-tsc rejects. `Invalid.vue` reports the ten values
/// vue-tsc reports.
#[test]
fn component_function_refs_accept_the_vnode_ref_contract() {
    if resolve_test_tsgo_binary().is_none() {
        return;
    }
    let root = create_project_case(
        "component-function-ref-contract",
        &[
            ("tsconfig.json", fixture!("tsconfig.json")),
            ("src/Emits.vue", fixture!("Emits.vue")),
            ("src/Plain.vue", fixture!("Plain.vue")),
            ("src/Generic.vue", fixture!("Generic.vue")),
            ("src/Options.vue", fixture!("Options.vue")),
            ("src/components.ts", fixture!("components.ts")),
            ("src/Contract.vue", fixture!("Contract.vue")),
            ("src/Precise.vue", fixture!("Precise.vue")),
            ("src/Invalid.vue", fixture!("Invalid.vue")),
        ],
    );
    let diagnostics = snapshot_project_diagnostics(&root).unwrap();
    std::fs::remove_dir_all(root).unwrap();
    let diagnostics: Vec<_> = diagnostics
        .iter()
        .map(|(file, code, message)| (file.as_str(), *code, message.as_str()))
        .collect();
    assert_eq!(
        diagnostics,
        vec![
            (
                "src/Invalid.vue",
                Some(2322),
                "12:11:error Type '(el: number) => void' is not assignable to type '__Emits_0_prop_ref'.\nTypes of parameters 'el' and 'ref' are incompatible.\nType '({ $props: Props & $EmitPropsFromOptions<{ placed: (id: number) => any; }>; readonly __vizeRawProps?: Props | undefined; $emit: (event: \"placed\", id: number) => void; $slots: $Slots; } & ComponentCustomProperties & Pick<...> & $ShallowUnwrapRef<...> & $ComponentRefEmit) | null' is not assignable to type 'number'.\nType 'null' is not assignable to type 'number'.",
            ),
            (
                "src/Invalid.vue",
                Some(2322),
                "13:11:error Type '(el: HTMLElement | null) => void' is not assignable to type '__Emits_0_prop_ref'.\nTypes of parameters 'el' and 'ref' are incompatible.\nType '({ $props: Props & $EmitPropsFromOptions<{ placed: (id: number) => any; }>; readonly __vizeRawProps?: Props | undefined; $emit: (event: \"placed\", id: number) => void; $slots: $Slots; } & ComponentCustomProperties & Pick<...> & $ShallowUnwrapRef<...> & $ComponentRefEmit) | null' is not assignable to type 'HTMLElement | null'.\nType '{ $props: Props & $EmitPropsFromOptions<{ placed: (id: number) => any; }>; readonly __vizeRawProps?: Props | undefined; $emit: (event: \"placed\", id: number) => void; $slots: $Slots; } & ComponentCustomProperties & Pick<...> & $ShallowUnwrapRef<...> & $ComponentRefEmit' is not assignable to type 'HTMLElement | null'.\nType '{ $props: Props & $EmitPropsFromOptions<{ placed: (id: number) => any; }>; readonly __vizeRawProps?: Props | undefined; $emit: (event: \"placed\", id: number) => void; $slots: $Slots; } & ComponentCustomProperties & Pick<...> & $ShallowUnwrapRef<...> & $ComponentRefEmit' is missing the following properties from type 'HTMLElement': accessKey, accessKeyLabel, autocapitalize, autocorrect, and 317 more.",
            ),
            (
                "src/Invalid.vue",
                Some(2322),
                "14:11:error Type '(el: Element | ComponentPublicInstance) => void' is not assignable to type '__Emits_0_prop_ref'.\nTypes of parameters 'el' and 'ref' are incompatible.\nType '({ $props: Props & $EmitPropsFromOptions<{ placed: (id: number) => any; }>; readonly __vizeRawProps?: Props | undefined; $emit: (event: \"placed\", id: number) => void; $slots: $Slots; } & ComponentCustomProperties & Pick<...> & $ShallowUnwrapRef<...> & $ComponentRefEmit) | null' is not assignable to type 'Element | ComponentPublicInstance'.\nType 'null' is not assignable to type 'Element | ComponentPublicInstance'.",
            ),
            (
                "src/Invalid.vue",
                Some(2322),
                "15:11:error Type '(el: ({ $props: Props & $EmitPropsFromOptions<{ placed: (id: number) => any; }>; readonly __vizeRawProps?: Props | undefined; $emit: (event: \"placed\", id: number) => void; $slots: $Slots; } & ComponentCustomProperties & Pick<...> & $ShallowUnwrapRef<...> & $ComponentRefEmit) | null, refs: number) => void' is not assignable to type '__Emits_0_prop_ref'.\nTypes of parameters 'refs' and 'refs' are incompatible.\nType 'Record<string, any>' is not assignable to type 'number'.",
            ),
            (
                "src/Invalid.vue",
                Some(2322),
                "20:23:error Type '(el: number) => void' is not assignable to type '__Generic_8_prop_ref'.\nTypes of parameters 'el' and 'ref' are incompatible.\nType '({ focus: () => void; } & { $: ComponentInternalInstance; $data: {}; $props: {}; $attrs: Attrs; $refs: Data; $slots: Readonly<InternalSlots>; ... 8 more ...; $watch<T extends string | ((...args: any) => any)>(source: T, cb: ..., options?: WatchOptions<...> | undefined): WatchStopHandle; } & ... 4 more ... & {}) | null' is not assignable to type 'number'.\nType 'null' is not assignable to type 'number'.",
            ),
            (
                "src/Invalid.vue",
                Some(2339),
                "17:30:error Property 'missing' does not exist on type '{ $props: Props & $EmitPropsFromOptions<{ placed: (id: number) => any; }>; readonly __vizeRawProps?: Props | undefined; $emit: (event: \"placed\", id: number) => void; $slots: $Slots; } & ComponentCustomProperties & Pick<...> & $ShallowUnwrapRef<...> & $ComponentRefEmit'.",
            ),
            (
                "src/Invalid.vue",
                Some(2339),
                "19:42:error Property 'missing' does not exist on type '$Slots'.",
            ),
            (
                "src/Invalid.vue",
                Some(2339),
                "21:42:error Property 'missing' does not exist on type '{ focus: () => void; } & { $: ComponentInternalInstance; $data: {}; $props: {}; $attrs: Attrs; $refs: Data; $slots: Readonly<InternalSlots>; ... 8 more ...; $watch<T extends string | ((...args: any) => any)>(source: T, cb: ..., options?: WatchOptions<...> | undefined): WatchStopHandle; } & ... 4 more ... & {}'.",
            ),
            (
                "src/Invalid.vue",
                Some(2345),
                "16:34:error Argument of type '({ $props: Props & $EmitPropsFromOptions<{ placed: (id: number) => any; }>; readonly __vizeRawProps?: Props | undefined; $emit: (event: \"placed\", id: number) => void; $slots: $Slots; } & ComponentCustomProperties & Pick<...> & $ShallowUnwrapRef<...> & $ComponentRefEmit) | null' is not assignable to parameter of type 'number'.\nType 'null' is not assignable to type 'number'.",
            ),
            (
                "src/Invalid.vue",
                Some(2345),
                "18:36:error Argument of type '\"missing\"' is not assignable to parameter of type 'never'.",
            ),
        ]
    );
}
