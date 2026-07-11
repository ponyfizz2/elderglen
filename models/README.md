# Drop-in creature models

Place glTF binaries (`.glb`) here and they replace the procedural stand-ins at
runtime. Missing files are fine — the game falls back to its built-in shapes.

Expected files (see `src/assets.js` for the config):

- `deer.glb` — rigged + animated deer. Scaled automatically to ~1.9 units tall;
  should face +Z in rest pose (set `forward` in `src/assets.js` if it doesn't).
  Clips named like *idle*/*graze*/*eat* and *walk*/*trot*/*run* are mapped to the
  deer's two behaviour states; otherwise the first clip plays for both.
- `duck.glb` — rigged waterfowl for the lake (~0.42 units). A clip named
  *swim*/*float*/*idle* plays on loop; otherwise the first clip.
- `bird.glb` — rigged flying bird for the circling flocks (~0.55 units). A clip
  named *fly*/*flap*/*glide* plays on loop; otherwise the first clip.

Credit every model you add in `ASSETS.md` (author, source link, license).
