import type { ArtFileInfo } from "../types/index.js";
import type { MuseaVueVersion } from "../types/plugin.js";
import type { ResolvedMuseaToolbarControl } from "../toolbar.js";
import { generatePreviewGlobals } from "./globals.js";
import { MUSEA_ADDONS_INIT_CODE, MUSEA_PLAY_INIT_CODE } from "./addons.js";
import { MUSEA_PLAY_RUNTIME_CODE } from "./play.js";

export { generatePreviewHtml } from "./html.js";

export function generatePreviewModule(
  art: ArtFileInfo,
  variantComponentName: string,
  variantName: string,
  cssImports: string[] = [],
  previewSetup: string | null = null,
  vueVersion: MuseaVueVersion = 3,
  toolbar: ResolvedMuseaToolbarControl[] = [],
): string {
  const artModuleId = `virtual:musea-art:${art.path}`;
  const artModuleIdLiteral = JSON.stringify(artModuleId);
  const variantNameLiteral = JSON.stringify(variantName);
  const variantComponentNameLiteral = JSON.stringify(variantComponentName);
  const cssImportStatements = cssImports
    .map((cssPath) => `import ${JSON.stringify(cssPath)};`)
    .join("\n");
  const setupImport = previewSetup
    ? `import __museaPreviewSetup from ${JSON.stringify(previewSetup)};`
    : "";
  const globals = toolbar.length > 0;
  const setupCall = previewSetup
    ? `await __museaPreviewSetup(app${globals ? ", { globals: __museaGlobals }" : ""});`
    : "";
  const actionEvents = JSON.stringify(art.metadata.actionEvents ?? []);
  const hasPlay = Boolean(art.variants?.find((variant) => variant.name === variantName)?.play);
  const playRuntime = hasPlay ? MUSEA_PLAY_RUNTIME_CODE + MUSEA_PLAY_INIT_CODE : "";
  const playInit = hasPlay ? `\n    __museaInitPlay(container, ${variantNameLiteral});` : "";
  const legacyVue = isLegacyVueVersion(vueVersion);
  const vueImport = legacyVue
    ? `import Vue, { reactive, shallowRef${globals ? ", ref as __museaCreateGlobalsRef" : ""} } from 'vue';`
    : `import { createApp, reactive, shallowRef, h${globals ? ", ref as __museaCreateGlobalsRef" : ""} } from 'vue';`;
  const destroyCurrentApp = legacyVue ? "currentApp.$destroy();" : "currentApp.unmount();";
  const mountInitialApp = legacyVue
    ? "const app = new Vue({ render: (h) => h(VariantComponent) });"
    : "const app = createApp(VariantComponent);";
  const mountCurrentApp = legacyVue
    ? "mountVue2App(app);"
    : "app.mount(container);\n    currentApp = app;";
  const mountHelper = legacyVue ? vue2MountHelperSnippet() : "";
  const remountApp = legacyVue ? vue2RemountAppSnippet() : vue3RemountAppSnippet();

  return `
${cssImportStatements}
${setupImport}
${vueImport}
import * as artModule from ${artModuleIdLiteral};

const container = document.getElementById('app');

${playRuntime}${MUSEA_ADDONS_INIT_CODE}${generatePreviewGlobals(toolbar)}

let currentApp = null;
// Replace raw JSON snapshots so every literal prop name stays an own key.
const propsOverride = shallowRef({});
const attrsOverride = shallowRef({});
let propsRequestId = null;
let propsFeedbackRequestId = null;
const slotsOverride = reactive({ default: '' });

function __museaReportExcludedProps(input, rendered, attrs = {}, renderedAttrs = {}) {
  if (propsRequestId === null || propsFeedbackRequestId === propsRequestId) return;
  propsFeedbackRequestId = propsRequestId;
  const appliedNames = new Set([...Object.keys(rendered), ...Object.keys(renderedAttrs)]);
  const inputNames = new Set([...Object.keys(input), ...Object.keys(attrs)]);
  const names = [...inputNames].filter((name) => !appliedNames.has(name));
  window.parent.postMessage({
    type: 'musea:props-excluded',
    payload: { requestId: propsRequestId, names },
  }, window.location.origin);
}

function renderError(title, error) {
  container.textContent = '';
  const root = document.createElement('div');
  root.className = 'musea-error';

  const titleEl = document.createElement('div');
  titleEl.className = 'musea-error-title';
  titleEl.textContent = title;
  root.appendChild(titleEl);

  const messageEl = document.createElement('div');
  messageEl.textContent = error instanceof Error ? error.message : String(error);
  root.appendChild(messageEl);

  const stack = error instanceof Error ? error.stack : '';
  if (stack) {
    const stackEl = document.createElement('pre');
    stackEl.textContent = stack;
    root.appendChild(stackEl);
  }

  container.appendChild(root);
}

${mountHelper}
${RENDERED_PROPS_SNIPPET}
window.__museaSetProps = (props, attrs = {}, requestId) => {
  propsOverride.value = { ...props };
  attrsOverride.value = { ...attrs };
  propsRequestId = Number.isSafeInteger(requestId) && requestId > 0 ? requestId : null;
};

window.__museaSetSlots = (slots) => {
  for (const key of Object.keys(slotsOverride)) {
    delete slotsOverride[key];
  }
  Object.assign(slotsOverride, slots);
};

async function mount() {
  try {
    // Get the specific variant component
    const VariantComponent = artModule[${variantComponentNameLiteral}];
    const RawComponent = artModule.__component__;

    if (!VariantComponent) {
      throw new Error('Variant component ' + ${variantComponentNameLiteral} + ' not found in art module');
    }

    // Create and mount the app
    ${mountInitialApp}
    ${setupCall}
    container.innerHTML = '';
    container.className = 'musea-variant';
    ${mountCurrentApp}

    console.log('[musea-preview] Mounted variant:', ${variantNameLiteral});
    __museaInitAddons(container, ${variantNameLiteral}, ${actionEvents});${playInit}

    // Override set-props to remount with raw component + props
    const TargetComponent = RawComponent || VariantComponent;
    window.__museaSetProps = (props, attrs = {}, requestId) => {
      propsOverride.value = { ...props };
      attrsOverride.value = { ...attrs };
      propsRequestId = Number.isSafeInteger(requestId) && requestId > 0 ? requestId : null;
      remountWithProps(TargetComponent);
    };
    window.__museaSetSlots = (slots) => {
      for (const key of Object.keys(slotsOverride)) {
        delete slotsOverride[key];
      }
      Object.assign(slotsOverride, slots);
      remountWithProps(TargetComponent);
    };
  } catch (error) {
    console.error('[musea-preview] Failed to mount:', error);
    renderError('Failed to render component', error);
  }
}

async function remountWithProps(Component) {
  if (currentApp) {
    ${destroyCurrentApp}
  }
  ${remountApp}
  ${setupCall}
  container.innerHTML = '';
  ${mountCurrentApp}
}

mount();
`;
}

