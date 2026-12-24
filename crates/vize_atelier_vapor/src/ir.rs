//! Vapor Intermediate Representation (IR) types.
mod constructors;
mod control_flow;
mod events;
pub(crate) use events::{is_on, listener_prop};
mod props;
mod slot_roots;
pub(crate) use slot_roots::{Layout as SlotLayout, finish_slot, finish_slot_fallback};
mod slots;

pub(crate) use control_flow::untype_alias;
pub use control_flow::{ForIRNode, IfIRNode, KeyIRNode, NegativeBranch};
pub use props::{IRProp, PropValueKind};
pub use slots::{IRSlot, IRSlotControl, IRSlotLoop};

use serde::{Deserialize, Serialize};
use vize_atelier_core::{Namespace, RootNode, SimpleExpressionNode, TemplateChildNode};
use vize_carton::{Allocator, Box, FxHashMap, FxHashSet, String, Vec};

/// IR node type discriminant
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[repr(u8)]
pub enum IRNodeType {
    Root = 0,
    Block = 1,
    SetProp = 2,
    SetDynamicProps = 3,
    SetText = 4,
    SetEvent = 5,
    SetDynamicEvents = 6,
    SetHtml = 7,
    SetTemplateRef = 8,
    InsertNode = 9,
    PrependNode = 10,
    CreateComponentNode = 11,
    SlotOutletNode = 12,
    Directive = 13,
    DeclareOldRef = 14,
    If = 15,
    For = 16,
    GetTextChild = 17,
    Key = 18,
}

/// Dynamic flags for IR nodes
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, Default)]
#[repr(u8)]
pub enum DynamicFlag {
    #[default]
    None = 0,
    Referenced = 1,
    NonTemplate = 2,
    Insert = 4,
}

/// Root IR node for Vapor mode
#[derive(Debug)]
pub struct RootIRNode<'a> {
    pub node: RootNode<'a>,
    pub source: &'a str,
    pub template: FxHashMap<String, Namespace>,
    pub template_index_map: FxHashMap<String, usize>,
    pub root_template_indexes: Vec<'a, usize>,
    pub component: Vec<'a, &'a str>,
    pub directive: Vec<'a, &'a str>,
    pub block: BlockIRNode<'a>,
    pub has_template_ref: bool,
    pub has_deferred_v_show: bool,
    /// Template strings for static parts, frozen into the arena (P1-10).
    pub templates: Vec<'a, &'a str>,
    /// Parsed namespace of each template's root, index-parallel to `templates`.
    /// `template()` parses a non-HTML template inside a wrapper of that
    /// namespace, so an SVG `<g>` split into its own template stays SVG.
    pub template_namespaces: Vec<'a, Namespace>,
    /// Mapping from element ID to template index
    pub element_template_map: FxHashMap<usize, usize>,
    /// Element IDs that are standalone text nodes (interpolations with their own template)
    pub standalone_text_elements: FxHashSet<usize>,
}

/// Block IR node - unit of reactive computation
#[derive(Debug)]
pub struct BlockIRNode<'a> {
    pub node: Option<TemplateChildNode<'a>>,
    pub dynamic: IRDynamicInfo<'a>,
    pub temp_id: usize,
    pub effect: Vec<'a, IREffect<'a>>,
    pub operation: Vec<'a, OperationNode<'a>>,
    pub returns: Vec<'a, usize>,
}

impl<'a> BlockIRNode<'a> {
    pub fn new(allocator: &'a Allocator) -> Self {
        Self {
            node: None,
            dynamic: IRDynamicInfo::new(allocator),
            temp_id: 0,
            effect: Vec::new_in(&allocator),
            operation: Vec::new_in(&allocator),
            returns: Vec::new_in(&allocator),
        }
    }
}

/// Dynamic info for IR nodes
#[derive(Debug)]
pub struct IRDynamicInfo<'a> {
    pub flags: u8,
    pub children: Vec<'a, IRDynamicInfo<'a>>,
    pub id: Option<usize>,
}

/// IR effect
#[derive(Debug)]
pub struct IREffect<'a> {
    pub operations: Vec<'a, OperationNode<'a>>,
}

