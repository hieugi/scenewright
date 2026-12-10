// Tests for scenewright-director scripts/lib/ready.mjs: a page is captured only once it says it is ready, or, when it
// never says, after a grace period from its load event.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readyVerdict } from '../plugin/scenewright/skills/scenewright-director/scripts/lib/ready.mjs';

const at = (o) => readyVerdict({ ready: undefined, hasRenderAt: true, loaded: true, sinceLoadMs: 0, ...o });

test('__ready true is ready at once; false always waits', () => {
  assert.equal(at({ ready: true, hasRenderAt: false, loaded: false }), 'ready');
  assert.equal(at({ ready: false, sinceLoadMs: 1e6 }), null);
});

test('hooks defined but no __ready yet: wait for the grace after load, then accept with a warning verdict', () => {
  assert.equal(at({ sinceLoadMs: 100 }), null, 'the race that captured frame 0 for every prop on a landing-page hero');
  assert.equal(at({ sinceLoadMs: 3500 }), 'no-ready');
  assert.equal(at({ loaded: false, sinceLoadMs: 1e6 }), null);
  assert.equal(at({ hasRenderAt: false, sinceLoadMs: 1e6 }), null);
});
