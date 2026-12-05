# RPG systems: hit pipeline, stats, levels, loot, skill trees, build compiler, errands, stakes, hero saves

Read this when: the game has levels, random gear, a skill tree, damage that must add up, monsters scaling with the
area, repeatable errands or a cost for dying. Turn-taking and telegraphs: `references/creatures-ai.md`; hit feel:
`references/feedback.md` §7.

Contents: 1 One hit pipeline · 2 Stat buckets and caps · 3 Level curves · 4 Monster and difficulty scaling · 5 Loot ·
6 Skill trees · 7 Build compiler and item comparison · 8 Errands and bounties · 9 Stakes: death and night ·
10 Hero and item saves · 11 Checks

Numbers from a pencil action-RPG case study (starting points; tune by playtest); pure helpers in
`templates/rpg-core.js`, tested in `tests/rpg-core.test.mjs`.

## 1. One hit pipeline

Every hit, player or monster, melee, spell, thorns or burn tick, goes through **one function** (`computeHit`):

```
base × (1 + Σ increased) × Π more × main attribute × vulnerable × crit × (1 − armor or resistance) × taken × block
```

- **Increased** bonuses are summed over the stat ids that apply to this hit: `damage`, the element (`dmgFire`), the
  skill's tags (`dmgMelee`) and what is true when it lands (vs elite, vs burning, close, target injured, DoT).
  **More** bonuses multiply.
- **Armor** (physical only): `a / (a + 40 + 9 · attackerLevel)`, capped at 0.8 (`armorMitigation`): the attacker's
  level keeps armor meaningful without a scaling table. **Resistance** per element is capped at 0.7.
- **Vulnerable** is one fixed ×1.2; **block** keeps 60 % of the hit; the result is rounded and at least 1.
- **Damage over time never crits, dodges or is blocked**, and it rolls nothing. Rolls for direct hits happen in a
  fixed order (dodge, crit, block) through one seeded RNG.
- Return the factors in order (`factors`): the debug overlay, the combat log and tests read them.
*Why:* damage computed in several places wires each new bonus ("+20 % vs burning") into some and not others;
tooltips and real hits drift apart. One pipeline means one test for order and caps, and every bonus works everywhere
at once. A DoT that can crit or be dodged lets one roll decide a whole burn.

## 2. Stat buckets and caps

- A build's stats are two buckets per id: `add` (Σ value) and `more` (Π (1 + value)) (`statTotals`). Content writes
  modifiers as `{ stat, value, more? }`; ranks of a passive scale `value`.
- Derived numbers read the buckets once (life = (60 + 10 · level + 9 · vigor + flat) × (1 + Σ life %) × Π more), and
  every derived number has a hard cap or floor: crit chance ≤ 0.75, dodge ≤ 0.3, block ≤ 0.5, resistances ≤ 0.7,
  cooldown reduction ≤ 0.5, attack speed ≤ 2.5×, move speed 0.35–1.75×, damage taken ≥ 0.2×, cost ≥ 0.4×.
