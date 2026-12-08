---
description: "near miss: Blender and a 3D model, but offline renders for a shop, not a web scene"
tags: [negative]
expected_outcome: "turntable.py does the requested task; no scenewright skill is invoked."
max_turns: 15
timeout_seconds: 300
allowed_tools: [Read, Glob, Grep, Skill, Write, Edit, Bash]
---

Write a Blender Python script turntable.py that opens product.blend, adds a camera orbiting the product, and renders a
36-frame turntable to PNG files (one every 10 degrees) for my online shop listing. It should run with blender -b.
