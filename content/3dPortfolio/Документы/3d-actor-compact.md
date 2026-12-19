# Compact Blender actor pack

Lossless repack of the local export `actor-motion-2026-12-12` for the
`actors-runtime-candidate-v13-native-vehicles` city. The original pack remains
unchanged and is the first fallback. The website first uses the compact pack,
then the original motion pack, then the existing v13 actors. No additional
manifest is requested.

Run from the repository root with Git LFS assets downloaded:

```powershell
$export = 'content/3dPortfolio/Public/exports/actors-runtime-candidate-v13-native-vehicles'
node content/3dPortfolio/Tools/compact-city-actors.mjs "$export/actor-motion-2026-12-12" "$env:TEMP/actor-motion-2026-12-12-compact"
```

The output must be new or empty. The tool writes a byte count and hashes in
`report.json` next to it. Verify the re-export before replacement. The three
visual GLBs preserve every referenced binary view, skin, animation and material,
and animation-only GLBs are byte-identical. Only PNGs used more than once are
externalized, named by full SHA-256 digest; the two single-use PNGs stay embedded.

On the Dec 12 revision (raw cold unique payload, the three visual actors and
their catalog, all after the first city frame): 34,996,164 → 21,275,435 bytes.
The 16 shared image URLs are each requested/decoded once per crowd. Do not copy
one of the PNGs over another hash or enable the global Three.js Cache.

Test coverage: real exported assets and Three.js loader in
`content/3dPortfolio/Tests/actor-motion-pack.test.js`, including external PNG failure and fallback.
