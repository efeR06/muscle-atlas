# Muscle atlas

A 3D body for lifters. Tap one of 50 muscles to see gym exercises ranked for growing it, then watch the body perform the rep while each muscle lights up by how hard it works.

    npm install
    npm run dev       # develop
    npm test          # data, movement and model tests
    npm run build     # writes dist/, plain files for any static host

- `src/data/`: muscles, 66 exercises, ranking (formula in `docs/exercise-contract.md`)
- `src/motions.js`: how each exercise moves; `src/rig.js` solves the joints; `src/props.js` draws the equipment
- `src/body.js`: the body, its colouring and tap detection; `src/app.js`: the interface
- `tools/build-model.mjs`: rebuilds `public/body.bin` from the source meshes in npm `@authorod/svitylo-3d-anatomy-data@1.2.0`
- `dev/`: scripts that walk through and photograph the built app (`npx vite preview --port 5200` first)

The `gh-pages` branch holds the built `dist/` folder and is what GitHub Pages serves. A phone that has opened the app once can use it offline.

Activation and stretch numbers are informed estimates, not measurements.

## Credits

Body meshes: [Z-Anatomy](https://github.com/Z-Anatomy/Models-of-human-anatomy), derived from BodyParts3D, © The Database Center for Life Science, prepared by Svitylo. Simplified, rigged and recoloured here. The adapted body files (`public/body.bin`, `public/body.json`) are licensed [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/).

The app also includes [three.js](https://threejs.org) and [meshoptimizer](https://github.com/zeux/meshoptimizer) (MIT) and the [Archivo](https://github.com/Omnibus-Type/Archivo) typeface (SIL Open Font License 1.1).
