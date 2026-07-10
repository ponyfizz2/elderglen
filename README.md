# 🌲 Elderglen

A calm, stylized 3D open-world exploration game that runs entirely in your browser.
Wander a low-poly glen of meadows, forests, rivers, lakes and mountains; follow the
trails, find the nine marked places, and fill your journal. There is no combat, no
timer, no failure — just a quiet world with a day/night cycle, ambient creatures,
generative music, and a few things that should not be there but are.

**Play it:** https://ponyfizz2.github.io/elderglen/
**Repo:** https://github.com/ponyfizz2/elderglen

![Elderglen](https://ponyfizz2.github.io/elderglen/screenshot.jpg)

## Controls

| Input | Action |
| --- | --- |
| `W A S D` / arrows | Walk |
| Mouse (click once for pointer lock) | Look |
| `Shift` | Gentle sprint |
| `E` | Examine a discovered place |
| `J` | Journal |
| `Esc` | Pause / settings |
| **Mobile** | Left joystick to walk, drag right side to look, on-screen `E` / `J` buttons |

Sound starts on your first click/tap (browser autoplay rules).

## Setup

```bash
npm install
npm run dev        # local dev server at http://localhost:5173
npm run build      # static production build in dist/
npm run preview    # serve the production build locally
```

Deployment is a static site — `dist/` can be hosted anywhere. This repo deploys to
GitHub Pages via `npx gh-pages -d dist`.

## The world

- **Meadow** — the starting glen: flowers, butterflies, deer, and the Waystone.
- **Old Bridge** — arched timber crossing over the river's sine-curve channel.
- **Forest** — dense canopy to the northwest, hiding the glowing Heart of the Forest.
- **Glimmer Grove** — giant bioluminescent mushrooms; fireflies gather at night.
- **Lake** — reeds, drifting fish, the Lakeside Shrine, and a waterfall on the far cliff.
- **Mountain trail** — switchbacks up to the Overlook cairn with a view of everything.
- **The Sunken Ring** — ruined pillar circle on a hill, glowing faintly purple.

### The weird layer

- **A sky leviathan** slowly laps the whole glen, high above the clouds. Its
  running lights come on at night.
- **Floating islands** drift and bob; the one over the lake pours a waterfall
  out of the sky.
- **The Hollow Door** — a doorframe on a lonely hill holding somebody else's
  evening: violet dusk, ember horizon, drifting stars. Nothing has ever come
  through. Probably.
- **The Sleeping Colossus** — a mossy giant half-buried in the western hills.
  It breathes. Its open hand holds a small warm light.
- **Wisps** patrol the trails (faint by day, bright at night), an **upside-down
  tree** rotates above the Glimmer Grove, and on clear nights an **aurora**
  curtains the northern peaks under an oversized moon.

Beacons of light mark undiscovered places; they dim once you've read the journal
entry. Mountains ring the map as a natural boundary.

## Architecture

Everything is procedural — no downloaded assets, no textures, no audio files.

```
src/
  noise.js      seeded simplex noise, fbm, ridged noise, hashes
  terrain.js    one analytic height function drives the mesh, colors, trails,
                creatures and the player ground clamp (single source of truth)
  world.js      instanced vegetation (58k grass, ~1.8k trees, rocks, reeds,
                flowers), POI structures, bridge, waterfall, fireflies, pollen,
                radial collider grid
  creatures.js  birds (circling flocks), deer (wander/graze state machine),
                butterflies + fish (instanced swarms)
  weird.js      the strange layer: sky leviathan, floating islands, the Hollow
                Door, the Sleeping Colossus, trail wisps, the inverted tree
  sky.js        procedural sky shader, sun/moon directional light, stars,
                aurora curtains, drifting cloud clusters, day/night palettes
  water.js      one water plane at y=0 with swell + ripple normals, fresnel sky
                reflection and sun glint (basins are carved below water level)
  player.js     first-person controller: smoothed look, terrain-aware movement,
                bridge deck, soft collisions, world boundary, head bob, touch UI
  audio.js      Web Audio ambience: wind, water-by-distance, birdsong, crickets,
                footsteps, and a slow generative pentatonic pad
  ui.js         compass, journal, discovery toasts, pause/settings
  main.js       renderer bootstrap + frame loop
```

Rendering notes: `MeshLambertMaterial` with vertex colors everywhere, ACES filmic
tone mapping, exponential fog, one shadow-casting directional light that follows
the player, and instanced meshes with a wind-sway vertex-shader patch. The whole
game is ~140 KB gzipped (Three.js included).

## Asset credits

None — every mesh, color, sound and texture is generated in code at runtime.
See [ASSETS.md](ASSETS.md).

## Limitations / future ideas

- Water reflections are faked (fresnel sky color + sun glint), not planar reflections.
- Creatures don't react to the player; deer could flee, birds could land.
- No save-game: discoveries reset on reload (localStorage would be an easy add).
- A photo mode, more journal lore, seasonal palettes, and rain would all fit well.

## License

MIT — see [LICENSE](LICENSE).
