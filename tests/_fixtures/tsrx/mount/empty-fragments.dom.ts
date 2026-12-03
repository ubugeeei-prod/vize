import { defineComponent as _defineComponent, createElementVNode as _createElementVNode, createVNode as _createVNode, Fragment as _Fragment, createCommentVNode as _createCommentVNode, createTextVNode as _createTextVNode, renderList as _renderList } from "vue";
export const EmptyFragments = /* @__PURE__ */ _defineComponent(function EmptyFragments(__props) {
	return (_ctx, _cache) => {
  return (_createElementVNode("main", null, [
    (__props.items).length !== 0
      ? (_createElementVNode(_Fragment, { key: 0 }, _renderList(__props.items, (item) => {
        return (_createElementVNode("p", { key: item }, [
          item
        ]))
      }), 128 /* KEYED_FRAGMENT */))
      : (_createElementVNode(_Fragment, { key: 1 }, [
        _createElementVNode("p", { class: "empty" }, [
          __props.label
        ]),
        _createElementVNode("span", null, [
          __props.label.length
        ])
      ], 64 /* STABLE_FRAGMENT */)),
    _createElementVNode("aside", null, [
      __props.label
    ])
  ]))
};
}, { props: ["items", "label"] });

export const EmptyComponents = /* @__PURE__ */ _defineComponent(function EmptyComponents(__props) {
	return (_ctx, _cache) => {
  return (_createElementVNode("main", null, [
    (__props.items).length !== 0
      ? (_createElementVNode(_Fragment, { key: 0 }, _renderList(__props.items, (item) => {
        return (_createElementVNode("p", { key: item }, [
          item
        ]))
      }), 128 /* KEYED_FRAGMENT */))
      : (_createElementVNode(_Fragment, { key: 1 }, [
        _createVNode(Badge, { text: __props.label }, null, 8 /* PROPS */, ["text"]),
        _createVNode(Badge, { text: "waiting" })
      ], 64 /* STABLE_FRAGMENT */)),
    _createElementVNode("aside", null, [
      __props.label
    ])
  ]))
};
}, { props: ["items", "label"] });

const Badge = /* @__PURE__ */ _defineComponent(function Badge(__props) {
	return (_ctx, _cache) => {
  return (_createElementVNode("b", null, [
    __props.text
  ]))
};
}, { props: ["text"] });

export const EmptyConditional = /* @__PURE__ */ _defineComponent(function EmptyConditional(__props) {
	return (_ctx, _cache) => {
  return (_createElementVNode("main", null, [
    (__props.items).length !== 0
      ? (_createElementVNode(_Fragment, { key: 0 }, _renderList(__props.items, (item) => {
        return (_createElementVNode("p", { key: item }, [
          item
        ]))
      }), 128 /* KEYED_FRAGMENT */))
      : (_createElementVNode(_Fragment, { key: 1 }, [
        (__props.alternate)
          ? (_createElementVNode("p", { key: 2 }, [
            __props.label
          ]))
          : (_createElementVNode("b", { key: 3 }, [
            __props.label
          ]))
      ], 64 /* STABLE_FRAGMENT */))
  ]))
};
}, { props: ["items", "alternate", "label"] });

export const EmptyText = /* @__PURE__ */ _defineComponent(function EmptyText(__props) {
	return (_ctx, _cache) => {
  return (_createElementVNode("main", null, [
    (__props.items).length !== 0
      ? (_createElementVNode(_Fragment, { key: 0 }, _renderList(__props.items, (item) => {
        return (_createElementVNode("p", { key: item }, [
          item
        ]))
      }), 128 /* KEYED_FRAGMENT */))
      : (_createElementVNode(_Fragment, { key: 1 }, [
        _createTextVNode("waiting: "),
        __props.label
      ], 64 /* STABLE_FRAGMENT */))
  ]))
};
}, { props: ["items", "label"] });
