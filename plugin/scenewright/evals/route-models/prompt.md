---
description: "routing: a downloaded GLB that is lying down and far too big goes to models"
tags: [positive, routing]
expected_outcome: "The scenewright-models skill is invoked for this request; the reply addresses the user's actual problem."
max_turns: 8
timeout_seconds: 300
allowed_tools: [Read, Glob, Grep, Skill]
---

I downloaded a free GLB model of a kettle for my Three.js kitchen scene. When I load it, it lies on its side, it's
about a hundred times too big, and it's 40 MB so the page loads slowly. Start with how you would fix it.
