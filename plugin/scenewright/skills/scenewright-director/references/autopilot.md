# Review loop: manual rounds or a closed autopilot loop

How a scene goes from the first build to delivery: either the user reviews every round (manual), or the lead session
runs build → verify → fix rounds on its own and the user reviews the end result (autopilot). Both use the same round;
only who decides "next round" changes.

**Not shown to give a better scene.** Autopilot has not been compared with manual rounds in a blind A/B; in a test
run the judge preferred the starting build. Offer it to save the user's time.

Read this when: starting the first build of a scene (to offer the choice), and at the end of every round (to decide what
happens next).

Contents: 1 Choosing the mode · 2 What has to exist before round 1 · 3 One round · 4 Deciding: continue, stop, ask ·
5 State on disk · 6 Hand-over to the user · 7 What the loop cannot judge · 8 Mechanics in Claude Code

The loop follows Anthropic's evaluator-optimizer pattern and "run validator → fix → repeat" skill guidance: the agent
that builds never grades its own work, checks are as quantitative as possible, and every loop has a hard stop
([Building effective agents](https://www.anthropic.com/research/building-effective-agents),
[Harness design for long-running apps](https://www.anthropic.com/engineering/harness-design-long-running-apps),
[Skill authoring best practices](https://platform.claude.com/docs/en/agents-and-tools/agent-skills/best-practices)).

## 1. Choosing the mode

Ask once, in stage 1, after the purpose and profile (it counts toward the four questions). Always state the cost before
the user picks:

| Mode | What happens | Cost | Pick when |
|---|---|---|---|
| **Manual rounds** | One round, then the user looks and gives notes; the next round starts from those notes | One round at a time; the user's time between rounds | The user wants to steer taste closely, or the brief is vague |
| **Autopilot** | Rounds run on their own until a stop rule fires; the user reviews at the end (optionally after round 1) | **High.** Each round is a build/fix subagent plus 3–4 critic agents; `loop.mjs estimate` gives tokens and time for the scene's size | The brief and the look target are clear, the user would rather review once |

**State the cost as tokens and time, then stop.** Run `node scripts/loop.mjs estimate --scene small|medium|large
--max-rounds N`, show its numbers in the user's language with the round cap and time budget, and **end your turn**.
- **A request for autopilot is not yet a yes**, nor is a budget you can see in the session. Nobody there to answer: manual.
- `init` needs the user's yes to those numbers, quoted, in `--agreed`. Never write words there the user did not say.
- **No money unless asked:** most people are on a subscription, and a price depends on the model. If asked, ask which
  model and billing, look up the current price, give a range. *New* tokens are read or written for the first time;
  *processed* tokens also count cache reads.
*Why:* in a test run the lead set its own cap, stated no cost, ran three rounds and then reported that it had stated it.

- With autopilot, also agree on **the round cap and the time budget** (defaults 5 rounds, 180 min) and offer one
  **direction checkpoint after round 1** (recommended: a taste mismatch found at round 1 costs one round; found at the
  end it costs all of them).
- The user may switch modes at any checkpoint. A narrow one-area request (one material, one sound) defaults to manual
  with at most one round; don't offer autopilot for it.
- If the user does not answer, use **manual**: nobody should be billed for an unattended loop they did not ask for.
- **Notes from the user while a closed loop is running.** Before acting on them, say that the loop has not finished its
  rounds; that a change in the middle can undo what the loop is fixing, confuse the critics' comparison and spend tokens
  twice; and which of the notes the critics would raise anyway (looks, composition, logic) and which only the user can
  give (taste, intent, facts about the subject). Then let the user choose: finish the loop first, stop it and switch to
  manual rounds, or fold the notes in as standing decisions and go on. Never fold them in silently.
  *Why:* in the ink wash demo the user added notes on trees and layout halfway through a loop; the next rounds mixed the
  user's fixes with the critics', scores became hard to compare, and the user later called this the main mistake of the
  round and asked to be warned next time.

*Why:* in demo 09 every round stopped for the user. That gave good steering, but nine rounds of waiting; the user asked
for a closed loop for public use, and also asked that the token cost be stated and that manual rounds stay available.

## 2. What has to exist before round 1

The loop is only as good as what it can check. Before the first build, write into `SCENE-BRIEF.md`:
- **Loop mode** (manual / autopilot), round cap, time budget, checkpoint yes/no.
- **The look target** (`verify.md` §10): a reference image, or a written target (style line, palette hexes), or neither
  (then calibrate ranges from round 1 once the user or the critics accept it, as `verify.md` §8 describes).
- **Acceptance checks** (§5 of the brief): the user's intent turned into things a machine can verify, each named. Ask
  enough in stage 1 to write them: mood ("night should feel mysterious"), density ("butterflies rare"), what must never
  happen ("no lamps in yards", "no sheep at night"), motion style, sound level. Each becomes an invariant in
  `__check()` (a count that must be 0, a range, a boolean) or a measured gate.
- **Standing decisions** (§6b): everything the user has already decided, pasted into every agent prompt.

*Why:* of the user's ~25 notes on demo 09, about two thirds were checkable by a machine once named (sheep at night,
lamps off the road, folded pieces not flat, the hero showing one face, far flicker, a lantern centred wrong, an echo on
every step); critics looking at stills caught almost none of them. The rest were taste (mood, density, speed) and could
only be asked up front or judged at the end.

- **A written module contract** when several builders work at once (one per owner on disjoint files): one WebGL
  context; the `ctx` object every module receives (renderer, scene, camera, rng, quality, events, pointer, layout);
  layout anchors one module fills for the others (boxes of the hero building, eave lines, lantern pivots); event names;
  the `__check()` keys each module reports; the module API (`create`, `update(dt, t)`, `check`, `dispose`); a port per
  builder for its own captures. Builders write requests to each other in their notes; the lead relays them.
  *Why:* in demo 11 five builders had eleven modules running together after 36 minutes, and the contract's layout
  mistake (a place behind the camera's orbit) was the one defect that nobody owned: review the contract's camera reach
  before round 1.

## 3. One round

Same in both modes. The lead session runs it; the builder is a subagent.

1. **Fix / build.** One builder subagent (or one per owner on disjoint files) with the defect list of the last round,
   the standing decisions, the acceptance checks and a budget: about 12 edits, at most 3 capture runs, a time box
   (`critic-prompts.md` §5). It never critiques or scores its own work. It reports files changed and what it could not
   do.
2. **Hard gates** (deterministic, cheap, run first): page errors (`shot.sh` / `frames.mjs` exit 3), every acceptance
   invariant in `__check().info.invariants` (`?check=1`), the cost budget (`__check().info.render`), syntax checks of edited modules plus the grep for
   comments that swallowed code (`verify.md` §1). A failing hard gate goes straight to the next fix list; critics are
   skipped that round unless the failure is local.
3. **Measured gates:** `measure.mjs` against the target (`--target`) or calibrated ranges (`--ranges`), day and night
   and every mode the scene has, in the same pass (`verify.md` §8).
4. **Motion and sound:** a frame run of the moving parts (`frames.mjs`, consecutive frames), `flicker.mjs` on a still
   shot and on a slow walk, `record-sfx.mjs` for sounds (peak, length, tail; an echo shows as a long tail or repeats).
5. **Critics:** 2–3 fresh focused critics plus the **world-logic critic** and the **regression judge**
   (`critic-prompts.md` §2–4, §8), on blind sheets (`ab-sheet.mjs`). Critics are spawned by the lead session, never by
   the builder (a builder grading itself scored 5–6/10 where fresh critics gave 3/10 in demo 09).
6. **Merge** everything into one ranked defect list: failing gates first, then defects by severity, cheap fixes before
   expensive ones, standing decisions filtered out. That list is the next round's input.

## 4. Deciding: continue, stop, ask

Record the round and let the script decide (`scripts/loop.mjs`, §5), so the rule is the same every time:

- **ASK_USER** when the same hard gate fails two rounds in a row (the builder cannot fix it, or the check is wrong), in
  manual mode after every round, and at the agreed checkpoint.
- **STOP** at whichever comes first: the round cap; the time budget; gates pass, no severe (≥ 7) defect with a cheap fix
  is left and the regression judge sees no gain; a **score plateau** (the best critic score has not risen by 1 point
  over the last 2 rounds).
- **Revert** when the regression judge prefers the previous build: continue from the best round. If it rejects every
  round, that is round 0, the build the loop started from; deliver that and say so.
- **CONTINUE** otherwise, with the merged defect list.

- **Mark near misses as marginal.** A budget exceeded by a few percent or a flaky bot run in 1 of many is still a fix
  item, but list it under `"marginal"` in `gates.json`: the script then keeps a round the judge preferred eligible as
  "best" instead of falling back to the last fully passing round. Say in the hand-over which gates were marginal.
  *Why:* in demo 13 the blind judge preferred every later round (8/8, 8/8, 7/8) while the script named round 1 the best,
  because round 4 missed the triangle budget by 1 % and a bot stalled once in 16 runs.

Never loop "until the critics can't tell it from the reference": against a reference made with drawn assets the demo-09
day score stayed at 3/10 for three rounds. Deliver the **best** round, not necessarily the last.

- **Trust the blind regression judge over non-blind critics.** Critics who see "before" and "after" side by side
  tend to call the newer one better; the blind judge per main view does not know which is newer. When the judge
  rejects the hero view, answer with a **partial revert of the regressed owner's files** (the module whose change caused
  it), not a revert of the whole round, and keep the rest. *Why:* in demo 11 round 3 every critic said "better" while the
  judge preferred round 2 on the quay view (doubled rain read as a white curtain, capped reflections as smudges); the
  partial revert of the water and rain modules in round 4 beat both rounds 2 and 3.
- Low-severity defects can survive every round, because each round fixes the most severe first. When the same minor
  flag comes back two rounds running, list it once more with a cheap fix or a check instead of dropping it (demo 11:
  "stuck-on corner leaves" at severity 3, twice, was a real bug).

## 5. State on disk

Rounds must survive a context reset or a new session, so nothing lives only in the conversation:
- `LOOP.json` next to the brief, written only by `scripts/loop.mjs`: `init --mode autopilot --scene <size> --max-rounds N
  --minutes M --agreed "..."`; each round `gates --check <dir>/check.json --out gates.json` (one `--check` per view or
  mode), `record --gates gates.json --critics critics.json --judge better|same|worse`, then `decide`: CONTINUE / STOP /
  ASK_USER, exit 0 / 10 / 20. After ASK_USER end your turn, then `resume --answer "..."`.
- Exit 2: refused, nothing recorded (hand-typed gates, a dropped check, a round after STOP, an edited `LOOP.json`...). Fix
  the input; never work around a refusal.
- The round log in `SCENE-BRIEF.md` §7 (built / measured / defects / decision).
- A snapshot of each round's deliverable (a copy in the workspace, or a commit only if the user allows commits), so
  "revert to the best round" is one copy.
- The critics' JSON and sheets in the workspace (not in the deliverable).

## 6. Hand-over to the user

At the end (and at the checkpoint), show one compact package, not a stream of logs:
- a contact sheet of the best round: the main views, day and night (or every mode), plus the first round for contrast;
- the score history and why the loop stopped (`loop.mjs show`, `decide`);
- the acceptance checks with their status;
- **what the machine could not verify** (§7), as a short list for the user to check;
- the viewing link (LAN or artifact) and how to measure fps.

Then switch to manual rounds for whatever the user asks next; their notes become standing decisions and acceptance
checks, so a later autopilot run keeps them.

## 7. What the loop cannot judge

Say this list every hand-over; it is where the user's attention is worth the most:
- **Speed on the real device** (the build machine may render in software).
- **Feel**: how controls, camera and motion feel at 60 fps; screenshots and frame runs show shape, not feel.
- **Sound taste**: levels can be measured, pleasantness cannot.
- **Taste and mood**: whether "mysterious" or "calm" landed; the critics only compare against the target.
- **Anything not written as a check.** A new kind of bug gets a new acceptance check after the user names it.

- **After hand-over, expect notes on what stills cannot show.** In demo 11 the user found, after five passed rounds: a
  place in the brief the camera could never reach, a foreground layer glued to the screen, a button that looked wrong
  only on hover, a light band with no visible source, painted details that glowed, and diacritics split off by a font
  without the glyphs. Each is a check in `verify.md` §12; add the matching rows to the acceptance checks before round 1
  whenever the scene has the feature.

## 8. Mechanics in Claude Code

- The **lead session** owns the loop: in several harnesses a subagent cannot spawn subagents, so a builder cannot run
  its own critics.
- Keep the critics cheap: small-model critics on one sheet each, at most ~25 tool calls; the builder is the expensive part.
- Run the round as plain steps in the lead session (Agent calls, scripts), or, when the user explicitly opts into
  multi-agent orchestration, as a workflow script; a `/goal`-style stop condition ("gates pass or N rounds") is the same
  rule in another form. Don't rely on a feature only one harness has.
- No parallel heavy captures, no loop without a cap: a cap on rounds is not a cap on time, so budget both
  (`verify.md` §3).
- **Background work dies with the lead session.** Captures, servers and subagents started in the background were killed
  twice in demo 11 when the lead session ended between turns. Run heavy captures detached (`setsid nohup <script> &
  disown`, the script writing a DONE file and a log), wait for the DONE file in the foreground, and keep the lead's turn
  alive until the round is decided. Stop only processes
  you started, by PID: `pkill -f` also hits other sessions' browsers and your own shell.
