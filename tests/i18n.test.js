import test from 'node:test';
import assert from 'node:assert/strict';

import { SUPPORTED_LANGS, TRANSLATIONS, t } from '../src/js/i18n.js';

test('i18n has full key parity between EN and FR and interpolates parameters', () => {
  assert.deepEqual(SUPPORTED_LANGS, ['en', 'fr']);
  const enKeys = Object.keys(TRANSLATIONS.en).sort();
  const frKeys = Object.keys(TRANSLATIONS.fr).sort();
  assert.ok(enKeys.length >= 40, 'should have comprehensive UI dictionary');
  assert.deepEqual(enKeys, frKeys, 'EN and FR dictionaries must have identical keys');

  // Verify placeholder interpolation works cleanly in both languages
  const enLeft = t('en', 'cardsLeft', { count: 12 });
  const frLeft = t('fr', 'cardsLeft', { count: 12 });
  assert.equal(enLeft.includes('12'), true);
  assert.equal(frLeft.includes('12'), true);
});