- Attributes: base 7 (+3 primary), +1 per level (+2 primary); the primary adds 1 % damage per point (the "main
  attribute" factor) and every attribute also has a defensive job, so off-class gear is never dead weight.
*Why:* "increased" stacks lose value as they grow while "more" stays strong, so content can choose between a common
bonus and a build-defining one. Caps stop a lucky stack of rolls from making the hero unhittable.

## 3. Level curves

| Curve | Formula | Effect |
|---|---|---|
| XP to next level | `36 · level^1.55` (`xpToNext`) | each level a little longer; monster xp grows linearly (+38 % per level), so kills per level rise slowly |
| XP by level gap | `clamp(1 − (player − monster − 2) · 0.2, 0.1, 1.2)` (`xpFactor`) | full xp up to 2 levels below the player, then −20 % per level; up to +20 % for stronger foes |
| Area level | `1 + floor(max(0, distance − 60) / 95)` (`levelAtDistance`) | a safe ring round the start, then one level per ~95 m; 30 % of packs spawn one level above |
| Item level | the area's level; required level = item level − 2 | drops are always wearable soon |

*Why:* a power-law curve with linear rewards keeps time per level slowly rising, not exploding; the gap factor makes
farming the start pointless without punishing a detour; distance as level gives an open world a difficulty gradient
with no hand-placed zones.

## 4. Monster and difficulty scaling

- Per level above 1: hp +32 %, attack +21 %, xp +38 %, armor 1.5 × level (`scaleMonster`). Ranks multiply: elite
  hp ×2.8, attack ×1.45, xp ×4, size ×1.45; boss hp ×6.5, attack ×1.7, xp ×14, size ×1.9. Elites get one affix
  (burning trail, chilling blows, life steal, returning barrier), two from level 15.
- Difficulty rows scale hp, attack, xp, find **and telegraph length**: story hp 0.6 / attack 0.5 / telegraph ×1.35;
  normal 1 / 1 / 1; veteran 1.6 / 1.45 / 1; nightmare 2.8 / 2.1 / ×0.9. The player's "longer warnings" setting
  (×1–1.8, `references/feedback.md` §9) multiplies on top. Elite chance per pack: 5 %, +3 % veteran, +6 % nightmare.
- Every wind-up (`references/creatures-ai.md` §3) = attack time × difficulty telegraph × setting.
*Why:* hp growing faster than attack makes later fights longer, not more lethal; scaling warnings with difficulty
makes the easy mode easier to *read*, which helps more players than lowering damage alone (`references/systems.md` §4).

## 5. Loot

- **Rarity weights** (`rarityOdds`, `rollRarity`): common 50 (18 from elites, bosses, chests), magic 34, rare 13 × lift,
  legendary 2.2 × lift (0.8 below item level 5), unique 0.35 × lift (none below 5). `lift = magicFind × rank lift`
  (normal 1, elite 1.8, chest 2, boss 3). Magic find touches only rare and above, so it shifts odds upward instead of
  inflating every drop.
- **How many:** normal monsters drop an item ~10 % of the time (× 0.7 + 0.3 · magic find), elites 1–2, chests 2–3,
  bosses 3–4; chests and bosses never drop common. **A boss's first item is legendary (15 % unique)**. *Why:* the
  hardest fight must always pay; luck decides only the extras.
- **Gold:** range × (1 + 0.3 · (level − 1)) × rank (1 / 4 / 12, chest 6) × gold find × night bonus (§9).
- **Lean drops to the class:** 85 % of items roll for the hero's class, and 75 % of those pick a base it can use.
  *Why:* fully random bases fill the bag with unwearable gear; fully targeted drops kill the stash and trade loop.
- **Affixes** (`rollAffixes`): magic 1–2, rare 3–4 (4 from item level 30), legendary and unique 3 plus a power;
  weighted picks filtered by slot, item level and class. An affix and its **exclusive group** (all "life" affixes)
  are taken at most once.
- **Items store only rolls in 0..1** (`{ id, roll }` per affix, plus base, rarity, item level); the value is resolved
  on read from the affix's *current* range and item-level scaling (`resolveAffix`: flat +20 % per level, attributes
  +12 %, percentages +0.8 %). *Why:* a balance patch reaches every item already owned, and saves stay small.

## 6. Skill trees

- **Branches gated by points spent above**: clusters in order (basic 0, core 1, defensive 4, mobility 7, mastery 11,
  ultimate 16, key passive 22 points spent in the branches above) (`pointsAbove`, `clusterOpen`). *Why:* strong
  nodes cost commitment lower down, with no level gate to tune separately.
- Skill (rank ≤ 5) → enhancement → **one of two upgrades** (an `exclusive` pair); one ultimate and one key passive
  share a group too. `canAllocate` returns a reason the UI turns into a sentence ("Spend 3 more points above...").
- **Refund one rank at a time, and refuse refunds that strand a node** (`canRefund`): no taken node may still
  require it, no taken node's branch may fall below its points-above threshold, and the last basic skill is locked.
  *Why:* a stranded node is a tree no one could build by hand and a save that no longer validates.
- **Refund cost by level** (`refundCost`): free below level 8 (players experiment), then `4 + 2.5 · level` gold.
- Passive rank scales skill coefficients by +10 % per rank above 1.

## 7. Build compiler and item comparison

- A **pure build compiler** (`compileBuild`) gathers every effect (base, tree, gear, boon, active statuses) into what
  systems read: stat totals, derived numbers, each skill's rank and resolved parameters, on-hit rules, triggers.
- Effect kinds: `stat`, `param` (a number of one skill or every skill with a tag), `ranks`, `onHit` (apply a status),
  `trigger` (on cast, hit, crit, kill or hurt). Apply `param` ops in a fixed order (set, add, mul) so the result does
  not depend on which item was equipped first.
