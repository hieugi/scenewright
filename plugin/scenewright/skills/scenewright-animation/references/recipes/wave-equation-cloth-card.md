# Cloth card: a height field driven by the wave equation

Read this when: a fabric card, a noren curtain panel, a flag pinned on a frame, a banner or a fabric UI tile should
ripple with wind and react to the pointer, moving mostly out of its plane.
Owner: scenewright-animation. Related: `secondary.md` §2 (Verlet cloth for capes, scarves and anything that swings far or
collides), `page-bend.md` (a sheet that only bends and twists); fabric surface: `scenewright-materials`
`references/families-organic.md` §5 and `references/recipes/satin-weave.md`.

## When to use
The cloth stays roughly flat and keeps its outline: displacement is a height `h(x, y)` along the normal. No stretch
constraints, no collisions, no topology change. Cheaper and calmer than Verlet for that case.

## Principle and why
- Discrete wave equation on a grid, with a restoring spring and damping:
  `h_next = 2h − h_prev + (c·dt/dx)² · ∇²h + dt² · (F − k·h) − d · (h − h_prev)`.
  The Laplacian spreads ripples, `k` pulls the cloth back to flat, `d` removes energy.
- Keep **two buffers** and swap (`h`, `h_prev`); write the next value into `h_prev` in place, then swap references.
- **Wind as a separable force** `F(x, y, t) = A · row(y, t) · col(x, t)`: two short 1D arrays per frame instead of a 2D
  noise per cell, and it already looks like gusts travelling across.
- **Pin what is sewn**: the top edge of a banner, all four edges of a card held in a frame (loosely: multiply instead of
  zeroing). Hanging edges sag more: scale the response by `pow(distance from the pin, 1.2–1.5)`.
- **Soft clamp** the result (`H·tanh(h/H)`) so a strong pointer push never folds the sheet through itself.
- Pointer brush: add a Gaussian impulse to `F` around the pointer, proportional to its speed.

## Minimal code
```js
// h, hp, F: Float32Array(nx * ny). r2 = (c*dt/dx)^2 must stay <= 0.5 for stability.
function waveStep(h, hp, F, nx, ny, r2, dt2, k, d) {
  for (let y = 1; y < ny - 1; y++) for (let x = 1; x < nx - 1; x++) {
    const i = y * nx + x, lap = h[i - 1] + h[i + 1] + h[i - nx] + h[i + nx] - 4 * h[i];
    hp[i] = 2 * h[i] - hp[i] + r2 * lap + dt2 * (F[i] - k * h[i]) - d * (h[i] - hp[i]);
  }
  return [hp, h];                              // swapped: [new h, new h_prev]
}
// render: vertex z = H * tanh(h / H); normals from central differences of h (or in the vertex shader from a texture).
```

## Knobs
Grid 32 × 24 to 64 × 48; `r2` 0.2–0.45; restoring `k` small (cloth drifts back over a second or two); damping `d`
0.01–0.05; wind amplitude per grid cell 0.002–0.02 of the card size; tanh limit `H` about 4–8 % of the card width.

## Cost
Low: one pass over a few thousand cells per substep on the CPU; or a ping-pong render target if many cards are on
screen. Do **not** give each card its own WebGL context; draw all cards in one canvas.

## Pitfalls
- `r2` above 0.5 explodes into checkerboard noise within frames; derive `dt` from `dx` and use fixed substeps.
- Integrating with the screen frame (`t += 1/60`) runs twice as fast on a 120 Hz screen; step by real time.
- Large swings look like rubber: height fields cannot fold or swing; switch to Verlet (`secondary.md` §2).
- Recomputing normals for the whole mesh on the CPU every frame is the main cost; do it in the shader.

## How to verify
Frame sheet with wind on: ripples travel across, pinned edges still; pointer push dents and rings out without folding;
run at 60 and 120 Hz (or a fixed `?dt=`) and compare: same motion per second.
