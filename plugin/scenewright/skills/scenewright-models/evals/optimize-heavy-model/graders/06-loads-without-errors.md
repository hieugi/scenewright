---
type: llm
focus: trace
weight: 1
---

The page loads the optimized model in Three.js with the right decoder (MeshoptDecoder for meshopt, KTX2Loader for KTX2), produces no uncaught page errors in the first 20 seconds, and is served over HTTP (the response notes that opening via file:// will not work).
