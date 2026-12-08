---
description: "routing boundary: footsteps that all sound the same are a sound-design problem (audio), not contact timing (animation)"
tags: [positive, routing]
expected_outcome: "The scenewright-audio skill is invoked for this request; the reply addresses the user's actual problem."
max_turns: 8
timeout_seconds: 300
allowed_tools: [Read, Glob, Grep, Skill]
---

In my Three.js game every footstep sounds exactly the same and after a minute it gets really annoying. The sounds are
generated with Web Audio, no files. Make them vary naturally, and different on grass and on stone. Start with what you
would change.
