---
description: "routing boundary: footsteps that play late relative to the foot landing are contact timing (animation), not sound design (audio)"
tags: [positive, routing]
expected_outcome: "The scenewright-animation skill is invoked for this request; the reply addresses the user's actual problem."
max_turns: 8
timeout_seconds: 300
allowed_tools: [Read, Glob, Grep, Skill]
---

My character's walk cycle in Three.js plays its footstep sounds a beat after the foot visibly hits the ground, and
when she runs the steps drift completely out of sync. The sounds themselves are fine. Start with what you would
change.
