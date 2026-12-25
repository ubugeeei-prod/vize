/** Certify the finite JSX-witness constructor and generic context transitions. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { certifiedTransition } from "./canonical-helper-transition.ts";
import { beforeConstructorNoInferReturn } from "./constructor-noinfer-return-transition.ts";
import { readHistoricalConstructorSource } from "./component-constructor-export-transition.ts";

const constructorSources = [
  [
    "../../../../crates/vize_canon/src/virtual_ts/generator/component_constructors.rs",
    11021,
    "e0cfed345e8b961f56738eb2a2ed54fa6712d7dc218ffeb35a425cf6f973aeed",
  ],
  [
    "../../../../crates/vize_canon/src/virtual_ts/generator/component_constructors/emission.rs",
    6061,
    "a1af302ef9618d480ca56966d845ede4fdf5af5d0b569616f887ef4ca14e4d0a",
  ],
  [
    "../../../../crates/vize_canon/src/virtual_ts/generator/component_constructors/generic_function.rs",
    2849,
    "8a1efd07936035204b2f557b9d86cd55f0926c80e60f55e1d49eb44e1a48cdd1",
  ],
] as const;
for (const [file, bytes, sha256] of constructorSources) {
  const source = Buffer.from(
    beforeConstructorNoInferReturn(
      file.replace("../../../../", ""),
      readHistoricalConstructorSource(file),
    ),
  );
  assert.equal(source.length, bytes, `certified component constructor producer size: ${file}`);
  assert.equal(
    createHash("sha256").update(source).digest("hex"),
    sha256,
    `certified component constructor producer source: ${file}`,
  );
}

export const previousGenericComponentContext = `type $GenericComponent = <T extends { id: number; label: string } = { id: number; label: string }>(props: $GenericContext<T>['props'], ctx?: Pick<$GenericContext<T>, 'attrs' | 'emit' | 'slots'> | { attrs: any; emit: (...args: any[]) => any; slots: any }, expose?: $GenericContext<T>['expose']) => import('vue').VNode & { __ctx?: $GenericContext<T> };\n`;
export const currentGenericComponentContext = `type $GenericComponent = <T extends { id: number; label: string } = { id: number; label: string }>(props: $GenericContext<T>['props'], ctx?: Pick<$GenericContext<T>, 'attrs' | 'emit' | 'slots'> | { attrs: any }, expose?: $GenericContext<T>['expose']) => import('vue').VNode & { __ctx?: $GenericContext<T> };\n`;
const previousGenericComponentFallback =
  " | { attrs: any; emit: (...args: any[]) => any; slots: any }";
const currentGenericComponentFallback = " | { attrs: any }";

export function certifyGenericComponentContextTransition(before: Buffer, after: Buffer) {
  const transition = certifiedTransition(
    before,
    after,
    previousGenericComponentContext,
    currentGenericComponentContext,
    "generic component public context",
  );
  if (!transition) return;
  const start = previousGenericComponentContext.indexOf(previousGenericComponentFallback);
  assert.ok(start > 0, "generic component context replacement boundary");
  assert.equal(
    previousGenericComponentContext.slice(0, start) +
      currentGenericComponentFallback +
      previousGenericComponentContext.slice(start + previousGenericComponentFallback.length),
    currentGenericComponentContext,
    "generic component context must be one exact replacement",
  );
  const absoluteStart =
    transition.start + Buffer.byteLength(previousGenericComponentContext.slice(0, start));
  return {
    start: absoluteStart,
    end: absoluteStart + Buffer.byteLength(previousGenericComponentFallback),
    replacement: Buffer.from(currentGenericComponentFallback),
    label: transition.label,
  };
}

export const componentConstructorTransitions = [
  {
    previous: `type $ComponentConstructor = new <$AuthoredProps = unknown>(props?: $AuthoredProps & $ComponentInput<Props, __EmitProps<Emits>, $AuthoredProps>, ...args: any[]) => $UsePublicInstance<$AuthoredProps> extends true ? $ComponentInstance : $ReplaceComponentProps<{
  $props: Props & __EmitProps<Emits>;
  readonly __vizeRawProps?: Props;
  $emit: $PublicEmit<Emits>;
  $slots: $PublicSlots<$Slots>;
}, $AuthoredKeyWitness<$AuthoredProps> & $ComponentInputProps<Props, __EmitProps<Emits>> & $ComponentInputGuard<Props, __EmitProps<Emits>, $AuthoredProps>> & $ComponentPublicBase & $ShallowUnwrapRef<Exposed>;
`,
    current: `type $ComponentConstructor = new <$AuthoredProps = unknown, $JsxProps = unknown>(props?: $AuthoredProps & $ComponentInput<Props, __EmitProps<Emits>, $AuthoredProps>, ...args: any[]) => $ComponentInstanceFor<$ComponentInstance, Props, __EmitProps<Emits>, $AuthoredProps, $JsxProps>;
`,
  },
  {
    previous: `type $ComponentConstructor = new <$AuthoredProps = unknown>(props?: $AuthoredProps & $ComponentInput<Props, {}, $AuthoredProps>, ...args: any[]) => $UsePublicInstance<$AuthoredProps> extends true ? $ComponentInstance : $ReplaceComponentProps<{
  $props: Props;
  readonly __vizeRawProps?: Props;
  $emit: $PublicEmit<Emits>;
  $slots: $PublicSlots<$Slots>;
}, $AuthoredKeyWitness<$AuthoredProps> & $ComponentInputProps<Props, {}> & $ComponentInputGuard<Props, {}, $AuthoredProps>> & $ComponentPublicBase;
`,
    current: `type $ComponentConstructor = new <$AuthoredProps = unknown, $JsxProps = unknown>(props?: $AuthoredProps & $ComponentInput<Props, {}, $AuthoredProps>, ...args: any[]) => $ComponentInstanceFor<$ComponentInstance, Props, {}, $AuthoredProps, $JsxProps>;
`,
  },
  {
    previous: `type $ComponentConstructor = new <$AuthoredProps = unknown>(props?: $AuthoredProps & $ComponentInput<Props, __EmitProps<Emits>, $AuthoredProps>, ...args: any[]) => $UsePublicInstance<$AuthoredProps> extends true ? $ComponentInstance : $ReplaceComponentProps<{
  $props: Props & __EmitProps<Emits>;
  readonly __vizeRawProps?: Props;
  $emit: $PublicEmit<Emits>;
  $slots: $PublicSlots<$Slots>;
}, $AuthoredKeyWitness<$AuthoredProps> & $ComponentInputProps<Props, __EmitProps<Emits>> & $ComponentInputGuard<Props, __EmitProps<Emits>, $AuthoredProps>> & $ComponentPublicBase;
`,
    current: `type $ComponentConstructor = new <$AuthoredProps = unknown, $JsxProps = unknown>(props?: $AuthoredProps & $ComponentInput<Props, __EmitProps<Emits>, $AuthoredProps>, ...args: any[]) => $ComponentInstanceFor<$ComponentInstance, Props, __EmitProps<Emits>, $AuthoredProps, $JsxProps>;
`,
  },
  {
    previous: `type $ComponentConstructor = new <$AuthoredProps = unknown, $JsxProps = unknown>(props?: $AuthoredProps & $ComponentInput<Props, __EmitProps<Emits>, $AuthoredProps>, ...args: any[]) => $ComponentInstanceFor<{
  $props: Props & __EmitProps<Emits>;
  readonly __vizeRawProps?: Props;
  $emit: $PublicEmit<Emits>;
  $slots: $PublicSlots<$Slots>;
}, Props, __EmitProps<Emits>, $AuthoredProps, $JsxProps> & $ComponentPublicBase & $ShallowUnwrapRef<Exposed>;
`,
    current: `type $ComponentInstance = {
  $props: Props & __EmitProps<Emits>;
  readonly __vizeRawProps?: Props;
  $emit: $PublicEmit<Emits>;
  $slots: $PublicSlots<$Slots>;
} & $ComponentPublicBase & $ShallowUnwrapRef<Exposed>;
type $ComponentConstructor = new <$AuthoredProps = unknown, $JsxProps = unknown>(props?: $AuthoredProps & $ComponentInput<Props, __EmitProps<Emits>, $AuthoredProps>, ...args: any[]) => $ComponentInstanceFor<$ComponentInstance, Props, __EmitProps<Emits>, $AuthoredProps, $JsxProps>;
`,
  },
  {
    previous: `type $ComponentConstructor = new <$AuthoredProps = unknown, $JsxProps = unknown>(props?: $AuthoredProps & $ComponentInput<Props, {}, $AuthoredProps>, ...args: any[]) => $ComponentInstanceFor<{
  $props: Props;
  readonly __vizeRawProps?: Props;
  $emit: $PublicEmit<Emits>;
  $slots: $PublicSlots<$Slots>;
}, Props, {}, $AuthoredProps, $JsxProps> & $ComponentPublicBase;
`,
    current: `type $ComponentInstance = {
  $props: Props;
  readonly __vizeRawProps?: Props;
  $emit: $PublicEmit<Emits>;
  $slots: $PublicSlots<$Slots>;
} & $ComponentPublicBase;
type $ComponentConstructor = new <$AuthoredProps = unknown, $JsxProps = unknown>(props?: $AuthoredProps & $ComponentInput<Props, {}, $AuthoredProps>, ...args: any[]) => $ComponentInstanceFor<$ComponentInstance, Props, {}, $AuthoredProps, $JsxProps>;
`,
  },
  {
    previous: `type $ComponentConstructor = new <$AuthoredProps = unknown, $JsxProps = unknown>(props?: $AuthoredProps & $ComponentInput<Props, __EmitProps<Emits>, $AuthoredProps>, ...args: any[]) => $ComponentInstanceFor<{
  $props: Props & __EmitProps<Emits>;
  readonly __vizeRawProps?: Props;
  $emit: $PublicEmit<Emits>;
  $slots: $PublicSlots<$Slots>;
}, Props, __EmitProps<Emits>, $AuthoredProps, $JsxProps> & $ComponentPublicBase;
`,
    current: `type $ComponentInstance = {
  $props: Props & __EmitProps<Emits>;
  readonly __vizeRawProps?: Props;
  $emit: $PublicEmit<Emits>;
  $slots: $PublicSlots<$Slots>;
} & $ComponentPublicBase;
type $ComponentConstructor = new <$AuthoredProps = unknown, $JsxProps = unknown>(props?: $AuthoredProps & $ComponentInput<Props, __EmitProps<Emits>, $AuthoredProps>, ...args: any[]) => $ComponentInstanceFor<$ComponentInstance, Props, __EmitProps<Emits>, $AuthoredProps, $JsxProps>;
`,
  },
  {
    previous: `type $ComponentInstance = {
  $props: Props & __EmitProps<Emits>;
  readonly __vizeRawProps?: Props;
  $emit: $PublicEmit<Emits>;
  $slots: $PublicSlots<$Slots>;
} & $ComponentPublicBase & $ShallowUnwrapRef<Exposed>;
type $ComponentConstructor = new <$AuthoredProps = unknown, $JsxProps = unknown>(props?: $AuthoredProps & $ComponentInput<Props, __EmitProps<Emits>, $AuthoredProps>, ...args: any[]) => $ComponentInstanceFor<$ComponentInstance, Props, __EmitProps<Emits>, $AuthoredProps, $JsxProps>;
`,
    current: `type $ComponentInstance = {
  $props: Props & __EmitProps<Emits>;
  readonly __vizeRawProps?: Props;
  $emit: $PublicEmit<Emits>;
  $slots: $PublicSlots<$Slots>;
} & $ComponentPublicBase & $ShallowUnwrapRef<Exposed>;
type $ComponentConstructor = new <$AuthoredProps = unknown, $JsxProps = unknown>(props?: $AuthoredProps & $ComponentInput<Props, __EmitProps<Emits>, $AuthoredProps>, ...args: any[]) => $ComponentInstanceFor<$ComponentInstance, {
  $props: Props & __EmitProps<Emits>;
  readonly __vizeRawProps?: Props;
  $emit: $PublicEmit<Emits>;
  $slots: $PublicSlots<$Slots>;
}, $ComponentPublicBase & $ShallowUnwrapRef<Exposed>, Props, __EmitProps<Emits>, $AuthoredProps, $JsxProps>;
`,
  },
  {
    previous: `type $ComponentInstance = {
  $props: Props;
  readonly __vizeRawProps?: Props;
  $emit: $PublicEmit<Emits>;
  $slots: $PublicSlots<$Slots>;
} & $ComponentPublicBase;
type $ComponentConstructor = new <$AuthoredProps = unknown, $JsxProps = unknown>(props?: $AuthoredProps & $ComponentInput<Props, {}, $AuthoredProps>, ...args: any[]) => $ComponentInstanceFor<$ComponentInstance, Props, {}, $AuthoredProps, $JsxProps>;
`,
    current: `type $ComponentInstance = {
  $props: Props;
  readonly __vizeRawProps?: Props;
  $emit: $PublicEmit<Emits>;
  $slots: $PublicSlots<$Slots>;
} & $ComponentPublicBase;
type $ComponentConstructor = new <$AuthoredProps = unknown, $JsxProps = unknown>(props?: $AuthoredProps & $ComponentInput<Props, {}, $AuthoredProps>, ...args: any[]) => $ComponentInstanceFor<$ComponentInstance, {
  $props: Props;
  readonly __vizeRawProps?: Props;
  $emit: $PublicEmit<Emits>;
  $slots: $PublicSlots<$Slots>;
}, $ComponentPublicBase, Props, {}, $AuthoredProps, $JsxProps>;
`,
  },
  {
    previous: `type $ComponentInstance = {
  $props: Props & __EmitProps<Emits>;
  readonly __vizeRawProps?: Props;
  $emit: $PublicEmit<Emits>;
  $slots: $PublicSlots<$Slots>;
} & $ComponentPublicBase;
type $ComponentConstructor = new <$AuthoredProps = unknown, $JsxProps = unknown>(props?: $AuthoredProps & $ComponentInput<Props, __EmitProps<Emits>, $AuthoredProps>, ...args: any[]) => $ComponentInstanceFor<$ComponentInstance, Props, __EmitProps<Emits>, $AuthoredProps, $JsxProps>;
`,
    current: `type $ComponentInstance = {
  $props: Props & __EmitProps<Emits>;
  readonly __vizeRawProps?: Props;
  $emit: $PublicEmit<Emits>;
  $slots: $PublicSlots<$Slots>;
} & $ComponentPublicBase;
type $ComponentConstructor = new <$AuthoredProps = unknown, $JsxProps = unknown>(props?: $AuthoredProps & $ComponentInput<Props, __EmitProps<Emits>, $AuthoredProps>, ...args: any[]) => $ComponentInstanceFor<$ComponentInstance, {
  $props: Props & __EmitProps<Emits>;
  readonly __vizeRawProps?: Props;
  $emit: $PublicEmit<Emits>;
  $slots: $PublicSlots<$Slots>;
}, $ComponentPublicBase, Props, __EmitProps<Emits>, $AuthoredProps, $JsxProps>;
`,
  },
  // #12523: the public instance is chosen inline; the bound instance stays in `NoInfer`.
  {
    previous: `type $ComponentInstance = {
  $props: Props & __EmitProps<Emits>;
  readonly __vizeRawProps?: Props;
  $emit: $PublicEmit<Emits>;
  $slots: $PublicSlots<$Slots>;
} & $ComponentPublicBase & $ShallowUnwrapRef<Exposed>;
type $ComponentConstructor = new <$AuthoredProps = unknown, $JsxProps = unknown>(props?: $AuthoredProps & $ComponentInput<Props, __EmitProps<Emits>, $AuthoredProps>, ...args: any[]) => $ComponentInstanceFor<$ComponentInstance, {
  $props: Props & __EmitProps<Emits>;
  readonly __vizeRawProps?: Props;
  $emit: $PublicEmit<Emits>;
  $slots: $PublicSlots<$Slots>;
}, $ComponentPublicBase & $ShallowUnwrapRef<Exposed>, Props, __EmitProps<Emits>, $AuthoredProps, $JsxProps>;
`,
    current: `type $ComponentInstance = {
  $props: Props & __EmitProps<Emits>;
  readonly __vizeRawProps?: Props;
  $emit: $PublicEmit<Emits>;
  $slots: $PublicSlots<$Slots>;
} & $ComponentPublicBase & $ShallowUnwrapRef<Exposed>;
type $ComponentConstructor = new <$AuthoredProps = unknown, $JsxProps = unknown>(props?: $AuthoredProps & $ComponentInput<Props, __EmitProps<Emits>, $AuthoredProps>, ...args: any[]) => ($IsAny<$AuthoredProps> extends true ? true : $IsUnknown<$AuthoredProps> extends true ? $UsePublicInstance<$JsxProps> : false) extends true ? $ComponentInstance : NoInfer<$ComponentInstanceFor<$ComponentInstance, {
  $props: Props & __EmitProps<Emits>;
  readonly __vizeRawProps?: Props;
  $emit: $PublicEmit<Emits>;
  $slots: $PublicSlots<$Slots>;
}, $ComponentPublicBase & $ShallowUnwrapRef<Exposed>, Props, __EmitProps<Emits>, $AuthoredProps, $JsxProps>>;
`,
  },
  {
    previous: `type $ComponentInstance = {
  $props: Props;
  readonly __vizeRawProps?: Props;
  $emit: $PublicEmit<Emits>;
  $slots: $PublicSlots<$Slots>;
} & $ComponentPublicBase;
type $ComponentConstructor = new <$AuthoredProps = unknown, $JsxProps = unknown>(props?: $AuthoredProps & $ComponentInput<Props, {}, $AuthoredProps>, ...args: any[]) => $ComponentInstanceFor<$ComponentInstance, {
  $props: Props;
  readonly __vizeRawProps?: Props;
  $emit: $PublicEmit<Emits>;
  $slots: $PublicSlots<$Slots>;
}, $ComponentPublicBase, Props, {}, $AuthoredProps, $JsxProps>;
`,
    current: `type $ComponentInstance = {
  $props: Props;
  readonly __vizeRawProps?: Props;
  $emit: $PublicEmit<Emits>;
  $slots: $PublicSlots<$Slots>;
} & $ComponentPublicBase;
type $ComponentConstructor = new <$AuthoredProps = unknown, $JsxProps = unknown>(props?: $AuthoredProps & $ComponentInput<Props, {}, $AuthoredProps>, ...args: any[]) => ($IsAny<$AuthoredProps> extends true ? true : $IsUnknown<$AuthoredProps> extends true ? $UsePublicInstance<$JsxProps> : false) extends true ? $ComponentInstance : NoInfer<$ComponentInstanceFor<$ComponentInstance, {
  $props: Props;
  readonly __vizeRawProps?: Props;
  $emit: $PublicEmit<Emits>;
  $slots: $PublicSlots<$Slots>;
}, $ComponentPublicBase, Props, {}, $AuthoredProps, $JsxProps>>;
`,
  },
  {
    previous: `type $ComponentInstance = {
  $props: Props & __EmitProps<Emits>;
  readonly __vizeRawProps?: Props;
  $emit: $PublicEmit<Emits>;
  $slots: $PublicSlots<$Slots>;
} & $ComponentPublicBase;
type $ComponentConstructor = new <$AuthoredProps = unknown, $JsxProps = unknown>(props?: $AuthoredProps & $ComponentInput<Props, __EmitProps<Emits>, $AuthoredProps>, ...args: any[]) => $ComponentInstanceFor<$ComponentInstance, {
  $props: Props & __EmitProps<Emits>;
  readonly __vizeRawProps?: Props;
  $emit: $PublicEmit<Emits>;
  $slots: $PublicSlots<$Slots>;
}, $ComponentPublicBase, Props, __EmitProps<Emits>, $AuthoredProps, $JsxProps>;
`,
    current: `type $ComponentInstance = {
  $props: Props & __EmitProps<Emits>;
  readonly __vizeRawProps?: Props;
  $emit: $PublicEmit<Emits>;
  $slots: $PublicSlots<$Slots>;
} & $ComponentPublicBase;
type $ComponentConstructor = new <$AuthoredProps = unknown, $JsxProps = unknown>(props?: $AuthoredProps & $ComponentInput<Props, __EmitProps<Emits>, $AuthoredProps>, ...args: any[]) => ($IsAny<$AuthoredProps> extends true ? true : $IsUnknown<$AuthoredProps> extends true ? $UsePublicInstance<$JsxProps> : false) extends true ? $ComponentInstance : NoInfer<$ComponentInstanceFor<$ComponentInstance, {
  $props: Props & __EmitProps<Emits>;
  readonly __vizeRawProps?: Props;
  $emit: $PublicEmit<Emits>;
  $slots: $PublicSlots<$Slots>;
}, $ComponentPublicBase, Props, __EmitProps<Emits>, $AuthoredProps, $JsxProps>>;
`,
  },
] as const;

export function certifyComponentConstructorTransition(before: Buffer, after: Buffer) {
  const old = before.toString();
  const next = after.toString();
  const occurrences = (text: string, needle: string) => text.split(needle).length - 1;
  const candidates = componentConstructorTransitions.flatMap(({ previous, current }, index) => {
    const counts = [
      occurrences(old, previous),
      occurrences(old, current),
      occurrences(next, previous),
      occurrences(next, current),
    ];
    return counts[0] === 1 && counts[1] === 0 && counts[2] === 0 && counts[3] === 1
      ? [{ previous, current, index }]
      : [];
  });
  assert.ok(candidates.length <= 1, "only one component constructor may transition per packet");
  if (candidates.length === 0) {
    for (const value of new Set(
      componentConstructorTransitions.flatMap((item) => Object.values(item)),
    )) {
      const counts = [occurrences(old, value), occurrences(next, value)];
      assert.deepEqual(counts, [counts[0], counts[0]], "component constructor stays exact");
      assert.ok(counts[0] <= 1, "component constructor is unique");
    }
    return;
  }
  const candidate = candidates[0]!;
  for (const previous of new Set(componentConstructorTransitions.map((item) => item.previous))) {
    if (previous === candidate.previous) continue;
    assert.equal(occurrences(old, previous), 0, "only one previous constructor variant is present");
    assert.equal(
      occurrences(next, previous),
      previous === candidate.current ? 1 : 0,
      "only the authenticated successor may also be a known predecessor",
    );
  }
  return certifiedTransition(
    before,
    after,
    candidate.previous,
    candidate.current,
    `component constructor variant ${candidate.index + 1}`,
  );
}
