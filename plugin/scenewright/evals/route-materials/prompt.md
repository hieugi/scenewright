---
description: "routing boundary: a surface that looks like plastic is a materials problem, not lighting"
tags: [positive, routing]
expected_outcome: "The scenewright-materials skill is invoked for this request; the reply addresses the user's actual problem."
max_turns: 8
timeout_seconds: 300
allowed_tools: [Read, Glob, Grep, Skill]
---

The wooden dining table in my Three.js scene looks like shiny plastic, and from up close the wood grain repeats in an
obvious pattern. Make it look like real oiled oak, generated in code (I don't want to use texture images). Start with
what you would change.
