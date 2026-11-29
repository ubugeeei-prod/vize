/** One canonical SFC compiled into an application or runtime package. */
export interface CompiledNativeSource {
  readonly file: string;
  readonly sha256: string;
}
