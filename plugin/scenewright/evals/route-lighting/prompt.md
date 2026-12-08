---
description: "routing boundary: flat look, floating furniture and black corners are lighting, not materials"
tags: [positive, routing]
expected_outcome: "The scenewright-lighting skill is invoked for this request; the reply addresses the user's actual problem."
max_turns: 8
timeout_seconds: 300
allowed_tools: [Read, Glob, Grep, Skill]
---

My Three.js living-room scene looks flat and dull. The sofa seems to float because its shadow doesn't touch the floor,
the corners are pitch black, and the window light looks pasted on. The materials are fine, I think. Start with what
you would check first.
