<script setup lang="ts">
import type { Assert, Exact, IsAny, IsNever, IsUnknown, IsReadonly } from './proofs';
const unicode = '🌱'; void unicode;
const target = useTemplateRef('not-a-template-ref');
const explicit = useTemplateRef<{ count: number }>('target');
type targetValue = typeof target.value;
type targetExact = Assert<Exact<targetValue, string | null>>;
type targetAny = Assert<Exact<IsAny<targetValue>, false>>;
type targetUnknown = Assert<Exact<IsUnknown<targetValue>, false>>;
type targetNever = Assert<Exact<IsNever<targetValue>, false>>;
type targetReadonly = Assert<Exact<IsReadonly<typeof target, 'value'>, false>>;
void (null as unknown as [targetExact, targetAny, targetUnknown, targetNever, targetReadonly]);
type explicitValue = typeof explicit.value;
type explicitExact = Assert<Exact<explicitValue, { count: number } | null>>;
type explicitAny = Assert<Exact<IsAny<explicitValue>, false>>;
type explicitUnknown = Assert<Exact<IsUnknown<explicitValue>, false>>;
type explicitNever = Assert<Exact<IsNever<explicitValue>, false>>;
type explicitReadonly = Assert<Exact<IsReadonly<typeof explicit, 'value'>, false>>;
void (null as unknown as [explicitExact, explicitAny, explicitUnknown, explicitNever, explicitReadonly]);
target.value = 'mutable';
explicit.value = { count: 2 };
target.value.missingCustomDefault();
type AuthoredProofIsChecked = Assert<true>;
void (null as unknown as AuthoredProofIsChecked);
</script>
<template><button ref="target" /></template>
