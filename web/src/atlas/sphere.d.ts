interface Projection {
  (position: number[]): number[];
  scale(n: number): Projection;
  translate(p: number[]): Projection;
  rotate(r: number[]): Projection;
}
export function geoOrthographic(): Projection;
export function geoPath(projection: Projection, context: CanvasRenderingContext2D): (data: unknown) => void;
export function geoGraticule10(): unknown;
