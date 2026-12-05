import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';

/** Execute only the actual public native/CLI output, without changing one code byte. */
export async function observe(ctx, label, code, inputs) {
  const file = ctx.write('runtime/' + label + '.mjs', code);
  const component = (await import(pathToFileURL(file).href)).default;
  assert(component && typeof component.setup === 'function');
  const vue = ctx.require('vue');
  const renderer = ctx.require('@vue/server-renderer');
  const props = vue.reactive({...inputs[0]});
  const state = component.setup(props, {expose() {}});
  const originalSetupCalls = 1;
  let wrapper;
  if (typeof state === 'function') {
    wrapper = {render: () => state({}, [])};
  } else {
    assert(state && typeof component.ssrRender === 'function');
    wrapper = {
      ssrRender(context, push, parent, attrs) {
        component.ssrRender(context, push, parent, attrs, props, state, {}, {});
      },
    };
  }
  const html = [await renderer.renderToString(vue.createSSRApp(wrapper))];
  for (const key of Object.keys(props)) if (!Object.hasOwn(inputs[1], key)) delete props[key];
  Object.assign(props, inputs[1]);
  html.push(await renderer.renderToString(vue.createSSRApp(wrapper)));
  ctx.json('runtime/' + label, {originalSetupCalls, inputs, html});
  return html;
}
