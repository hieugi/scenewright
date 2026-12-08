---
description: "routing: one code-generated area (a meadow) goes to procedural, not the lead skill"
tags: [positive, routing]
expected_outcome: "The scenewright-procedural skill is invoked for this request; the reply addresses the user's actual problem."
max_turns: 8
timeout_seconds: 300
allowed_tools: [Read, Glob, Grep, Skill]
---

I already have a Three.js scene with a hilly terrain mesh. Add a meadow to it: thousands of grass blades and some
wildflower clumps scattered over the hills, all generated in code with no image or model files, and swaying a little
in the wind. Start by telling me how you will build it.
