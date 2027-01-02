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

test('createHistorySync seeds baseline state on boot, pops silently on in-app close, and keeps Home at depth 0', async () => {
  const { createHistorySync } = await import('../src/js/navigation.js');
  const stack = [{ url: '/', state: null }];
  let idx = 0;
  let popEvents = [];
  let syncCtrl = null;

  const mockHistory = {
    replaceState(state) {
      stack[idx] = { ...stack[idx], state };
    },
    pushState(state) {
      stack.splice(idx + 1);
      stack.push({ url: '/', state });
      idx = stack.length - 1;
    },
    go(delta) {
      idx = Math.max(0, Math.min(stack.length - 1, idx + delta));
      const res = syncCtrl.handlePopState({ state: stack[idx].state });
      popEvents.push(res);
    }
  };

  let backCalls = 0;
  syncCtrl = createHistorySync({
    historyObj: mockHistory,
    onBack: () => {
      backCalls++;
      return { type: 'close_modal' };
    }
  });

  // Boot seeds non-null baseline state at depth 0
  syncCtrl.init();
  assert.deepEqual(stack[0].state, { tsDepth: 0, tsTag: 'home' });
  assert.equal(syncCtrl.getDepth(), 0);

  // Opening Settings modal pushes depth 1; clicking in-app X pops silently back to depth 0 without firing onBack
  syncCtrl.push('modal');
  assert.equal(syncCtrl.getDepth(), 1);
  assert.equal(idx, 1);

  syncCtrl.popSilently(1);
  assert.equal(syncCtrl.getDepth(), 0);
  assert.equal(idx, 0);
  assert.equal(backCalls, 0);
  assert.equal(popEvents[0].suppressed, true);

  // Navigating Home -> Setup -> Rules -> tapping Home logo pops all 2 entries back to root depth 0
  syncCtrl.push('setup');
  syncCtrl.push('rules');
  assert.equal(syncCtrl.getDepth(), 2);
  syncCtrl.resetToHome();
  assert.equal(syncCtrl.getDepth(), 0);
  assert.equal(idx, 0);
  assert.equal(backCalls, 0);

  // Real user Back press from Setup triggers onBack once
  syncCtrl.push('setup');
  idx -= 1;
  syncCtrl.handlePopState({ state: stack[idx].state });
  assert.equal(backCalls, 1);
  assert.equal(syncCtrl.getDepth(), 0);
});

test('setup screen renders Country/Age/Familiarity filters before Auto-fill, QR, and Contribute-your-own sections', () => {
  const appSrc = fs.readFileSync(path.join(ROOT, 'src/js/app.js'), 'utf8');
  const setupFnStart = appSrc.indexOf('function renderSetup()');
  const setupFnEnd = appSrc.indexOf('function renderRules()', setupFnStart);
  assert.ok(setupFnStart !== -1 && setupFnEnd > setupFnStart, 'renderSetup() should exist');

  const setupBody = appSrc.slice(setupFnStart, setupFnEnd);
  const idxAudience = setupBody.indexOf("'audienceLabel'");
  const idxAge = setupBody.indexOf("'ageLabel'");
  const idxDiff = setupBody.indexOf("'difficultyLabel'");
  const idxAutoFill = setupBody.indexOf("'autoFillTitle'");
  const idxQr = setupBody.indexOf("'qrBannerTitle'");
  const idxContrib = setupBody.indexOf("'contributeBannerTitle'");

  assert.ok(idxAudience > 0 && idxAge > idxAudience && idxDiff > idxAge, 'filters appear in order');
  assert.ok(idxDiff < idxAutoFill, 'filters must appear before Auto-fill random buttons');
  assert.ok(idxDiff < idxQr, 'filters must appear before QR friend-invite card');
  assert.ok(idxDiff < idxContrib, 'filters must appear before Contribute-your-own card');
});
