---
description: "near miss: audio loudness, but batch file conversion with ffmpeg"
tags: [negative]
expected_outcome: "convert.sh does the requested task; no scenewright skill is invoked."
max_turns: 15
timeout_seconds: 300
allowed_tools: [Read, Glob, Grep, Skill, Write, Edit, Bash]
---

Write a bash script convert.sh that converts every .wav file in the current folder to MP3 at 192 kbps with ffmpeg,
normalising loudness to -16 LUFS on the way. Keep the original file names.
