//! OXC-based parsing and statement processing.
//!
//! Contains the core parsing logic that processes AST statements
//! and extracts macro calls, bindings, and type definitions.

use oxc_allocator::Allocator;
use oxc_ast::ast::{BindingPattern, Expression, Program, Statement, VariableDeclarationKind};
use oxc_span::{GetSpan, SourceType};

use vize_carton::{String, ToCompactString, profile};

use crate::types::{BindingType, PropsDestructure};

use super::super::MacroCall;
use super::super::define_props_destructure::process_props_destructure;
use super::ScriptCompileContext;
use super::helpers::{
    extract_args_from_call, extract_macro_from_expr, extract_type_args_from_call,
    infer_binding_type, is_call_of, is_import_type_only, macro_binding_name, named_import_binding,
    register_binding_pattern, runtime_prop_keys, span_text,
};
use crate::script::{build_interface_type_source, register_enum};

impl ScriptCompileContext {
    /// Parse the source with OXC and extract information
    pub(super) fn parse_with_oxc(&mut self, source: &str, vapor: bool) {
        let allocator = Allocator::default();
        let source_type = SourceType::from_path("script.ts").unwrap_or_default();

        let ret = profile!(
            "atelier.script.context.oxc_parse",
            crate::script::parse_script_text(&allocator, source, source_type)
        );

        if ret.panicked {
            return;
        }

        self.process_program(&ret.program, source, vapor);
    }

    /// Collect type declarations, imports, macros, and bindings from a retained OXC program.
    ///
    /// `source` must be the exact text used to parse `program` so span-backed macro data remains
    /// valid while AST-derived facts, such as runtime prop keys, keep their structural boundaries.
    pub(super) fn process_program(&mut self, program: &Program<'_>, source: &str, vapor: bool) {
        // First pass: collect all TypeScript interfaces and type aliases
        // This ensures they're available when resolving type references in macros
        for stmt in program.body.iter() {
            match stmt {
                Statement::TSInterfaceDeclaration(iface) => {
                    let name = iface.id.name.to_compact_string();
                    let body = build_interface_type_source(
                        source,
                        iface.id.span.end as usize,
                        iface.body.span.start as usize,
                        iface.body.span.end as usize,
                    );
                    self.bind_local_interface(name, body);
                }
                Statement::TSTypeAliasDeclaration(type_alias) => {
                    let name = type_alias.id.name.to_compact_string();
                    let type_body =
                        String::from(span_text(source, type_alias.type_annotation.span()));
                    self.bind_local_type_alias(name, type_body);
                }
                // Handle exported types: `export type X = ...` and `export interface X { ... }`
                Statement::ExportNamedDeclaration(export_decl) => {
                    if let Some(ref decl) = export_decl.declaration {
                        match decl {
                            oxc_ast::ast::Declaration::TSInterfaceDeclaration(iface) => {
                                let name = iface.id.name.to_compact_string();
                                let body = build_interface_type_source(
                                    source,
                                    iface.id.span.end as usize,
                                    iface.body.span.start as usize,
                                    iface.body.span.end as usize,
                                );
                                self.bind_local_interface(name, body);
                            }
                            oxc_ast::ast::Declaration::TSTypeAliasDeclaration(type_alias) => {
                                let name = type_alias.id.name.to_compact_string();
                                let type_body = String::from(span_text(
                                    source,
                                    type_alias.type_annotation.span(),
                                ));
                                self.bind_local_type_alias(name, type_body);
                            }
                            _ => {}
                        }
                    }
                }
                _ => {}
            }
        }

        // Second pass: process all statements (macros, bindings, etc.)
        profile!("atelier.script.context.process_statements", {
            for stmt in program.body.iter() {
                self.process_statement(stmt, source, vapor);
            }
        });

        // Update flags
        self.has_define_props_call = self.macros.define_props.is_some();
        self.has_define_emits_call = self.macros.define_emits.is_some();
        self.has_define_expose_call = self.macros.define_expose.is_some();
        self.has_define_options_call = self.macros.define_options.is_some();
        self.has_define_slots_call = self.macros.define_slots.is_some();
        self.has_define_model_call = !self.macros.define_models.is_empty();
    }

