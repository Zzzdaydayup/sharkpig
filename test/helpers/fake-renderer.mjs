/**
 * Minimal renderer double for the single-writer runtime tests.
 *
 * It has no presentation behavior: a draw is one recorded intent. Tests use
 * `frames.length` to prove that the runtime derived and drew exactly one
 * intent per beat.
 */
export function createFakeRenderer() {
  const frames = [];
  return {
    frames,
    draw(intent) {
      frames.push(intent);
    },
    capabilities: Object.freeze({
      blend: true,
      layers: 3,
      transform: true,
      speed: true,
    }),
  };
}
