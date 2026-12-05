# Typewriter text: dialogue that appears letter by letter

Read this when: dialogue, signs, intro cards or tutorial lines should appear one character at a time with pauses at
punctuation and a typing blip, in a pixel game or any stylised scene.
Owner: scenewright-procedural. Related: `pixel-font-hud.md` (font and plates), `scenewright-audio` `references/synthesis.md` (blip synthesis),
`scenewright-gameplay` `loop-input.md` §6 (advance on key press). Sources: a typewriter library study and a jetpack explorer
case study.

## When to use
Any text box the player reads at the game's pace. Not for HUD counters or for text the player must read instantly.

## Principle and why
- **Lay out once, then reveal:** wrap the whole string before the first letter shows and give every glyph a fixed
  position. Revealing into a fixed layout never reflows; wrapping as letters arrive makes words jump lines.
- **Pause by punctuation:** the delay before the next glyph is `interval × (1 + factor(previous char))`, with sentence
  ends about 5 and clause marks about 2. Readers feel rhythm, not a uniform tick.
- **Carry leftover time:** a `while` loop spends the frame time, so speed does not depend on frame rate and a slow
  frame can reveal several glyphs.
- **Skip without noise:** skipping reveals everything at once and does not fire per-glyph sounds; a second press
  advances. Advance on the key-press edge, never while a key is held.
- **Blip per visible glyph:** a short sine or square tick with a little pitch jitter, skipped on spaces.

## Minimal code
```js
const FACTOR = { '.': 5, '!': 5, '?': 5, '…': 5, ',': 2, ';': 2, ':': 2 };
function reveal(lines, speed = 40, onGlyph) {            // lines: [{ glyphs: [{ ch, x, y }] }] from a wrap pass
  const all = lines.flatMap((l) => l.glyphs); let shown = 0, t = 0;
  const delayAfter = (i) => {
    const ch = all[i].ch, next = all[i + 1]?.ch ?? ' ';
    const f = /[.?!]/.test(ch) && /[0-9a-z.]/i.test(next) ? 0 : FACTOR[ch] || 0; // "3.14", "e.g.", "..."
    return (1 + f) / speed;
  };
  return {
    update(dt) { t += dt; while (shown < all.length && t >= 0) { onGlyph?.(all[shown]); t -= delayAfter(shown++); } },
    skip() { shown = all.length; },                       // no onGlyph burst
    done: () => shown >= all.length, visible: () => all.slice(0, shown),
  };
}
function blip(ac, pitch = 1) {                            // Web Audio, 30 ms tick
  const o = ac.createOscillator(), g = ac.createGain(), now = ac.currentTime;
  o.frequency.value = 660 * pitch * (0.92 + 0.16 * Math.random());
  g.gain.setValueAtTime(0.22, now); g.gain.linearRampToValueAtTime(0, now + 0.03);
  o.connect(g).connect(ac.destination); o.start(now); o.stop(now + 0.035);
}
// onGlyph: (g) => { if (g.ch !== ' ') blip(ac); }  — entrance: rise 10 px to 0 and alpha 0 to 1 over 0.09 s
```

## Knobs
Speed 30–60 glyphs/s (slower for drama, an `@` marker for a long beat); sentence factor 4–6, clause 1.5–2.5; blip
500–900 Hz, one pitch per speaker; entrance 0.06–0.12 s.

## Cost
Low: one draw per visible glyph, or redraw the cached line strings and clip at the reveal point.

## Pitfalls
- Pausing on "..." three times, on decimals and on abbreviations: look at the next character (as above).
- The pause should fall after a closing quote or bracket, not before it: test `ch` and the next char together.
- Scale pop-ins blur bitmap fonts; animate position and alpha only.
- Hundreds of overlapping blips at high speed: stop the previous blip or play one every second glyph.
- Freeze gameplay while a text box is open only if the text is blocking; otherwise let the world run.

## How to verify
Run a scripted reel (`scenewright-gameplay` `systems.md` §5) at 30 and 144 fps: the full line finishes at the same time. A line
containing "3.14", "e.g." and "..." pauses only once at the end of each sentence. Skip fires no sounds.
