---
description: "use case: a short promo video assembled from several HTML/WebGL scenes with transitions goes to the lead skill"
tags: [positive, routing, use-case]
expected_outcome: "The scenewright-director skill is invoked; the plan renders frames at exact times rather than screen-recording, and covers transitions and both aspect ratios."
max_turns: 8
timeout_seconds: 300
allowed_tools: [Read, Glob, Grep, Skill]
---

I need a 30-second promo video for social media made from four animated scenes I'll build as web pages (a 3D scene, a
little rocket flying past planets, then a title card), with smooth transitions between them, captions and music. I need
it as an MP4 in landscape and in vertical for phones. How would you make it? Start with the plan.
