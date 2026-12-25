// Additional genuine scoped SSR inputs. The existing unstyled SSR predicate
// remains unchanged; the planner joins both into its existing SSR proof flag.
export function nativeScopedCaptureRequired(paths: readonly string[]): boolean {
  return paths.some((path) =>
    /^(?:next\/l1\/src\/css(?:\.rs$|\/)|next\/l1_to_l2\/src\/(?:native_file\/selected_scoped|dialect\/vue3\/native_file\/selected_scoped)(?:\.rs$|\/)|next\/emitter\/src\/module\/scope\.rs$|compiler\/sfc\/src\/(?:native_scoped_ssr(?:\.rs$|\/)|native(?:\.rs$|\/(?:scope|styles|scoped)(?:\.rs$|\/)))|compiler\/sfc\/tests\/(?:native_scoped_ssr\.rs$|fixtures\/native-scoped-ssr-vue-[^/]+\.json$)|tests\/tooling\/(?:native-sfc-scoped-ssr-reference\.test\.ts$|native-scoped-capture\.test\.ts$|support\/native-scoped-ssr-[^/]+\.ts$)|\.github\/actions\/test-native-scoped-css\/|\.x\/support\/compat\/github\/native-scoped-capture\.(?:mjs|ts)$)/.test(
      path,
    ),
  );
}
