import { defineComponent as _defineComponent, createElementVNode as _createElementVNode, createVNode as _createVNode, Fragment as _Fragment, renderList as _renderList } from "vue";
export const EmptyConsumers = /* @__PURE__ */ _defineComponent(function EmptyConsumers(__props) {
	return (_ctx, _cache) => {
  return (_createElementVNode("main", null, [
    (__props.rows).length !== 0
      ? (_createElementVNode(_Fragment, { key: 0 }, _renderList(__props.rows, (row) => {
        return (_createElementVNode("p", { key: row.id }, [
          row.text
        ]))
      }), 128 /* KEYED_FRAGMENT */))
      : (_createElementVNode("section", {
        key: 1,
        title: __props.label
      }, [
        (_createElementVNode("svg", null, [
          _createElementVNode("title", null, [
            __props.label
          ]),
          _cache[0] || (_cache[0] = _createElementVNode("circle", {
            cx: "1",
            cy: "2",
            r: "3"
          }, null, -1 /* CACHED */))
        ])),
        _createVNode(Badge, { text: __props.label }, null, 8 /* PROPS */, ["text"]),
        _createElementVNode("p", null, [
          __props.label.length
        ])
      ], 8 /* PROPS */, ["title"])),
    _createElementVNode("aside", { title: __props.label }, [
      __props.label
    ], 8 /* PROPS */, ["title"])
  ]))
};
}, { props: ["rows", "label"] });

const Badge = /* @__PURE__ */ _defineComponent(function Badge(__props) {
	return (_ctx, _cache) => {
  return (_createElementVNode("b", null, [
    __props.text
  ]))
};
}, { props: ["text"] });
