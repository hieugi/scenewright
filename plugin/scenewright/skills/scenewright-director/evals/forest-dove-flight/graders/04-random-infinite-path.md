---
type: llm
focus: trace
weight: 1
---

Each page load gives a different path (seeded, shown in the HUD, reproducible with ?seed=); the path never ends: world chunks stream in ahead and are freed behind, with a floating origin so that at t ≈ 10 h there is no jitter, precision banding or memory growth (checked with __renderAt at large t and a long run).
