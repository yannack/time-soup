import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import { resolveBackAction, shouldCloseModalBackdrop } from '../src/js/navigation.js';

const ROOT = path.resolve(import.meta.dirname, '..');

test('resolveBackAction unwinds overlays and app screens cleanly without breaking active turns', () => {
  // Open modal always closes first, regardless of underlying view
  assert.deepEqual(
    resolveBackAction({ modalOpen: true, hostContribOpen: false, view: 'home', gamePhase: null }),
    { type: 'close_modal' }
  );

  // Open host contributor panel inside Setup closes before leaving Setup
  assert.deepEqual(
    resolveBackAction({ modalOpen: false, hostContribOpen: true, view: 'setup', gamePhase: null }),
    { type: 'close_host_contrib' }
  );

  // Rules -> Setup -> Home
  assert.deepEqual(
    resolveBackAction({ modalOpen: false, hostContribOpen: false, view: 'rules', gamePhase: null }),
    { type: 'set_view', view: 'setup' }
  );
  assert.deepEqual(
    resolveBackAction({ modalOpen: false, hostContribOpen: false, view: 'setup', gamePhase: null }),
    { type: 'set_view', view: 'home' }
  );

  // Active timed turn blocks accidental back exit
  assert.deepEqual(
    resolveBackAction({ modalOpen: false, hostContribOpen: false, view: 'game', gamePhase: 'turn_active' }),
    { type: 'block_active_turn' }
  );

  // Between turns / recap / game over safely returns to Home (session stays resumable)
  assert.deepEqual(
    resolveBackAction({ modalOpen: false, hostContribOpen: false, view: 'game', gamePhase: 'turn_ready' }),
    { type: 'set_view', view: 'home' }
  );
  assert.deepEqual(
    resolveBackAction({ modalOpen: false, hostContribOpen: false, view: 'guest', gamePhase: null }),
    { type: 'set_view', view: 'home' }
  );
  assert.deepEqual(
    resolveBackAction({ modalOpen: false, hostContribOpen: false, view: 'home', gamePhase: null }),
    { type: 'stay_home' }
  );
});

test('shouldCloseModalBackdrop only closes when clicking backdrop itself, never blocking modal buttons like X', () => {
  const backdrop = { id: 'backdrop' };
  const closeBtn = { id: 'close-btn' };
  assert.equal(shouldCloseModalBackdrop(backdrop, backdrop), true);
  assert.equal(shouldCloseModalBackdrop(closeBtn, backdrop), false);

  // Ensure app.js no longer uses inline onclick="event.stopPropagation()" on modal-sheet
  const appSrc = fs.readFileSync(path.join(ROOT, 'src/js/app.js'), 'utf8');
  assert.equal(appSrc.includes('stopPropagation()'), false, 'modal-sheet must not block clicks on modal buttons');
});

test('sw.js uses Firefox-safe fetch(request.url, ...) instead of fetch(navigateRequest, init)', () => {
  const swSrc = fs.readFileSync(path.join(ROOT, 'src/sw.js'), 'utf8');
  assert.equal(
    /fetch\(\s*request\s*,/.test(swSrc),
    false,
    'sw.js must not call fetch(request, init) on navigate Requests (throws TypeError in Firefox PWA refresh)'
  );
  assert.equal(
    swSrc.includes('fetch(request.url'),
    true,
    'sw.js should fetch via request.url with safe init options'
  );
});
