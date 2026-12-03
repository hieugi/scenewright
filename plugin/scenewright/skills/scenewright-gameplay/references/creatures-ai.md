# Creatures and AI: ambient behaviour archetypes, enemies that take turns

Read this when: a world needs living animals or villagers, or enemies that fight the player.

Contents: 1 Ambient archetypes · 2 Spawning and scheduling · 3 Combat AI · 4 Checks

## 1. Ambient behaviour archetypes

Six archetypes cover most ambient life; each species is a row of numbers, not code (adapted from papertrails
`src/life/animals.js` and `src/core/config/animals.js`, MIT). Distances in hero heights H (papertrails' world units converted with a hero about 0.55 units tall).

| Archetype | Rest | Reaction | Examples |
|---|---|---|---|
| pet | wander, sit, sleep near home | looks up / wags at ~2 H | cat, dog |
| graze | slow drift, head down | lifts head at ~2.5 H, a few steps aside at ~1.1 H | sheep, cow, deer in a field |
| peck | quick pecks, short turns | scatters a short hop (or flutters up) at ~1.3 H | hens, songbirds |
| shy | still or nibbling | **freezes** 0.35–0.75 s at ~2.5 H, then bolts ~4 H (zig-zag), **peeks back** from cover; the cover becomes its new home | rabbit, fox, squirrel |
| float | slow arcs on water | drifts away at ~1.5 H | ducks |
| perch | still on a stump, roof, rock | flies off only when very close | owl, crow |

`ARCHETYPES` and `creatureReact` in `templates/game-core.js` hold the decision step; the per-frame motion (walk
frames, flips, hops) is the animation side (`scenewright-procedural` `references/characters.md`).
- **Flee target:** straight away first, then widening offsets (0, ±0.5, ±1.0, ±1.6, ±2.3 rad), then 60 % distance;
  test the spot and the midpoint (`fleeTarget`). None free ⇒ stay frozen (cornered).
- **Zig-zag:** swing the aim sideways by `sign(sin(13 t)) × zig × distance left` until the last stretch.
- **Cooldown** after fleeing (~2–5 s) with a smaller alert radius, so it doesn't bolt again at once.
- **Day/night:** probabilities from the schedule, e.g. grazers walk 55 % of idle decisions by day, 4 % at night; pets
  sleep half the time at night. One table, read live, tunable from the console.
- Don't make animals follow the player unless the brief asks. *Why:* the papertrails owner turned following off
  ("animals never follow the traveller"); followers crowded every frame.
- **Floaters and bank creatures:** water birds float in slow arcs; bank birds commit to the water when the player comes
  close. Put the trigger **beyond where the obstacle stops the player**: at 1.6 hero heights the bank duck never fired
  because the pond rim held the player back; 2.4 worked (demo 09 round 4).
- **Perched creatures belong to their host** (owls, parrots on a crown): they move and hide with it while it folds, and
  carry day/night flags.
- **Floaters on water the player can wade** keep a distance instead of fleeing: glide to the far rim at a slow paddle
  (~0.16 units/s) when the player comes within ~1.6 H, drift back a few seconds after he leaves (calm, not panicked).
- **Ambient flocks are rare events:** at most one flock in view, a crossing every ~60–90 s, 3–5 birds. *Why:* three
  overlapping flocks on 26–38 s periods read as "too dense" to the user (demo 09).

## 2. Spawning and scheduling

- What lives where is a **pure function of seed + cell** (`hashCell`), weighted by biome and time of day; a fixed pool
  (e.g. 48–64 instances) is reused as cells stream in and out. Same seed ⇒ same animals in the same places.
- Tie some to nearby objects by name or tag (on a fence, at a door, behind a tree, on a roof): it reads as a small
  story per frame.
- Rare visitors (a shark, a dragon) are scheduled visits at a measured rate, not patrols: `scenewright-procedural`
  `references/variants.md` §7.

## 3. Combat AI: enemies take turns

Groups feel fair and readable when only a few act at once and every attack is announced.

| Element | Recipe |
|---|---|
| Attack tokens | at most **1 melee + 1 ranged** attacker at a time; after a token is returned, a cooldown (~0.35–0.9 s melee, ~1.2–2.4 s ranged) before the next (`createAttackTokens`) |
| Surround slots | waiting enemies hold a ring at ~3 m (heavies a bit wider, ranged ~10 m), spread by angular relaxation (`surroundSlots`); pull a slot in when a wall ray says it is blocked |
| Telegraph | every attack has a contact time and a warning lead (0.4–0.85 s); stretch the wind-up so the body shows the warning for the whole lead |
| Player targeting | score = distance × 0.6 + angle off aim × 3.2, minus a bonus for the current target (sticky) and for enemies winding up (`pickTarget`) |
| Gap closing (magnetism) | an attack started out of reach dashes to ~0.3 m short with an eased (Hermite) speed curve, then plays the strike; beyond ~5 m use a flying move; outside reach at contact ⇒ a whiff |
| Perfect dodge / parry | a dodge from ~0.3 s before to ~0.05 s after the hit counts as perfect ⇒ slow-mo + counter window; the timing feel (slow-mo amount, hit-stop tiers) is `scenewright-animation` `references/game-feel.md` |
| Difficulty | longer telegraphs, longer cooldowns, fewer tokens; not damage alone |

*Why:* in a browser city game case study, enemies without tokens all swung at once and the fight read as noise; with
one melee token and telegraphs every hit was readable and the player could chain counters.

## 4. Checks

- `__check().gameplay.ai`: max simultaneous token holders per kind over the run (must equal the limit), attacks
  without a telegraph, enemies stuck off their slot > 2 s.
- Ambient: count of creatures in frame per review shot (the brief's target), flee events per minute in a scripted walk.
