// Minimal typings for d3-force-3d (no @types package); only what NetCanvas uses.
declare module "d3-force-3d" {
  interface PositionForce {
    strength(s: number | ((n: unknown) => number)): PositionForce;
    (alpha: number): void;
    initialize?(nodes: unknown[], ...args: unknown[]): void;
  }
  export function forceX(x?: number): PositionForce;
  export function forceY(y?: number): PositionForce;
}
