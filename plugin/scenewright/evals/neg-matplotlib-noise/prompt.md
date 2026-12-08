---
description: "near miss: procedural noise, but as a matplotlib plot"
tags: [negative]
expected_outcome: "noise_plot.py does the requested task; no scenewright skill is invoked."
max_turns: 15
timeout_seconds: 300
allowed_tools: [Read, Glob, Grep, Skill, Write, Edit, Bash]
---

Write a Python script noise_plot.py that generates a 256x256 Perlin-style noise field with numpy and saves it as a
heatmap PNG with matplotlib, with a colour bar. No other libraries.