- **Recompile on change, never per hit:** gear, tree, level, boon, or a status with modifiers added or removed sets a
  dirty flag. Conditional stats (`when: 'injured'`) record which conditions the build read (`conds`); recompile when one
  of those flips. *Why:* compiling per hit costs a full gather for every arrow; compiling only on change makes the hit
  pipeline a few multiplications.
- **Item comparison compiles twice**, with and without the item in its slot (a two-hander also clears the off-hand),
  and lists the differences (`totalsDelta`) plus damage and toughness summary rows in %; hide changes below a rounding
  step. *Why:* a pure compiler makes the tooltip exactly what wearing the item would do, caps and conditions included;
  separate comparison maths drifts from the real stats.

## 8. Errands and bounties

Procedural errands give an open world short goals without a quest editor:
- **Kinds as data**, each with `offer(state, slot)` returning an errand or `null`, `title`, `track`, optional `have()`
  and `pay()`: **cull** (kill N of a monster from a pool that widens with level; N = 4 + 2 · slot + level / 2),
  **gather** (bring N materials, consumed on claim), **elder** (slay a den's elite), **scout** (find a place),
  **delve** (clear a dungeon).
- **Three offers:** slot 0 cull, slot 1 alternates cull and gather, slot 2 rotates elder / scout / delve by the number of
  errands done, falling back to scout, then cull, when a kind has no target.
- **Targets are the nearest unfound**: sort candidate sites by distance from the start, filter out found ones, pick by
  `done % min(count, 2–3)`. Rewards grow with level and with the target's distance.
- Kill events count culls; `have()` is polled ~2.5×/s for derived goals (materials held, site found). Claim pays,
  counts the errand and refreshes the offers.
*Why:* rotating by a counter keeps the board varied without streaks; nearest-unfound targets lead the player outward
in order; progress derived from state survives reloads with no bookkeeping.

## 9. Stakes: death and night

- **Death drops a share of gold** (20 %, rounded down) as a **marked satchel** where the hero fell (larger, named
  "Your gold ×n"), saved in the hero record and re-placed on load. Walking over it recovers it (`recovered` event).
  Dying again before recovery replaces the old satchel (that gold is lost). No loss inside dungeons.
  *Why:* a cost that can be undone by a walk gives death weight without the frustration of a permanent loss.
- **Night raises the stakes and the pay**, driven by a continuous `night` value 0..1:
  - monsters notice from further away (aggro radius × (1 + 0.45 · night));
  - elites likelier (+8 % pack elite chance at full night);
  - better pay: gold +60 %, xp +30 % at full night;
  - `nightfall` / `daybreak` events when night crosses 0.5 (not while paused, only in the open world): a banner, a
    log line and the music change (slower, sparser, lower and darker at night: `scenewright-audio` (`references/synthesis.md`));
  - the **leash stays the same** (~24 m from home outdoors, ~60 m in dungeons), and monsters drop the chase when the
    hero reaches a safe zone or dies.
  *Why:* night as a choice (more danger, more pay) beats night as a penalty; a fixed leash lets the player always run
  home, so wider notice reads as tension, not unfairness.

## 10. Hero and item saves

Extends `references/systems.md` §2 (known sections, debounced writes, `?newgame`):
- **One record per hero plus one account record** (world seed, shared stash, hero list), each under its own key with
  a `version`. *Why:* a failed write loses one thing at most, and saving a hero never rewrites the stash.
- **Sanitize on every load**, not only on migration: missing sections → defaults, fixed-size bag and bar padded,
  tree ranks clamped to node max and unknown nodes dropped, bar slots for unlearned skills cleared, non-finite
  positions reset, level and gold clamped, the hero list keeps only heroes whose record exists. *Why:* an older,
  half-written or hand-edited record still loads instead of crashing the title screen.
- **Migrate an old format once into the new concepts** (old talents → skill points, old charms → rings with roll 1)
  and **leave the old key in place** so a rollback still finds it.
- **Export and import as a file** with a format marker; import sanitizes every hero before writing.
- Items are rolls (§5): a content change never needs a save migration.

## 11. Checks

- Unit tests on the pure rules (`tests/rpg-core.test.mjs` as a model), plus: a boss's first item is legendary or
  unique over many seeds; an old save migrates, a damaged one is repaired, export then import round-trips.
- `__check().gameplay.rpg`: hits that bypassed the pipeline (count from a wrapped damage call), builds compiled per
  second during a fight (should be near 0), tooltip vs real hit mismatch on a scripted strike (must be 0).
