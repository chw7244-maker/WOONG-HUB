export function crestTransform(pixels: Uint8ClampedArray, side: number): string | undefined {
  let left = side, right = -1, top = side, bottom = -1;
  for (let y = 0; y < side; y++) {
    for (let x = 0; x < side; x++) {
      if (pixels[(y * side + x) * 4 + 3] < 64) continue;
      left = Math.min(left, x);
      right = Math.max(right, x);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y);
    }
  }
  if (right < left) return;
  const scale = Math.min(1.35, side / Math.max(right - left + 1, bottom - top + 1));
  const x = (side - 1 - left - right) * 50 * scale / side;
  const y = (side - 1 - top - bottom) * 50 * scale / side;
  if (scale < 1.01 && Math.abs(x) < 1 && Math.abs(y) < 1) return;
  return `translate(${x.toFixed(2)}%, ${y.toFixed(2)}%) scale(${scale.toFixed(3)})`;
}
