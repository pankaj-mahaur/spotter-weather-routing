import { riskColors, riskLevels } from './routing';

type Coordinate = [number, number];
type RGBA = [number, number, number, number];

const stops: RGBA[] = [[...riskColors.low, 0], ...riskLevels.map((level, index): RGBA => [
  ...riskColors[level], [101, 155, 180, 196, 209][index],
])];

// HeatmapLayer samples this texture from weight zero to five. The extra stop
// fades the edge without changing the palette at the five risk levels.
export const forecastRamp: RGBA[] = Array.from({ length: 30 }, (_, index) => {
  const position = (index + 0.5) / 6;
  const lower = Math.floor(position);
  const fraction = position - lower;
  const from = stops[lower];
  const to = stops[lower + 1];
  const mix = (channel: number) => Math.round(from[channel] + (to[channel] - from[channel]) * fraction);
  return [mix(0), mix(1), mix(2), mix(3)];
});

export function forecastGridStep(grid: Coordinate[], axis: 0 | 1) {
  const values = [...new Set(grid.map((point) => point[axis]))].sort((a, b) => a - b);
  return values.length < 2 ? 0.0625 : Math.min(...values.slice(1).map((value, index) => value - values[index]));
}

export function forecastSamples(grid: Coordinate[], step: Coordinate, divisions: number) {
  // Render several samples inside each measured cell to smooth the surface.
  // Every sample keeps the cell's original risk and shares its missing state.
  return grid.map(([lng, lat]) => {
    const coordinates: Coordinate[] = [];
    for (let row = 0; row < divisions; row++) {
      for (let column = 0; column < divisions; column++) {
        const x = lng + ((column + 0.5) / divisions - 0.5) * step[0];
        const y = lat + ((row + 0.5) / divisions - 0.5) * step[1];
        coordinates.push([((x + 180) % 360 + 360) % 360 - 180, Math.max(-85, Math.min(85, y))]);
      }
    }
    return coordinates;
  });
}
