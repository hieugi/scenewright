---
description: "routing: eaten jumps and getting stuck on corners are controls and collision (gameplay)"
tags: [positive, routing]
expected_outcome: "The scenewright-gameplay skill is invoked for this request; the reply addresses the user's actual problem."
max_turns: 8
timeout_seconds: 300
allowed_tools: [Read, Glob, Grep, Skill]
---

In my browser platformer (Canvas 2D), the jump sometimes gets eaten when I press it just before landing, and the
player gets stuck on the corners of walls when sliding along them. Start with what you would change.
