import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const DATA_PATH = path.resolve(import.meta.dirname, '../src/data/names.json');
const DB = JSON.parse(fs.readFileSync(DATA_PATH, 'utf8'));

test('names.json kids (7+) pool includes authoritative FR/US school canon and kid-friendly characters (incl. Malfoy & Dooku)', () => {
  const kids = DB.entries.filter((e) => e.age === 'kids');
  assert.ok(kids.length >= 160, `Expected >= 160 kids entries, got ${kids.length}`);

  const kidsNames = new Set(kids.flatMap((e) => [e.name.en.toLowerCase(), e.name.fr.toLowerCase()]));
  const mustHaveKids = [
    'marie curie', 'albert einstein', 'wolfgang amadeus mozart', 'napoleon bonaparte',
    'charlie chaplin', 'george washington', 'martin luther king jr.', 'rosa parks',
    'amelia earhart', 'jeanne d\'arc', 'louis xiv', 'vercingétorix', 'charlemagne',
    'draco malfoy', 'count dooku', 'asterix', 'cinderella', 'spider-man', 'pikachu'
  ];
  for (const name of mustHaveKids) {
    assert.equal(kidsNames.has(name), true, `Expected "${name}" to be in 7+ (kids)`);
  }

  // Secondary anime side characters should not sit in 7+
  assert.equal(kidsNames.has('itachi uchiha'), false, 'Itachi Uchiha belongs in family (12+), not kids (7+)');
});

test('names.json aligns 12+ (family) to teen/school culture and 16+ (adults) to older-gen, niche, and specialist figures', () => {
  const byName = new Map();
  for (const e of DB.entries) {
    byName.set(e.name.en.toLowerCase(), e);
    byName.set(e.name.fr.toLowerCase(), e);
  }

  const mustBeFamily = [
    'alfred hitchcock', 'franz schubert', 'francisco goya', 'antonio vivaldi',
    'raphael', 'rembrandt', 'victoria', 'john f. kennedy', 'agatha christie',
    'charles dickens', 'ana de armas', 'lorie', 'laury thilleman', 'itachi uchiha'
  ];
  for (const name of mustBeFamily) {
    const entry = byName.get(name);
    if (entry) {
      assert.equal(entry.age, 'family', `Expected "${entry.name.en}" to be family (12+) (got ${entry.age})`);
    }
  }

  const mustBeAdults = [
    'friedrich nietzsche', 'martin heidegger', 'omar khayyám', 'kahlil gibran',
    'matsuo bashō', 'rabindranath tagore', 'lord byron', 'ovid',
    'john xxiii', 'sergei eisenstein', 'heinrich heine',
    'edward elgar', 'abbas kiarostami', 'cecil b. demille',
    'malcolm-jamal warner', 'richard coles', 'humphrey bogart', 'béla bartók'
  ];
  for (const name of mustBeAdults) {
    const entry = byName.get(name);
    if (entry) {
      assert.equal(entry.age, 'adults', `Expected "${entry.name.en}" to be adults (16+) (got ${entry.age})`);
    }
  }
});