    /// Collect type definitions (interfaces and type aliases) from additional source.
    /// Used to merge types from the normal `<script>` block into the context
    /// so that `defineProps<TypeRef>()` can resolve type references across blocks.
    pub fn collect_types_from(&mut self, source: &str) {
        let allocator = Allocator::default();
        let source_type = SourceType::from_path("script.ts").unwrap_or_default();
        let ret = profile!(
            "atelier.script.context.collect_types_parse",
            crate::script::parse_script_text(&allocator, source, source_type)
        );
        if ret.panicked {
            return;
        }
        for stmt in ret.program.body.iter() {
            match stmt {
                Statement::TSInterfaceDeclaration(iface) => {
                    let name = iface.id.name.to_compact_string();
                    let body = build_interface_type_source(
                        source,
                        iface.id.span.end as usize,
                        iface.body.span.start as usize,
                        iface.body.span.end as usize,
                    );
                    self.interfaces.entry(name).or_insert(body);
                }
                Statement::TSTypeAliasDeclaration(type_alias) => {
                    let name = type_alias.id.name.to_compact_string();
                    let type_body =
                        String::from(span_text(source, type_alias.type_annotation.span()));
                    self.type_aliases.entry(name).or_insert(type_body);
                }
                Statement::ExportNamedDeclaration(export_decl) => {
                    if let Some(ref decl) = export_decl.declaration {
                        match decl {
                            oxc_ast::ast::Declaration::TSInterfaceDeclaration(iface) => {
                                let name = iface.id.name.to_compact_string();
                                let body = build_interface_type_source(
                                    source,
                                    iface.id.span.end as usize,
                                    iface.body.span.start as usize,
                                    iface.body.span.end as usize,
                                );
                                self.interfaces.entry(name).or_insert(body);
                            }
                            oxc_ast::ast::Declaration::TSTypeAliasDeclaration(type_alias) => {
                                let name = type_alias.id.name.to_compact_string();
                                let type_body = String::from(span_text(
                                    source,
                                    type_alias.type_annotation.span(),
                                ));
                                self.type_aliases.entry(name).or_insert(type_body);
                            }
                            _ => {}
                        }
                    }
                }
                _ => {}
            }
        }
    }

