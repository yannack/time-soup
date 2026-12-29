export const AGE_TIERS = ['kids', 'family', 'adults'];
export const FAMILIARITY_TIERS = ['mainstream', 'standard', 'expert'];
export const AUDIENCE_MODES = ['fr', 'us', 'shared', 'mixed'];

const AGE_RANK = Object.freeze({ kids: 0, family: 1, adults: 2 });
const TIER_RANK = Object.freeze({ mainstream: 0, standard: 1, expert: 2 });

function tierMatches(entryTier, targetDifficulty) {
  const rank = TIER_RANK[entryTier];
  const maxRank = TIER_RANK[targetDifficulty];
  if (rank === undefined || maxRank === undefined) return false;
  return rank <= maxRank;
}

function ageMatches(entryAge, targetAge) {
  const rank = AGE_RANK[entryAge];
  const maxRank = AGE_RANK[targetAge];
  if (rank === undefined || maxRank === undefined) return false;
  return rank <= maxRank;
}

function shuffleWithRng(items, rng = Math.random) {
  const arr = items.slice();
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  return arr;
}

export function filterEntries(
  entries,
  { audience = 'shared', age = 'family', difficulty = 'standard', kinds = null } = {}
) {
  const kindSet = Array.isArray(kinds) && kinds.length > 0 ? new Set(kinds) : null;
  return entries.filter((entry) => {
    if (!ageMatches(entry.age, age)) return false;
    if (kindSet && !kindSet.has(entry.kind)) return false;

    const matchFr = tierMatches(entry.fr, difficulty);
    const matchUs = tierMatches(entry.us, difficulty);

    switch (audience) {
      case 'fr':
        return matchFr;
      case 'us':
        return matchUs;
      case 'shared':
        return matchFr && matchUs;
      case 'mixed':
        return matchFr || matchUs;
      default:
        return false;
    }
  });
}

export function sampleEntries(
  entries,
  count,
  {
    audience = 'shared',
    age = 'family',
    difficulty = 'standard',
    kinds = null,
    excludeIds = null,
    rng = Math.random
  } = {}
) {
  const exclude =
    excludeIds instanceof Set
      ? excludeIds
      : Array.isArray(excludeIds)
        ? new Set(excludeIds)
        : null;

  const eligible = filterEntries(entries, { audience, age, difficulty, kinds }).filter(
    (entry) => !exclude || !exclude.has(entry.id)
  );

  if (count <= 0 || eligible.length === 0) return [];
  const limit = Math.min(count, eligible.length);

  if (audience === 'mixed') {
    const frOnly = [];
    const usOnly = [];
    const both = [];
    for (const entry of eligible) {
      const mFr = tierMatches(entry.fr, difficulty);
      const mUs = tierMatches(entry.us, difficulty);
      if (mFr && mUs) both.push(entry);
      else if (mFr) frOnly.push(entry);
      else if (mUs) usOnly.push(entry);
    }

    const buckets = [
      shuffleWithRng(frOnly, rng),
      shuffleWithRng(usOnly, rng),
      shuffleWithRng(both, rng)
    ].filter((b) => b.length > 0);

    const picked = [];
    let cursor = 0;
    while (picked.length < limit && buckets.some((b) => b.length > 0)) {
      const bucket = buckets[cursor % buckets.length];
      if (bucket.length > 0) {
        picked.push(bucket.pop());
      }
      cursor++;
    }
    return shuffleWithRng(picked, rng);
  }

  return shuffleWithRng(eligible, rng).slice(0, limit);
}

export function formatCardDisplay(
  card,
  { uiLang = 'en', audience = 'shared', showHint = false } = {}
) {
  if (!card) return { primary: '', secondary: null, hint: null };

  if (card.customName && !card.name) {
    return {
      primary: String(card.customName).trim(),
      secondary: null,
      hint: null
    };
  }

  const lang = uiLang === 'fr' ? 'fr' : 'en';
  const otherLang = lang === 'fr' ? 'en' : 'fr';

  const primary = String(card.name?.[lang] || card.name?.[otherLang] || card.customName || '').trim();
  const otherName = String(card.name?.[otherLang] || '').trim();

  const showDual = audience === 'shared' || audience === 'mixed';
  const secondary =
    showDual && otherName && otherName.toLowerCase() !== primary.toLowerCase()
      ? otherName
      : null;

  const rawHint = showHint ? card.hint?.[lang] || card.hint?.[otherLang] || '' : '';
  const hint = rawHint && String(rawHint).trim() ? String(rawHint).trim() : null;

  return { primary, secondary, hint };
}
