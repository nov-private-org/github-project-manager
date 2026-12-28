// Solar System Scope, CC BY 4.0. Orthographic ray/sphere intersection in the same
// coordinate frame as d3-geo. The lighting is illustrative, not a live sun position.
import landURL from './textures/daymap.jpg';
import nightURL from './textures/nightmap.jpg';
import cloudsURL from './textures/clouds.jpg';
import seaURL from './textures/ocean.png';

async function pixels(url: string) {
  const img = new Image();
  img.src = url;
  await img.decode();
  const c = document.createElement('canvas');
  c.width = 2048;
  c.height = 1024;
  const ctx = c.getContext('2d')!;
  ctx.drawImage(img, 0, 0, 2048, 1024);
  return ctx.getImageData(0, 0, 2048, 1024).data;
}
export const loadEarth = () => Promise.all([landURL, nightURL, cloudsURL, seaURL].map(pixels));
export type Maps = Awaited<ReturnType<typeof loadEarth>>;

export function drawEarth(
  ctx: CanvasRenderingContext2D,
  [day, night, clouds, sea]: Maps,
  [lon, lat]: number[],
  moving: boolean,
  zoom = 1,
) {
  const n = moving ? 320 : 800;
  const layer = document.createElement('canvas');
  layer.width = layer.height = n;
  const surface = layer.getContext('2d')!,
    frame = surface.createImageData(n, n),
    data = frame.data;
  const sin = Math.sin((lat * Math.PI) / 180),
    cos = Math.cos((lat * Math.PI) / 180);
  const offset = 1024 + (lon * 2048) / 360;
  for (let j = 0; j < n; j++) {
    const y = (n / 2 - j - 0.5) / ((n * 375 * zoom) / 800);
    for (let i = 0; i < n; i++) {
      const x = (i + 0.5 - n / 2) / ((n * 375 * zoom) / 800);
      const r = 1 - x * x - y * y;
      if (r <= 0) continue;
      const z = Math.sqrt(r);
      const u = Math.floor(offset + (Math.atan2(x, z * cos - y * sin) * 1024) / Math.PI) & 2047;
      const v = Math.min(
        1023,
        Math.max(0, Math.floor(512 - (Math.asin(Math.min(1, Math.max(-1, y * cos + z * sin))) * 1024) / Math.PI)),
      );
      const t = (v * 2048 + u) * 4,
        p = (j * n + i) * 4;
      const sun = -0.71 * x + 0.38 * y + 0.594 * z;
      const daylight = Math.max(0, Math.min(1, (sun + 0.12) * 4));
      const light = 0.09 + daylight * (0.4 + 0.55 * Math.sqrt(Math.max(0, sun)));
      const cloud = (clouds[t] / 255) * 0.82,
        water = sea[t] / 255;
      const gloss = water * Math.pow(Math.max(0, -0.398 * x + 0.213 * y + 0.892 * z), 55) * 75;
      const haze = (1 - z) ** 2 * (0.22 + 0.57 * daylight);
      const dark = (1 - daylight) * 1.6;
      const white = cloud * 252 * light + gloss;
      const albedo = (1 - cloud) * light;
      data[p] = day[t] * albedo + white + night[t] * dark + 42 * haze;
      data[p + 1] = (day[t + 1] + water * 15) * albedo + white + night[t + 1] * dark + 138 * haze;
      data[p + 2] = (day[t + 2] + water * 29) * albedo + white + night[t + 2] * dark + 8 + 215 * haze;
      data[p + 3] = 255;
    }
  }
  surface.putImageData(frame, 0, 0);
  ctx.drawImage(layer, 0, 0, 800, 800);
}
