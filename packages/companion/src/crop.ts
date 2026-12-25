import type { PathLayout } from './anchors.js';

/** Where the character stands when it is not walking: its landing, or a corner in viewport pixels. */
export type Resting = 'landing' | { x: number; y: number };
export type Crop = { left: number; top: number; width: number; height: number };

/**
 * The part of the viewport to draw while the character of a lone landing stands still.
 * Returns undefined when it needs the whole viewport.
 */
export function restingCrop(
  { single, centers, height, viewport }: PathLayout, resting: Resting | undefined
): Crop | undefined {
  if (!single || !resting) return;
  const landing = {
    left: Math.round(single.left - height / 2),
    top: centers[0] - height,
    width: Math.round(single.width + height),
    height: Math.round(height * 2)
  };
  if (resting === 'landing') return landing;
  // The prop may still be partly on screen.
  if (landing.top < viewport && landing.top + landing.height > 0) return;
  return {
    left: Math.round(resting.x - height * 0.6),
    top: Math.round(resting.y - height * 0.75),
    width: Math.round(height * 1.2),
    height: Math.round(height * 1.5)
  };
}
