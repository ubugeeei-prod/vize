/** Create a focus identifier that no other instance shares. */
export function createFocusId(prefix: string): string {
  return `${prefix}-${Math.random().toString(36).slice(2)}`;
}