/// All operation node variants
#[derive(Debug)]
pub enum OperationNode<'a> {
    SetProp(SetPropIRNode<'a>),
    SetDynamicProps(SetDynamicPropsIRNode<'a>),
    SetMergedProps(SetMergedPropsIRNode<'a>),
    SetText(SetTextIRNode<'a>),
    /// JSX intrinsic children normalize DOM blocks; template text stays SetText.
    SetJsxChildren(SetJsxChildrenIRNode<'a>),
    SetEvent(SetEventIRNode<'a>),
    SetHtml(SetHtmlIRNode<'a>),
    SetTemplateRef(SetTemplateRefIRNode<'a>),
    InsertNode(InsertNodeIRNode<'a>),
    PrependNode(PrependNodeIRNode<'a>),
    Directive(DirectiveIRNode<'a>),
    If(Box<'a, IfIRNode<'a>>),
    For(Box<'a, ForIRNode<'a>>),
    Key(Box<'a, KeyIRNode<'a>>),
    CreateComponent(CreateComponentIRNode<'a>),
    SlotOutlet(SlotOutletIRNode<'a>),
    GetTextChild(GetTextChildIRNode),
    ChildRef(ChildRefIRNode),
    NextRef(NextRefIRNode),
}

/// Set prop operation with the element's inherited namespace.
#[derive(Debug)]
pub struct SetPropIRNode<'a> {
    pub element: usize,
    pub prop: IRProp<'a>,
    pub tag: &'a str,
    pub namespace: Namespace,
    /// `.camel` modifier was used
    pub camel: bool,
    /// `.prop` modifier was used
    pub prop_modifier: bool,
}

/// Set dynamic props operation
#[derive(Debug)]
pub struct SetDynamicPropsIRNode<'a> {
    pub element: usize,
    pub props: Vec<'a, Box<'a, SimpleExpressionNode<'a>>>,
    pub is_event: bool,
    /// The element's namespace: SVG props are always attributes.
    pub namespace: Namespace,
}

/// `setDynamicProps` over upstream's ordered sources for an element with a
/// `v-bind` object: the object, and literal groups of the props around it.
#[derive(Debug)]
pub struct SetMergedPropsIRNode<'a> {
    pub element: usize,
    pub sources: Vec<'a, MergedPropsSource<'a>>,
    /// The element's namespace: SVG props are always attributes.
    pub namespace: Namespace,
}

/// One `setDynamicProps` source.
#[derive(Debug)]
pub enum MergedPropsSource<'a> {
    Object(Box<'a, SimpleExpressionNode<'a>>),
    /// `key: value` entries; a `class`/`style` with several values merges.
    Group(Vec<'a, IRProp<'a>>),
}

/// Set text operation
#[derive(Debug)]
pub struct SetTextIRNode<'a> {
    pub element: usize,
    pub is_element: bool,
    pub values: Vec<'a, Box<'a, SimpleExpressionNode<'a>>>,
}

/// A JSX child run owns its anchor and one reactive normalization scope.
#[derive(Debug)]
pub struct SetJsxChildrenIRNode<'a> {
    pub text: SetTextIRNode<'a>,
    pub once: bool,
    /// The run is a block's own output, not an element's child: the block
    /// returns the nodes it renders in place of the anchor.
    pub returned: bool,
}

/// Set event operation
#[derive(Debug)]
pub struct SetEventIRNode<'a> {
    pub element: usize,
    pub key: Box<'a, SimpleExpressionNode<'a>>,
    pub value: Option<Box<'a, SimpleExpressionNode<'a>>>,
    pub modifiers: EventModifiers<'a>,
    pub delegate: bool,
    pub effect: bool,
}

/// Event modifiers
#[derive(Debug)]
pub struct EventModifiers<'a> {
    pub keys: Vec<'a, &'a str>,
    pub non_keys: Vec<'a, &'a str>,
    pub options: EventOptions,
}

/// Event options
#[derive(Debug, Default)]
pub struct EventOptions {
    pub capture: bool,
    pub once: bool,
    pub passive: bool,
}

/// Set HTML operation
#[derive(Debug)]
pub struct SetHtmlIRNode<'a> {
    pub element: usize,
    pub value: Box<'a, SimpleExpressionNode<'a>>,
}

/// Set template ref operation
#[derive(Debug)]
pub struct SetTemplateRefIRNode<'a> {
    pub element: usize,
    pub value: Box<'a, SimpleExpressionNode<'a>>,
    pub ref_for: bool,
}

/// Insert node operation
#[derive(Debug)]
pub struct InsertNodeIRNode<'a> {
    pub elements: Vec<'a, usize>,
    pub parent: usize,
    pub anchor: Option<usize>,
}

/// Where a block that needs insertion (component, slot outlet, `v-if`,
/// `v-for`) lands in its parent, in the Vue 3.6 `setInsertionState` model.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum InsertionAnchor {
    /// Insert before this template placeholder (`<!---->`). Emitted only when
    /// a template-rendered sibling follows the block, as upstream does; during
    /// hydration the placeholder's unit is the block's hydration target.
    Node(usize),
    /// Append to the parent. The value is the hydration start unit: the number
    /// of logical units (text runs, elements, blocks) before the block, which
    /// codegen omits when it is zero.
    Index(usize),
}