/**
 * Declared props are delivered to the component. Any other key lands on its root
 * element, where Vue reads a leading "." or "^" as a forced DOM property or
 * attribute, so those keep identifier and kebab-case names only.
 */
const RENDERED_PROPS_SNIPPET = `
function __museaDeclaredProps(component, declared = new Set()) {
  const options = typeof component === 'function'
    ? component.options || component.__vccOpts || component
    : component;
  if (!options) return declared;
  for (const name of Array.isArray(options.props) ? options.props : Object.keys(options.props || {})) {
    declared.add(__museaCamelize(name));
  }
  for (const mixin of options.mixins || []) __museaDeclaredProps(mixin, declared);
  return __museaDeclaredProps(options.extends, declared);
}

function __museaCamelize(name) {
  return String(name).replace(/-(\\w)/g, (_, letter) => letter.toUpperCase());
}

function __museaRenderedProps(component, record) {
  const declared = __museaDeclaredProps(component);
  return Object.fromEntries(Object.entries(record).filter(([name]) =>
    declared.has(__museaCamelize(name)) ||
    (/^[\\p{ID_Start}$_][\\p{ID_Continue}$-]*$/u.test(name) &&
      !/^on/i.test(name) &&
      !/^(innerHTML|outerHTML|srcdoc)$/i.test(name))
  ));
}
`;

function isLegacyVueVersion(version: MuseaVueVersion | undefined): boolean {
  return (
    version === 0.11 || version === 1 || version === 2 || version === "2.7" || version === "legacy"
  );
}

function vue2MountHelperSnippet(): string {
  return `function mountVue2App(app) {
  container.innerHTML = '';
  const mountPoint = document.createElement('div');
  container.appendChild(mountPoint);
  app.$mount(mountPoint);
  currentApp = app;
}`;
}

function vue2RemountAppSnippet(): string {
  return `const app = new Vue({
    render(h) {
      const slotFns = {};
      const children = [];
      for (const [name, content] of Object.entries(slotsOverride)) {
        if (!content) continue;
        const slot = () => [h('span', String(content))];
        slotFns[name] = slot;
        if (name === 'default') children.push(...slot());
      }
      const input = propsOverride.value;
      const attrs = attrsOverride.value;
      const rendered = __museaRenderedProps(Component, input);
      const renderedAttrs = __museaRenderedProps(Component, attrs);
      __museaReportExcludedProps(input, rendered, attrs, renderedAttrs);
      return h(Component, { props: rendered, attrs: renderedAttrs, scopedSlots: slotFns }, children);
    }
  });`;
}

