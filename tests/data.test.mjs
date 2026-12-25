import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { MUSCLES, MUSCLE_BY_ID } from '../src/data/muscles.js';
import { EXERCISES, EXERCISE_BY_ID } from '../src/data/exercises.js';
import { rankFor, scoreParts, musclesFor } from '../src/data/ranking.js';

const contract = readFileSync(new URL('../docs/exercise-contract.md', import.meta.url), 'utf8');
const sections = [...contract.matchAll(/^(Chest|Back|Shoulders|Arms|Legs|Core and neck): (.+)$/gm)];
const expected = sections.flatMap(([, category, ids]) => ids.split(', ').map((id) => ({ id: id.trim(), category })));
const inRange = (v, max) => Number.isFinite(v) && v >= 0 && v <= max;
const position = (muscle, id) => {
  const i = rankFor(muscle).findIndex((r) => r.exercise.id === id);
  return i < 0 ? Infinity : i;
};
const above = (muscle, a, b) => assert.ok(position(muscle, a) < position(muscle, b), `${muscle}: ${a} should beat ${b}`);
const topIn = (muscle, n, allowed) => {
  for (const { exercise } of rankFor(muscle).slice(0, n)) {
    assert.ok(allowed.includes(exercise.id), `${muscle}: ${exercise.id} should not be in the top ${n}`);
  }
};

test('ids, order and categories match the contract', () => {
  assert.equal(expected.length, 66);
  assert.deepEqual(EXERCISES.map(({ id, category }) => ({ id, category })), expected);
  for (const e of EXERCISES) assert.equal(EXERCISE_BY_ID[e.id], e);
});

test('records are complete and in range', () => {
  const equipment = ['Barbell', 'Dumbbells', 'Cable', 'Machine', 'Bodyweight', 'Plate'];
  for (const e of EXERCISES) {
    assert.ok(e.name && e.setup && e.mistake, e.id);
    assert.ok(equipment.includes(e.equipment), e.id);
    assert.ok(inRange(e.stability, 10) && inRange(e.overload, 10), e.id);
    assert.ok(['long', 'mid', 'short'].includes(e.profile), e.id);
    assert.equal(e.cues.length, 3, e.id);
    assert.ok(e.cues.every((c) => typeof c === 'string' && c.length > 0), e.id);
  }
});

test('muscle maps use valid ids and values', () => {
  for (const e of EXERCISES) {
    for (const [m, v] of Object.entries(e.activation)) {
      assert.ok(MUSCLE_BY_ID[m], `${e.id}: ${m}`);
      assert.ok(inRange(v, 100) && v >= 5, `${e.id}: ${m} activation`);
      if (v >= 30) assert.ok(m in e.stretch, `${e.id}: ${m} needs stretch`);
    }
    for (const [m, v] of Object.entries(e.stretch)) assert.ok(m in e.activation && inRange(v, 10), `${e.id}: ${m} stretch`);
    for (const m of e.holds) assert.ok(m in e.activation, `${e.id}: hold ${m}`);
  }
});

test('text is plain and phone sized', () => {
  for (const e of EXERCISES) {
    for (const line of [e.setup, e.mistake, ...e.cues]) {
      assert.ok(line.length <= 110, `${e.id}: ${line}`);
      assert.doesNotMatch(line, /[!\u2014\u2013]/, e.id);
    }
  }
});

test('every muscle has at least 3 ranked exercises, sorted and deterministic', () => {
  for (const { id } of MUSCLES) {
    const list = rankFor(id);
    assert.ok(list.length >= 3, `${id}: only ${list.length}`);
    assert.deepEqual(list, rankFor(id));
    list.slice(1).forEach((r, i) => {
      const prev = list[i];
      assert.ok(prev.score > r.score || (prev.score === r.score && prev.exercise.id < r.exercise.id), id);
    });
    assert.ok(list.every((r) => r.exercise.activation[id] >= 30), id);
  }
});

test('score follows the formula and discounts holds', () => {
  const exercise = { stability: 8, overload: 6, activation: { lats: 50 }, stretch: { lats: 4 }, holds: [] };
  assert.deepEqual(scoreParts(exercise, 'lats'), { directness: 0.5, stretch: 0.4, stability: 0.8, overload: 0.6 });
  assert.equal(scoreParts({ ...exercise, holds: ['lats'] }, 'lats').directness, 0.3);
  const [best] = rankFor('lats');
  const p = best.parts;
  const score = 100 * (0.5 * p.directness + 0.25 * p.stretch + 0.125 * p.stability + 0.125 * p.overload);
  assert.ok(Math.abs(score - best.score) < 0.01);
});

test('musclesFor is sorted by activation and unknown ids are empty', () => {
  for (const e of EXERCISES) {
    const list = musclesFor(e.id);
    assert.equal(list.length, Object.keys(e.activation).length);
    list.slice(1).forEach((m, i) => assert.ok(list[i].activation >= m.activation, e.id));
  }
  assert.deepEqual(musclesFor('nope'), []);
  assert.deepEqual(rankFor('nope'), []);
});

test('sanity: long length and biarticular orderings', () => {
  for (const h of ['biceps-femoris', 'inner-hamstrings']) {
    above(h, 'seated-leg-curl', 'lying-leg-curl');
    above(h, 'lying-leg-curl', 'back-extension');
    above(h, 'seated-leg-curl', 'romanian-deadlift');
    assert.ok(position(h, 'back-squat') === Infinity);
  }
  above('biceps-femoris', 'lying-leg-curl', 'romanian-deadlift');
  above('triceps-long', 'overhead-extension', 'skullcrusher');
  above('triceps-long', 'skullcrusher', 'triceps-pushdown');
  above('triceps-long', 'triceps-pushdown', 'close-grip-bench');
  topIn('biceps-long', 2, ['incline-curl', 'preacher-curl']);
  topIn('biceps-short', 2, ['incline-curl', 'preacher-curl']);
  assert.equal(position('rectus-femoris', 'leg-extension'), 0);
  for (const id of ['back-squat', 'hack-squat', 'leg-press', 'split-squat']) {
    assert.equal(position('rectus-femoris', id), Infinity, id);
  }
  above('gastrocnemius', 'standing-calf-raise', 'seated-calf-raise');
  assert.equal(position('gastrocnemius', 'standing-calf-raise'), 0);
  assert.equal(position('soleus', 'seated-calf-raise'), 0);
});

test('sanity: the right movement leads each muscle', () => {
  topIn('delt-side', 2, ['lateral-raise', 'cable-lateral-raise']);
  topIn('pec-upper', 2, ['incline-db-press', 'low-high-fly']);
  topIn('lats', 3, ['pull-up', 'chin-up', 'lat-pulldown']);
  topIn('delt-rear', 1, ['reverse-pec-deck']);
  above('delt-rear', 'bent-over-reverse-fly', 'chest-supported-row');
  assert.equal(rankFor('abs-upper')[0].exercise.id, 'cable-crunch');
  topIn('glute-max', 4, ['hip-thrust', 'split-squat', 'back-squat', 'romanian-deadlift']);
  assert.equal(position('glute-med', 'hip-abduction'), 0);
  assert.equal(position('glute-med', 'split-squat'), 1);
  assert.equal(position('hip-flexors', 'hanging-knee-raise-weighted'), 0);
  assert.equal(position('peroneals', 'ankle-eversion'), 0);
  assert.equal(position('tibialis', 'tibialis-raise'), 0);
});
