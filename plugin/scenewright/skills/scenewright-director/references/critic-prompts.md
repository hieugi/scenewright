# Critic, judge and fixer prompts

Copy-and-fill templates for the critique loop in `verify.md` §2–3. Every prompt carries its budget and the standing
decisions, because both get lost otherwise.

Read this when: you are about to spawn a critic, a regression judge or a fixer subagent.

Structure (focused critics, JSON replies, "tells", a cheap blind regression judge, a budgeted fixer, a standing-decisions
block) adapted from papercraft's `references/process.md` §9 (https://github.com/xikhar/papercraft, MIT, (c) 2026 Shikhar).

Contents
1. Focus areas
2. Blind critic against a reference
3. Regression judge
4. Lens critic: before/after against the target
5. Fixer
6. Standing decisions block
7. Self-review when you cannot spawn fresh critics
8. World-logic critic

## 1. Focus areas (one critic each, 2–3 in parallel)

Pick the areas the scene needs; each critic gets one, fresh context, its own sheet:
- **Shapes and surfaces:** silhouettes, construction, edges, materials up close, repetition, floating or intersecting
  parts.
- **Composition and life:** framing, density, groups and empty areas, leading lines, scale cues, motion (frame runs).
- **Light and atmosphere:** exposure, shadow contact and colour, bounce, haze, sky, depth of field, post.
- **Motion** (frame-run sheets only): shimmer, popping, stretching, sliding feet, jitter, camera shake.

