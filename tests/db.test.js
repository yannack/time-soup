import test from 'node:test';
import assert from 'node:assert/strict';

import {
  AGE_TIERS,
  FAMILIARITY_TIERS,
  AUDIENCE_MODES,
  filterEntries,
  sampleEntries,
  formatCardDisplay
} from '../src/js/db.js';

function createSeededRng(seed = 42) {
  let state = seed >>> 0;
  return () => {
    state = (1664525 * state + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

const SAMPLE_DB = [
  {
    id: 'Q76',
    kind: 'person',
    name: { en: 'Barack Obama', fr: 'Barack Obama' },
    hint: { en: '44th US President', fr: '44e président des États-Unis' },
    age: 'family',
    fr: 'mainstream',
    us: 'mainstream'
  },
  {
    id: 'Q324546',
    kind: 'person',
    name: { en: 'Marco Rubio', fr: 'Marco Rubio' },
    hint: { en: 'US Senator & Secretary of State', fr: 'Homme politique américain' },
    age: 'adults',
    fr: 'expert',
    us: 'mainstream'
  },
  {
    id: 'Q111600000',
    kind: 'person',
    name: { en: 'Sarah Knafo', fr: 'Sarah Knafo' },
    hint: { en: 'French MEP', fr: 'Députée européenne française' },
    age: 'adults',
    fr: 'standard',
    us: 'none'
  },
  {
    id: 'Q192424',
    kind: 'fictional',
    name: { en: 'Cinderella', fr: 'Cendrillon' },
    hint: { en: 'Fairy tale princess', fr: 'Princesse de conte de fées' },
    age: 'kids',
    fr: 'mainstream',
    us: 'mainstream'
  },
  {
    id: 'Q42490',
    kind: 'fictional',
    name: { en: 'Asterix', fr: 'Astérix' },
    hint: { en: 'Gaulish comic hero', fr: 'Héros gaulois de BD' },
    age: 'kids',
    fr: 'mainstream',
    us: 'expert'
  },
  {
    id: 'Q11571',
    kind: 'person',
    name: { en: 'Mr. Rogers', fr: 'Fred Rogers' },
    hint: { en: 'American children TV host', fr: 'Animateur TV américain' },
    age: 'kids',
    fr: 'none',
    us: 'mainstream'
  },
  {
    id: 'Q7186',
    kind: 'person',
    name: { en: 'Marie Curie', fr: 'Marie Curie' },
    hint: { en: 'Physicist & Chemist', fr: 'Physicienne et chimiste' },
    age: 'kids',
    fr: 'mainstream',
    us: 'standard'
  }
];

test('exports expected tier and audience constants', () => {
  assert.deepEqual(AGE_TIERS, ['kids', 'family', 'adults']);
  assert.deepEqual(FAMILIARITY_TIERS, ['mainstream', 'standard', 'expert']);
  assert.deepEqual(AUDIENCE_MODES, ['fr', 'us', 'shared', 'mixed']);
});

test('Obama / Rubio / Knafo calibration works across FR, US, Shared (intersection), and Mixed (union)', () => {
  // FR Standard (adults): Obama (mainstream), Knafo (standard), Cinderella, Asterix, Marie Curie — NOT Rubio (fr=expert), NOT Mr. Rogers (fr=none)
  const frStd = filterEntries(SAMPLE_DB, { audience: 'fr', age: 'adults', difficulty: 'standard' }).map((e) => e.id);
  assert.equal(frStd.includes('Q76'), true, 'Obama included in FR standard');
  assert.equal(frStd.includes('Q111600000'), true, 'Knafo included in FR standard');
  assert.equal(frStd.includes('Q324546'), false, 'Rubio excluded from FR standard');
  assert.equal(frStd.includes('Q11571'), false, 'Mr. Rogers excluded from FR standard');

  // FR Expert (adults): Rubio now included, Mr. Rogers still excluded (none)
  const frExp = filterEntries(SAMPLE_DB, { audience: 'fr', age: 'adults', difficulty: 'expert' }).map((e) => e.id);
  assert.equal(frExp.includes('Q324546'), true, 'Rubio included in FR expert');
  assert.equal(frExp.includes('Q11571'), false, 'none tier never matches even in expert');

  // US Mainstream (adults): Obama, Rubio, Cinderella, Mr. Rogers — NOT Knafo, NOT Asterix (us=expert), NOT Marie Curie (us=standard)
  const usMain = filterEntries(SAMPLE_DB, { audience: 'us', age: 'adults', difficulty: 'mainstream' }).map((e) => e.id);
  assert.deepEqual(usMain.sort(), ['Q11571', 'Q192424', 'Q324546', 'Q76']);

  // Shared FR+US (intersection) Standard: must meet standard in BOTH FR & US -> Obama, Cinderella, Marie Curie
  const sharedStd = filterEntries(SAMPLE_DB, { audience: 'shared', age: 'adults', difficulty: 'standard' }).map((e) => e.id);
  assert.deepEqual(sharedStd.sort(), ['Q192424', 'Q7186', 'Q76']);

  // Shared FR+US Expert: Rubio and Asterix join because both are non-none in FR & US; Knafo & Mr. Rogers still excluded
  const sharedExp = filterEntries(SAMPLE_DB, { audience: 'shared', age: 'adults', difficulty: 'expert' }).map((e) => e.id);
  assert.equal(sharedExp.includes('Q324546'), true);
  assert.equal(sharedExp.includes('Q42490'), true);
  assert.equal(sharedExp.includes('Q111600000'), false);
  assert.equal(sharedExp.includes('Q11571'), false);

  // Mixed FR+US (union) Mainstream: matches FR mainstream OR US mainstream -> Obama, Rubio, Cinderella, Asterix, Mr. Rogers, Marie Curie
  const mixedMain = filterEntries(SAMPLE_DB, { audience: 'mixed', age: 'adults', difficulty: 'mainstream' }).map((e) => e.id);
  assert.equal(mixedMain.includes('Q324546'), true);
  assert.equal(mixedMain.includes('Q42490'), true);
  assert.equal(mixedMain.includes('Q11571'), true);
  assert.equal(mixedMain.includes('Q111600000'), false, 'Knafo is standard in FR, none in US');
});

test('age tiers are cumulative (kids < family < adults) and kind filtering works', () => {
  const kidsOnly = filterEntries(SAMPLE_DB, { audience: 'mixed', age: 'kids', difficulty: 'expert' }).map((e) => e.id);
  assert.deepEqual(kidsOnly.sort(), ['Q11571', 'Q192424', 'Q42490', 'Q7186']);

  const family = filterEntries(SAMPLE_DB, { audience: 'mixed', age: 'family', difficulty: 'expert' }).map((e) => e.id);
  assert.equal(family.includes('Q76'), true, 'family includes Obama');
  assert.equal(family.includes('Q324546'), false, 'family excludes adults-only Rubio');

  const fictionalOnly = filterEntries(SAMPLE_DB, {
    audience: 'mixed',
    age: 'adults',
    difficulty: 'expert',
    kinds: ['fictional']
  }).map((e) => e.id);
  assert.deepEqual(fictionalOnly.sort(), ['Q192424', 'Q42490']);
});

test('sampleEntries respects excludeIds, deterministic rng, and balances Mixed FR+US draws', () => {
  const draw1 = sampleEntries(SAMPLE_DB, 3, {
    audience: 'mixed',
    age: 'adults',
    difficulty: 'standard',
    excludeIds: new Set(['Q76']),
    rng: createSeededRng(7)
  });
  assert.equal(draw1.length, 3);
  assert.equal(draw1.some((e) => e.id === 'Q76'), false);

  const draw2 = sampleEntries(SAMPLE_DB, 3, {
    audience: 'mixed',
    age: 'adults',
    difficulty: 'standard',
    excludeIds: new Set(['Q76']),
    rng: createSeededRng(7)
  });
  assert.deepEqual(draw1.map((e) => e.id), draw2.map((e) => e.id));

  // Balanced Mixed draw on skewed pool: 10 FR-only + 10 US-only -> drawing 6 should contain both FR-only and US-only entries
  const skewed = [
    ...Array.from({ length: 10 }, (_, i) => ({
      id: `FR${i}`, kind: 'person', name: { en: `FR ${i}`, fr: `FR ${i}` }, hint: { en: '', fr: '' }, age: 'family', fr: 'mainstream', us: 'none'
    })),
    ...Array.from({ length: 10 }, (_, i) => ({
      id: `US${i}`, kind: 'person', name: { en: `US ${i}`, fr: `US ${i}` }, hint: { en: '', fr: '' }, age: 'family', fr: 'none', us: 'mainstream'
    }))
  ];
  const balanced = sampleEntries(skewed, 6, { audience: 'mixed', age: 'family', difficulty: 'mainstream', rng: createSeededRng(12) });
  const frCount = balanced.filter((e) => e.id.startsWith('FR')).length;
  const usCount = balanced.filter((e) => e.id.startsWith('US')).length;
  assert.equal(frCount, 3);
  assert.equal(usCount, 3);
});

test('formatCardDisplay shows localized primary, secondary only when names differ in Shared/Mixed modes, and respects showHint', () => {
  const cinderella = SAMPLE_DB.find((e) => e.id === 'Q192424');
  const obama = SAMPLE_DB.find((e) => e.id === 'Q76');

  // Shared mode, FR UI, different FR/EN names -> primary Cendrillon, secondary Cinderella
  assert.deepEqual(
    formatCardDisplay(cinderella, { uiLang: 'fr', audience: 'shared', showHint: true }),
    { primary: 'Cendrillon', secondary: 'Cinderella', hint: 'Princesse de conte de fées' }
  );

  // Mixed mode, EN UI -> primary Cinderella, secondary Cendrillon
  assert.deepEqual(
    formatCardDisplay(cinderella, { uiLang: 'en', audience: 'mixed', showHint: false }),
    { primary: 'Cinderella', secondary: 'Cendrillon', hint: null }
  );

  // Single-country FR mode -> no secondary name clutter
  assert.deepEqual(
    formatCardDisplay(cinderella, { uiLang: 'fr', audience: 'fr', showHint: true }),
    { primary: 'Cendrillon', secondary: null, hint: 'Princesse de conte de fées' }
  );

  // Identical names across FR/EN -> secondary is null even in Shared mode
  assert.deepEqual(
    formatCardDisplay(obama, { uiLang: 'fr', audience: 'shared', showHint: true }),
    { primary: 'Barack Obama', secondary: null, hint: '44e président des États-Unis' }
  );

  // Custom player-contributed card
  const custom = { id: 'c-1', customName: 'Tonton Jean' };
  assert.deepEqual(
    formatCardDisplay(custom, { uiLang: 'fr', audience: 'shared', showHint: true }),
    { primary: 'Tonton Jean', secondary: null, hint: null }
  );
});