function vue3RemountAppSnippet(): string {
  return `const app = createApp({
    setup() {
      return () => {
        const slotFns = {};
        for (const [name, content] of Object.entries(slotsOverride)) {
          if (content) slotFns[name] = () => h('span', String(content));
        }
        const input = { ...attrsOverride.value, ...propsOverride.value };
        const rendered = __museaRenderedProps(Component, input);
        __museaReportExcludedProps(input, rendered);
        return h(Component, rendered, slotFns);
      };
    }
  });`;
}

export function generatePreviewModuleWithProps(
  art: ArtFileInfo,
  variantComponentName: string,
  variantName: string,
  propsOverride: Record<string, unknown>,
  cssImports: string[] = [],
  previewSetup: string | null = null,
  vueVersion: MuseaVueVersion = 3,
  toolbar: ResolvedMuseaToolbarControl[] = [],
): string {
  const artModuleId = `virtual:musea-art:${art.path}`;
  const artModuleIdLiteral = JSON.stringify(artModuleId);
  const variantNameLiteral = JSON.stringify(variantName);
  const variantComponentNameLiteral = JSON.stringify(variantComponentName);
  const propsJson = JSON.stringify(propsOverride);
  const cssImportStatements = cssImports
    .map((cssPath) => `import ${JSON.stringify(cssPath)};`)
    .join("\n");
  const setupImport = previewSetup
    ? `import __museaPreviewSetup from ${JSON.stringify(previewSetup)};`
    : "";
  const globals = toolbar.length > 0;
  const setupCall = previewSetup
    ? `await __museaPreviewSetup(app${globals ? ", { globals: __museaGlobals }" : ""});`
    : "";
  const actionEvents = JSON.stringify(art.metadata.actionEvents ?? []);
  const hasPlay = Boolean(art.variants?.find((variant) => variant.name === variantName)?.play);
  const playRuntime = hasPlay ? MUSEA_PLAY_RUNTIME_CODE + MUSEA_PLAY_INIT_CODE : "";
  const playInit = hasPlay ? `\n    __museaInitPlay(container, ${variantNameLiteral});` : "";
  const legacyVue = isLegacyVueVersion(vueVersion);
  const vueImport = legacyVue
    ? `import Vue${globals ? ", { ref as __museaCreateGlobalsRef }" : ""} from 'vue';`
    : `import { createApp, h${globals ? ", ref as __museaCreateGlobalsRef" : ""} } from 'vue';`;
  const wrappedComponent = legacyVue
    ? `const WrappedComponent = {
      render(h) {
        return h(VariantComponent, { props: propsOverride });
      }
    };`
    : `const WrappedComponent = {
      render() {
        return h(VariantComponent, propsOverride);
      }
    };`;
  const appCreate = legacyVue
    ? "const app = new Vue(WrappedComponent);"
    : "const app = createApp(WrappedComponent);";
  const appMount = legacyVue
    ? "const mountPoint = document.createElement('div');\n    container.appendChild(mountPoint);\n    app.$mount(mountPoint);"
    : "app.mount(container);";

  return `
${cssImportStatements}
${setupImport}
${vueImport}
import * as artModule from ${artModuleIdLiteral};

const container = document.getElementById('app');
const propsOverride = JSON.parse(${JSON.stringify(propsJson)});

${playRuntime}${MUSEA_ADDONS_INIT_CODE}${generatePreviewGlobals(toolbar)}

function renderError(title, error) {
  container.textContent = '';
  const root = document.createElement('div');
  root.className = 'musea-error';

  const titleEl = document.createElement('div');
  titleEl.className = 'musea-error-title';
  titleEl.textContent = title;
  root.appendChild(titleEl);

  const messageEl = document.createElement('div');
  messageEl.textContent = error instanceof Error ? error.message : String(error);
  root.appendChild(messageEl);

  container.appendChild(root);
}

async function mount() {
  try {
    const VariantComponent = artModule[${variantComponentNameLiteral}];
    if (!VariantComponent) {
      throw new Error('Variant component ' + ${variantComponentNameLiteral} + ' not found');
    }

    ${wrappedComponent}

    ${appCreate}
    ${setupCall}
    container.innerHTML = '';
    container.className = 'musea-variant';
    ${appMount}
    console.log('[musea-preview] Mounted variant with props override:', ${variantNameLiteral});
    __museaInitAddons(container, ${variantNameLiteral}, ${actionEvents});${playInit}
  } catch (error) {
    console.error('[musea-preview] Failed to mount:', error);
    renderError('Failed to render', error);
  }
}

mount();
`;
}