    /// Process a statement
    fn process_statement(&mut self, stmt: &Statement<'_>, source: &str, vapor: bool) {
        match stmt {
            Statement::ImportDeclaration(import_decl) => {
                // Skip type-only import declarations: import type { ... } from '...'
                if import_decl.import_kind.is_type() || is_import_type_only(import_decl, source) {
                    return;
                }

                // Process imports - add them to bindings so template knows about them
                if let Some(specifiers) = &import_decl.specifiers {
                    for specifier in specifiers.iter() {
                        match specifier {
                            oxc_ast::ast::ImportDeclarationSpecifier::ImportSpecifier(spec) => {
                                // Named import: import { foo } from 'bar'
                                // Skip type-only imports: import { type Foo } from 'bar'
                                if !spec.import_kind.is_type() {
                                    let name = spec.local.name.to_compact_string();
                                    self.bindings.bindings.insert(
                                        name,
                                        named_import_binding(
                                            import_decl.source.value.as_str(),
                                            vapor,
                                        ),
                                    );
                                }
                            }
                            oxc_ast::ast::ImportDeclarationSpecifier::ImportDefaultSpecifier(
                                spec,
                            ) => {
                                // Default import: import Foo from 'bar'
                                let name = spec.local.name.to_compact_string();
                                // Default imports of .vue files are typically components
                                self.bindings.bindings.insert(name, BindingType::SetupConst);
                            }
                            oxc_ast::ast::ImportDeclarationSpecifier::ImportNamespaceSpecifier(
                                spec,
                            ) => {
                                // Namespace import: import * as foo from 'bar'
                                let name = spec.local.name.to_compact_string();
                                self.bindings.bindings.insert(name, BindingType::SetupConst);
                            }
                        }
                    }
                }
            }
            Statement::VariableDeclaration(var_decl) => {
                for decl in var_decl.declarations.iter() {
                    let binding_name = macro_binding_name(&decl.id);

                    // Check if init is a macro call
                    if let Some(init) = &decl.init {
                        if let Some(mut macro_call) = extract_macro_from_expr(init, source) {
                            if macro_call.0 == "defineProps"
                                && let BindingPattern::ObjectPattern(pattern) = &decl.id
                            {
                                self.props_destructure_span.get_or_insert(pattern.span);
                            }
                            // Attach binding name to macro call
                            macro_call.1.binding_name = binding_name.clone();
                            let prop_keys = match init.get_inner_expression() {
                                Expression::CallExpression(call)
                                    if macro_call.0 == "defineProps" =>
                                {
                                    runtime_prop_keys(call, source)
                                }
                                _ => Vec::new(),
                            };
                            self.register_macro(&macro_call.0, macro_call.1, &prop_keys);
                        }

                        // Check for withDefaults wrapping
                        if let Expression::CallExpression(call) = init.get_inner_expression()
                            && is_call_of(call, "withDefaults")
                        {
                            self.macros.with_defaults = Some(MacroCall::new(
                                call.span.start as usize,
                                call.span.end as usize,
                                span_text(source, call.span).into(),
                                None,
                                binding_name.as_deref().map(Into::into),
                            ));

                            // Also extract the inner defineProps
                            if let Some(inner_call) =
                                vize_l2::framework::vue::with_defaults_props(call)
                            {
                                let type_args = extract_type_args_from_call(inner_call, source);
                                let props_call = MacroCall::new(
                                    inner_call.span.start as usize,
                                    inner_call.span.end as usize,
                                    extract_args_from_call(inner_call, source),
                                    type_args,
                                    binding_name.as_deref().map(String::from),
                                );
                                let prop_keys = runtime_prop_keys(inner_call, source);
                                self.extract_props_bindings(&props_call, &prop_keys);
                                self.macros.define_props = Some(props_call);
                                self.has_define_props_call = true;
                            } else {
                                self.invalid_with_defaults.get_or_insert_with(|| {
                                    call.arguments
                                        .first()
                                        .map(GetSpan::span)
                                        .unwrap_or(call.span)
                                });
                            }
                        }
                    }

                    // Extract binding name(s)
                    match &decl.id {
                        BindingPattern::BindingIdentifier(id) => {
                            let name = id.name.to_compact_string();

                            // Determine binding type
                            let binding_type = if let Some(init) = &decl.init {
                                infer_binding_type(init, var_decl.kind)
                            } else {
                                match var_decl.kind {
                                    VariableDeclarationKind::Const => BindingType::SetupConst,
                                    VariableDeclarationKind::Let => BindingType::SetupLet,
                                    VariableDeclarationKind::Var => BindingType::SetupLet,
                                    VariableDeclarationKind::Using
                                    | VariableDeclarationKind::AwaitUsing => {
                                        BindingType::SetupConst
                                    }
                                }
                            };

                            self.bindings.bindings.insert(name, binding_type);
                        }
                        BindingPattern::ObjectPattern(obj_pat) => {
                            // Handle destructuring like: const { prop1, prop2 } = defineProps()
                            let mut is_props_destructure = false;
                            if let Some(init) = &decl.init
                                && let Some((macro_name, macro_call)) =
                                    extract_macro_from_expr(init, source)
                                && macro_name == "defineProps"
                                && self.props_destructure != PropsDestructure::False
                            {
                                is_props_destructure = true;

                                // Register defineProps macro (for type args / runtime props)
                                let prop_keys = match init.get_inner_expression() {
                                    Expression::CallExpression(call) => {
                                        runtime_prop_keys(call, source)
                                    }
                                    _ => Vec::new(),
                                };
                                self.extract_props_bindings(&macro_call, &prop_keys);
                                self.macros.define_props = Some(macro_call.clone());
                                self.has_define_props_call = true;

                                // Use the proper process_props_destructure function
                                let (destructure, binding_metadata, props_aliases) =
                                    process_props_destructure(obj_pat, source);

                                // Merge binding metadata
                                for (name, binding_type) in binding_metadata {
                                    self.bindings.bindings.insert(name, binding_type);
                                }

                                // Store props aliases
                                for (local, key) in props_aliases {
                                    self.bindings.props_aliases.insert(local, key);
                                }

                                self.macros.props_destructure = Some(destructure);
                            }

                            // Register each destructured binding (skip for props destructure)
                            if !is_props_destructure {
                                self.register_destructure(
                                    &decl.id,
                                    decl.init.as_ref(),
                                    var_decl.kind,
                                );
                            }
                        }
                        BindingPattern::ArrayPattern(arr_pat) => {
                            let destructure_type = if let Some(init) = &decl.init {
                                infer_binding_type(init, var_decl.kind)
                            } else {
                                match var_decl.kind {
                                    VariableDeclarationKind::Const => BindingType::SetupConst,
                                    _ => BindingType::SetupLet,
                                }
                            };
                            let is_define_model = decl
                                .init
                                .as_ref()
                                .and_then(|init| extract_macro_from_expr(init, source))
                                .is_some_and(|(name, _)| name == "defineModel");
                            for (index, elem) in arr_pat.elements.iter().enumerate() {
                                let Some(elem) = elem else {
                                    continue;
                                };
                                let binding_type = if is_define_model {
                                    if index == 0 {
                                        BindingType::SetupRef
                                    } else {
                                        BindingType::SetupConst
                                    }
                                } else {
                                    destructure_type
                                };
                                register_binding_pattern(&mut self.bindings, elem, binding_type);
                            }
                            if let Some(rest) = arr_pat.rest.as_ref() {
                                register_binding_pattern(
                                    &mut self.bindings,
                                    &rest.argument,
                                    destructure_type,
                                );
                            }
                        }
                        BindingPattern::AssignmentPattern(assign_pat) => {
                            register_binding_pattern(
                                &mut self.bindings,
                                &assign_pat.left,
                                BindingType::SetupConst,
                            );
                        }
                    }
                }
            }
            Statement::FunctionDeclaration(func) => {
                if let Some(id) = &func.id {
                    self.bindings
                        .bindings
                        .insert(id.name.to_compact_string(), BindingType::SetupConst);
                }
            }
            Statement::ClassDeclaration(class) => {
                if let Some(id) = &class.id {
                    self.bindings
                        .bindings
                        .insert(id.name.to_compact_string(), BindingType::SetupConst);
                }
            }
            Statement::TSEnumDeclaration(e) => register_enum(&mut self.bindings, e),
            Statement::ExpressionStatement(expr_stmt) => {
                // Handle standalone macro calls like defineExpose({...})
                if let Some(macro_call) = extract_macro_from_expr(&expr_stmt.expression, source) {
                    let prop_keys = match &expr_stmt.expression {
                        Expression::CallExpression(call) if macro_call.0 == "defineProps" => {
                            runtime_prop_keys(call, source)
                        }
                        _ => Vec::new(),
                    };
                    self.register_macro(&macro_call.0, macro_call.1, &prop_keys);
                }

                // Handle standalone withDefaults(defineProps<...>(), {...})
                if let Expression::CallExpression(call) = &expr_stmt.expression
                    && is_call_of(call, "withDefaults")
                {
                    self.macros.with_defaults = Some(MacroCall::new(
                        call.span.start as usize,
                        call.span.end as usize,
                        span_text(source, call.span).into(),
                        None,
                        None,
                    ));

                    // Also extract the inner defineProps
                    if let Some(inner_call) = vize_l2::framework::vue::with_defaults_props(call) {
                        let type_args = extract_type_args_from_call(inner_call, source);
                        let props_call = MacroCall::new(
                            inner_call.span.start as usize,
                            inner_call.span.end as usize,
                            extract_args_from_call(inner_call, source),
                            type_args,
                            None,
                        );
                        let prop_keys = runtime_prop_keys(inner_call, source);
                        self.extract_props_bindings(&props_call, &prop_keys);
                        self.macros.define_props = Some(props_call);
                        self.has_define_props_call = true;
                    } else {
                        self.invalid_with_defaults.get_or_insert_with(|| {
                            call.arguments
                                .first()
                                .map(GetSpan::span)
                                .unwrap_or(call.span)
                        });
                    }
                }
            }
            Statement::TSInterfaceDeclaration(_) | Statement::TSTypeAliasDeclaration(_) => {}
            _ => {}
        }
    }

    /// Register a macro call
    pub(super) fn register_macro(
        &mut self,
        name: &str,
        call: MacroCall,
        runtime_prop_keys: &[vize_carton::CompactString],
    ) {
        match name {
            "defineProps" => {
                // Extract prop names and add to bindings
                self.extract_props_bindings(&call, runtime_prop_keys);
                self.macros.define_props = Some(call);
            }
            "defineEmits" => self.macros.define_emits = Some(call),
            "defineExpose" => self.macros.define_expose = Some(call),
            "defineOptions" => self.macros.define_options = Some(call),
            "defineSlots" => self.macros.define_slots = Some(call),
            "defineModel" => self.macros.define_models.push(call),
            "withDefaults" => {
                // Note: Props are extracted from the inner defineProps call
                // in the separate withDefaults handling block in process_statement
                self.macros.with_defaults = Some(call);
            }
            _ => {}
        }
    }
}
