// Ranks exercises for muscle growth. Formula: docs/exercise-contract.md.
import { EXERCISES, EXERCISE_BY_ID } from './exercises.js';

const MIN_ACTIVATION = 30;
const HOLD_FACTOR = 0.6;
const WEIGHTS = { directness: 0.5, stretch: 0.25, stability: 0.125, overload: 0.125 };

const round = (value) => Math.round(value * 1000) / 1000;

/** Each part is 0 to 1. Isometric work counts for less directness. */
export function scoreParts(exercise, muscleId) {
  const factor = exercise.holds.includes(muscleId) ? HOLD_FACTOR : 1;
  return {
    directness: round(((exercise.activation[muscleId] ?? 0) / 100) * factor),
    stretch: (exercise.stretch[muscleId] ?? 0) / 10,
    stability: exercise.stability / 10,
    overload: exercise.overload / 10,
  };
}

const scoreOf = (parts) =>
  round(100 * Object.entries(WEIGHTS).reduce((sum, [key, weight]) => sum + weight * parts[key], 0));

const byScoreThenId = (a, b) => b.score - a.score || (a.exercise.id < b.exercise.id ? -1 : 1);

/** [{ exercise, score, parts }] best first; empty for an unknown muscle. */
export function rankFor(muscleId) {
  return EXERCISES
    .filter((exercise) => (exercise.activation[muscleId] ?? 0) >= MIN_ACTIVATION)
    .map((exercise) => {
      const parts = scoreParts(exercise, muscleId);
      return { exercise, score: scoreOf(parts), parts };
    })
    .sort(byScoreThenId);
}

/** [{ muscleId, activation, stretch, hold }] highest activation first; empty for an unknown exercise. */
export function musclesFor(exerciseId) {
  if (!Object.hasOwn(EXERCISE_BY_ID, exerciseId)) return [];
  const { activation, stretch, holds } = EXERCISE_BY_ID[exerciseId];
  return Object.entries(activation)
    .map(([muscleId, value]) => ({
      muscleId,
      activation: value,
      stretch: stretch[muscleId] ?? 0,
      hold: holds.includes(muscleId),
    }))
    .sort((a, b) => b.activation - a.activation || (a.muscleId < b.muscleId ? -1 : 1));
}
