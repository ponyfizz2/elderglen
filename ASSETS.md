# Asset credits & licenses

Elderglen ships with **no required external assets**. Everything you see and
hear is generated procedurally at runtime. Optionally, glTF creature models
dropped into `public/models/` (see the README there) replace the procedural
stand-ins — credit any you add in the table below.

The procedural baseline:

- **Terrain, trees, rocks, grass, flowers, reeds, ruins, bridge, creatures** —
  Three.js primitive geometries (cones, boxes, icosahedra, planes) placed by a
  seeded pseudo-random scatter over an analytic height function (`src/terrain.js`).
- **Sky, stars, water** — custom GLSL shaders in `src/sky.js` and `src/water.js`.
- **Particle sprites** (fireflies, pollen, mist) — a radial-gradient canvas texture
  generated in `src/world.js`.
- **All audio** (wind, water, birdsong, crickets, footsteps, music) — synthesized
  live with the Web Audio API in `src/audio.js`. There are no audio files.

## Realistic-mode assets (all CC0 unless noted)

The optional Realistic style (Esc → Style) uses these assets from
[Poly Haven](https://polyhaven.com) (CC0):

- **Models** (`public/models/world/`): boulder_01, rock_moss_set_01,
  rock_moss_set_02, namaqualand_boulder_02, stone_01, grass_medium_01,
  grass_medium_02
- **Textures** (`public/textures/`, resized to 1k): leafy_grass,
  forrest_ground_01, brown_mud, rock_face, brown_planks_09, rough_wood

Plus `waternormals.jpg` from the
[three.js examples](https://github.com/mrdoob/three.js) (MIT).

Creature models (`public/models/`, converted to glTF with Blender):

- `deer.glb` — "[Deer Female](https://opengameart.org/content/deer-female)" by
  CDmir with TinyWorlds (OpenGameArt, **CC0**)
- `bird.glb` — "[Animated Bird, Pigeon](https://peripheralarbor.com/bird.blend)"
  by dudecon (**public domain**)

Realistic trees are generated at runtime by
[EZ-Tree](https://github.com/dgreenheck/ez-tree) (MIT) — no tree model files.

## Third-party code

| Package | License | Use |
| --- | --- | --- |
| [three](https://github.com/mrdoob/three.js) | MIT | rendering |
| [@dgreenheck/ez-tree](https://github.com/dgreenheck/ez-tree) | MIT | procedural realistic trees |
| [vite](https://github.com/vitejs/vite) | MIT | build tool (dev dependency) |
| [gh-pages](https://github.com/tschaub/gh-pages) | MIT | deployment (dev dependency) |

The simplex-noise implementation in `src/noise.js` is written for this project,
based on the public-domain algorithm by Ken Perlin / Stefan Gustavson.
