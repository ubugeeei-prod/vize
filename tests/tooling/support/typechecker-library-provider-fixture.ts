/** Synthetic schema transport only; this helper never grants native execution credit. */
import type {
  LibraryProviderContext,
  LibraryProviderObservation,
} from "../../differential/typechecker-library-provider.ts";

export function syntheticLibraryProvider(fixture: { providerContext?: LibraryProviderContext }): {
  providerContext?: LibraryProviderObservation;
} {
  if (!fixture.providerContext) return {};
  return {
    providerContext: {
      ...structuredClone(fixture.providerContext),
      mirrorRoot: "/synthetic/native-virtual-root",
      mirrorFiles: structuredClone(fixture.providerContext.files),
    },
  };
}
