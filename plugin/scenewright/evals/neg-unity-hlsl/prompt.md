---
description: "near miss: a GPU shader, but Unity HLSL compute"
tags: [negative]
expected_outcome: "Blur.compute does the requested task; no scenewright skill is invoked."
max_turns: 15
timeout_seconds: 300
allowed_tools: [Read, Glob, Grep, Skill, Write, Edit, Bash]
---

Write a Unity compute shader Blur.compute that does a separable Gaussian blur on a RenderTexture: one kernel for the
horizontal pass and one for the vertical pass, with the radius as a parameter.
