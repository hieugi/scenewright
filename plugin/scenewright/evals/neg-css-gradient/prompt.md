---
description: "near miss: a 'shader demo' look asked for in plain CSS"
tags: [negative]
expected_outcome: "hero.css does the requested task; no scenewright skill is invoked."
max_turns: 15
timeout_seconds: 300
allowed_tools: [Read, Glob, Grep, Skill, Write, Edit, Bash]
---

For my landing page I want an animated background like the soft drifting colour blobs you see in WebGL shader demos,
but in plain CSS with no canvas and no JavaScript. Purple, coral and a little teal. Save it as hero.css, styling a
.hero class.