/// Prepend node operation
#[derive(Debug)]
pub struct PrependNodeIRNode<'a> {
    pub elements: Vec<'a, usize>,
    pub parent: usize,
}

/// Directive operation
#[derive(Debug)]
pub struct DirectiveIRNode<'a> {
    pub element: usize,
    pub dir: Box<'a, vize_atelier_core::DirectiveNode<'a>>,
    pub name: &'a str,
    pub builtin: bool,
    /// Element tag name (for v-model type detection)
    pub tag: &'a str,
    /// Input type attribute (for v-model checkbox/radio detection)
    pub input_type: &'a str,
}

/// Component kind for code generation
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ComponentKind {
    /// Regular user component: resolveComponent + createComponentWithFallback
    Regular,
    /// Teleport: VaporTeleport + createComponent
    Teleport,
    /// KeepAlive: VaporKeepAlive + createComponent
    KeepAlive,
    /// Suspense: renderer primitive + createComponent, using ordinary Vapor slots
    Suspense,
    /// Transition: published VaporTransition.
    Transition,
    /// TransitionGroup: published VaporTransitionGroup.
    TransitionGroup,
    /// Dynamic component: createDynamicComponent
    Dynamic,
    /// A native element that HTML template parsing cannot create in its namespace.
    PlainElement(Namespace),
}

impl ComponentKind {
    /// The built-in a tag names, accepting the PascalCase and kebab-case
    /// spellings Vue resolves (`<transition>` is `<Transition>`).
    pub fn builtin(tag: &str) -> Option<Self> {
        Some(match tag {
            "Teleport" | "teleport" => Self::Teleport,
            "KeepAlive" | "keep-alive" => Self::KeepAlive,
            "Suspense" | "suspense" => Self::Suspense,
            "Transition" | "transition" => Self::Transition,
            "TransitionGroup" | "transition-group" => Self::TransitionGroup,
            _ => return None,
        })
    }
}

/// Create component operation
#[derive(Debug)]
pub struct CreateComponentIRNode<'a> {
    pub id: usize,
    pub tag: &'a str,
    pub props: Vec<'a, IRProp<'a>>,
    pub slots: Vec<'a, IRSlot<'a>>,
    pub asset: bool,
    pub once: bool,
    pub dynamic_slots: bool,
    /// Component kind for built-in / dynamic handling
    pub kind: ComponentKind,
    /// Component value expression. A proved immutable JSX value is Regular
    /// with asset:false; otherwise `:is` uses ComponentKind::Dynamic.
    pub is_expr: Option<Box<'a, SimpleExpressionNode<'a>>>,
    /// v-show expression to apply after component creation
    pub v_show: Option<Box<'a, SimpleExpressionNode<'a>>>,
    pub parent: Option<usize>,
    pub anchor: Option<InsertionAnchor>,
}

/// Slot outlet operation
#[derive(Debug)]
pub struct SlotOutletIRNode<'a> {
    /// Runtime forwarding and shared-fallback boundary flags, derived from slot roots.
    pub flags: u8,
    pub id: usize,
    pub name: Box<'a, SimpleExpressionNode<'a>>,
    pub props: Vec<'a, IRProp<'a>>,
    /// Boxed so the outlet does not set the size of every `OperationNode`.
    pub fallback: Option<Box<'a, BlockIRNode<'a>>>,
    /// Parent element the outlet is inserted into, when it is not a block root.
    pub parent: Option<usize>,
    /// Insertion position within `parent`.
    pub anchor: Option<InsertionAnchor>,
}

/// Get text child operation
#[derive(Debug)]
pub struct GetTextChildIRNode {
    pub parent: usize,
}

/// Child reference operation (_child helper)
#[derive(Debug)]
pub struct ChildRefIRNode {
    pub child_id: usize,
    pub parent_id: usize,
    pub offset: usize,
}

/// Next sibling reference operation (`_next` / `_nthChild` helper).
///
/// `offset` is how many rendered siblings separate this node from `prev_id`.
/// A jump of two or more becomes `_nthChild(parent, index)` because `next`
/// advances one sibling. For a single step, Vue 3.6.0-rc.9 expects
/// `next(node, isText?)`; element targets must not pass the old absolute index
/// as that argument (#6727). The generator still tracks the parent and index
/// for `_nthChild` lookups by walking back to the anchoring `ChildRef`.
///
/// The short-lived `parent_id` and `index` fields from #3337 are gone again:
/// this struct is externally constructible, so generation-only state belongs in
/// the crate-private `GenerateContext` rather than on the public shape.
#[derive(Debug)]
pub struct NextRefIRNode {
    pub child_id: usize,
    pub prev_id: usize,
    pub offset: usize,
}
