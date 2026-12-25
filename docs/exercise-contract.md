# Exercise data contract

`src/data/exercises.js` exports `EXERCISES` (array). `src/data/ranking.js` exports the ranking.
Muscle ids are those in `src/data/muscles.js`. Exercise ids and order are fixed:

Chest: bench-press, incline-db-press, machine-chest-press, dip, push-up, cable-fly, low-high-fly, high-low-fly, pec-deck
Back: pull-up, chin-up, lat-pulldown, straight-arm-pulldown, db-pullover, barbell-row, chest-supported-row, cable-row, one-arm-row, shrug, y-raise
Shoulders: overhead-press, db-shoulder-press, lateral-raise, cable-lateral-raise, front-raise, reverse-pec-deck, bent-over-reverse-fly, face-pull, cable-external-rotation, cable-internal-rotation
Arms: barbell-curl, incline-curl, preacher-curl, hammer-curl, reverse-curl, triceps-pushdown, overhead-extension, skullcrusher, close-grip-bench, wrist-curl, wrist-extension
Legs: back-squat, hack-squat, leg-press, split-squat, leg-extension, romanian-deadlift, deadlift, seated-leg-curl, lying-leg-curl, hip-thrust, back-extension, hip-abduction, hip-adduction, hanging-knee-raise-weighted, standing-calf-raise, seated-calf-raise, tibialis-raise, ankle-eversion
Core and neck: cable-crunch, hanging-leg-raise, ab-wheel, side-bend, cable-rotation, neck-curl, neck-extension

## Record

```js
{
  id, name, equipment,           // equipment: 'Barbell' | 'Dumbbells' | 'Cable' | 'Machine' | 'Bodyweight' | 'Plate'
  stability: 0-10,               // how little balance limits effort
  overload: 0-10,                // how easily load is added over months
  profile: 'long'|'mid'|'short', // where in the range it is hardest, seen from the prime mover
  activation: { muscleId: 0-100 }, // estimated share of that muscle's capacity used in a hard set; list EVERY muscle that works at 5 or more, stabilisers included
  stretch: { muscleId: 0-10 },   // tension while lengthened; required for every muscle with activation >= 30
  holds: [muscleId],             // the muscles above that work isometrically
  setup: string, cues: [3 short strings], mistake: string
}
```

## Ranking (muscle growth)

score = 100 * (0.50*directness + 0.25*stretch + 0.125*stability + 0.125*overload), where
directness = activation/100 and the others are value/10. An exercise is ranked for a muscle when activation >= 30.
A muscle in `holds` gets its directness multiplied by 0.6.
`rankFor(muscleId)` -> [{ exercise, score, parts: {directness, stretch, stability, overload} }] best first, ties by id.
Every muscle needs at least 3 ranked exercises.