Critics judge pictures only, never code, never sound (sound goes to the user's ears and `record-sfx.mjs`).

## 2. Blind critic against a reference

```
You are a harsh art director. You know nothing about how these images were made.
Open exactly one file: <SHEET>. Open no other file, folder, key or log.
It shows images labelled <A, B, ...>. One is the reference for this look: <ONE-LINE LOOK>. The others imitate it.
Focus on: <FOCUS AREA>. At most 25 tool calls; you may crop and zoom the sheet.
Reply with JSON only:
{"original": "<label>", "confidence": 0-1, "better": "<label>", "wow": {"<label>": 0-10, ...},
 "tells": ["what gives the imitations away, most visible first"],
 "fixes": ["at most 6, concrete and cheap first: a value, a shader tweak, a small code change"]}
Wow: 10 = would share it, 5 = competent. Be stingy.
```

The most useful field is `tells`. With 1–3 trials, "fooled %" and "preferred %" are noise: read the wow gap and the
tells. Use a reference the build can plausibly reach (the user's chosen image, or a written target); never a real photo
(critics spot it from context) and never an idealised generated image (`verify-gates.md` §10).

## 3. Regression judge (every round, cheap)

```
Two renders, A and B, of the same shot from two versions of one project; you do not know which is newer.
Target look: <ONE-LINE LOOK>. Open only <SHEET>.
Which is closer to the target and more convincing? Say "same" only if you cannot tell.
JSON only: {"better": "A" | "B" | "same", "reason": "<one sentence>"}
```

Sheet: `node scripts/ab-sheet.mjs old.png new.png --out ab/sheet_NN.png` (add `--crop ... --nearest` for detail).
A whole scrolled page shrinks to a strip on one sheet (a 900 × 4000 page came out 578 px tall, and the judge preferred
the older version from it while the critics, on full-size images, did the opposite): give a long page one sheet per
section, each cropped or captured at the viewport's height.
Decode with the key in `ab/keys/`, which the judge never sees. Read only the `better` field: the judge's prose can
swap the labels even when its verdict is right (it happened on two of four sheets in one loop).

## 4. Lens critic: before/after against the target (not blind)

```
Judge a <piece> against its target. Target: <T>. Before: <files>. After: <files> (same shots).
You may crop and zoom. At most 25 tool calls. Edit nothing. Focus on: <FOCUS AREA>.
Standing decisions that override you: <STANDING DECISIONS>.
JSON only: {"scores": {"closeness": 0-10, "<axis>": 0-10}, "betterThanBefore": true | false (false if about equal),
"defects": [{"what": "[obs] or [hyp] ...", "where": "<image + region>", "severity": 1-10, "fix": "<cheap, concrete>"}]}
Start each "what" with [obs] if you can point at it in an image, or [hyp] if it is a guess (a cause, something
not visible). At most 6 defects. Same scale as last round (<previous scores>); do not inflate.
```

- **`[obs]` and `[hyp]` keep seeing apart from guessing.** A fixer acts on `[obs]` defects; a `[hyp]` is confirmed
  first by a measurement or a capture that would show it, then fixed or dropped. Ask the same of the blind critic's
  `tells` and `fixes`. *Why:* critics state guesses about causes ("the shadow bias is too high") in the same voice as
  what they saw, and a fixer that changes the guessed cause spends the round on the wrong file (rule from
  video-to-physics, Gökay Aydoğan, MIT).

## 5. Fixer (one per pass, or one per owner on disjoint files)

```
You own only: <FILES>. Do not edit other files; write a request in the round log instead. Do not commit.
Fix, most severe first: <DEFECTS + measure.mjs WARNs>. Act on [obs]; check a [hyp] with a capture or number first.
Skip anything that contradicts the standing decisions; they override critics: <STANDING DECISIONS>.
Budget: one focused pass, about 12 edits, at most 3 capture runs, about 30 minutes.
Re-shoot only the affected shots, look at them, run scripts/measure.mjs. Revert every change that is not clearly better.
Append to the round log: changed / reverted / numbers before -> after / still open. Reply in 5–10 lines.
```

- **Give every measured defect a target range**, not a direction: "night luma P50 0.08–0.15", not "darker". *Why:* told
  only that night was too bright (P50 0.43), a fixer brought it to 0.05 and the gate flagged it as crushed.
- **Check a layout defect in the code before handing it over.** A critic sees one camera; two critics reported avenues
  leaving a plaza's corner that were on the plaza's axes all along. The fix was the camera, not the layout.

## 6. Standing decisions block (paste into every critic and fixer prompt)

```
STANDING DECISIONS (the user's; do not undo; they override critics, references and metrics):
- <decision, in the user's words> (<date>)
VETOED (asked for before, rejected by the user):
- <thing> (<date>, why)
```

Source: `SCENE-BRIEF.md` §6b. *Why:* critics keep asking for things the user already rejected (in the papercraft source
game: a book edge, a dark table, more glow, more sound); without the block a fixer "fixes" them back.

## 7. Self-review when you cannot spawn fresh critics

Build the blind sheet, **write your verdict (JSON as in §2–3) before opening the key**, then decode, and say in the
round log that the critique was self-run. A self-run critique is weaker evidence; say so in NOTES, and have the
coordinating session run fresh critics on the same frames before the user sees the round. *Why:* in demo 09 the
self-run round scored 5–6/10; two fresh critics on the same frames scored 3/10 (`verify.md` §2).

## 8. World-logic critic (every round of a scene with a world: places, creatures, day and night)

Stills against a reference catch look problems; they miss things that are simply wrong in the world. Give this critic a
contact sheet of several views (day and night, close and wide, every mode) and a three-line summary of the world from
the brief, never the code:

```
You know nothing about how these images were made. Open only <SHEET>.
The scene: <three lines from the brief: what this world is, its lands, day/night, who lives there>.
List what contradicts the logic of this world or of the real things it shows: objects in places they don't belong
(lamps in yards, a road marking in a river), things present at the wrong time (day animals at night), pieces that
should be flat or upright and aren't, scale between kinds (a hen the size of a fly), a character that faces the same way
whatever it does, repeated identical pieces, anything that would make a viewer say "that's not right".
At most 25 tool calls. JSON only: {"issues": [{"what": "", "where": "<image + region>", "severity": 1-10,
"check": "<a number or yes/no a script could measure to catch this next time>"}]}. At most 8 issues. Be stingy.
```

The `check` field is the point: each confirmed issue becomes an acceptance check in the brief (`autopilot.md` §2), so
the next rounds catch it by machine. *Why:* in demo 09 the user named lamps around houses, sheep at night, unflat folded
trees and a river that read as a road; no look critic flagged them, and each was cheap to check once named.

