# Recipes — scenewright-animation

Read this when: you are building one specific object or effect and want a proven recipe for it. Open only the recipe
whose keywords match; general principles stay in the topic files under `references/`.

Each recipe is one file of at most 80 lines with the same sections: **When to use**, **Principle and why**,
**Minimal code**, **Knobs**, **Cost**, **Pitfalls**, **How to verify**. Numbers in a recipe are starting points: tune
them in the scene's own check rounds, never treat them as a fixed look. Cost is for an integrated-GPU laptop at
DPR ≤ 1.5: low (well under 1 ms), medium (1–3 ms), high (more; small screen areas only).

| Recipe | Keywords | What it gives | Cost |
|---|---|---|---|
| [page-bend](page-bend.md) | book page, card flex, ticket, paper flap, sign, hover bend, page turn | Two damped springs (curl, twist) driving a length-preserving arc bend in the vertex shader | low |
| [wave-equation-cloth-card](wave-equation-cloth-card.md) | cloth card, banner, flag, noren, curtain panel, fabric tile, wind ripple | Height-field cloth from the discrete wave equation with separable wind and a pointer brush | low |
