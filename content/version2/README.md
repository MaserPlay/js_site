# Garden V8.7.3

This is a private BETA 8.7.3 for device checks. Retain the separate BETA 8.7, 8.7.1 and 8.7.2 ZIPs for comparison. The first official RELEASE v1.0.0 requires approval.

The ponds have different contours, depths, beds and spillways. A winter shoreline freezes in still areas. The flowing outlet stays open. These are seasonal effects, with no live temperature feed.

The mountain joints, branch snow and hanging vines use the same camera routes. A common mild wind drives the balloon flame and foliage. Only Ultra uses the light shafts.

BETA 8.7.3 restores the portfolio title and the Enter button on Reset view or return to the landing view. The introduction stays hidden while exploring the garden, approaching projects and riding the lift or balloon. The mobile layout includes the portfolio line. No experimental changes to the scene or server are included.

BETA 8.7.2 has eight individually placed project ponds, fourteen distant water features, a revised portal journey and walking motion. Video items identify the hosting service. Artwork marked as the project cover is not a video thumbnail. The embedded player only loads on intent.

The Garden page now shares RU/EN and the lang choice with the site. The server integration uses the existing site template and locale context. Static pages also work directly. The optional external client patch for the host is separate from this archive.

## Repeatable phone checks

Open v2.ru.html or v2.en.html over HTTP or HTTPS. The performance test in Settings → More also opens on the direct page with ?bench=suite. No series starts on its own. Choose a report label and one to three rounds. Each round runs Low, Medium, High and Ultra on the bundled catalogue. Each mode warms up for 4 seconds and measures 34 seconds of actual rendering on the winter night route.

For an optional endurance test, choose High or Ultra separately. After 4 seconds of warmup, six identical 34-second laps run consecutively. Stop if the device feels hot. A warmth rating is optional and subjective. Keep the screen awake and the page visible. Changing tab, locking the device or changing orientation can invalidate a run. Settings return after the final reload. Allow access to session storage for reload comparisons. Download the series JSON manually.

First observed navigation, reload, startup of the camera, project selection and first rendering of each screen are separate events. A screen outside the camera may have no first-render timestamp. A reload cannot prove the original cache was empty. Manual motion and the benchmark use different pacing. Temperature and physical presentation timestamps are unavailable.

For atlas comparison, add ?atlas=full to the direct page to use the original WebP sources with unchanged UV coordinates and dimensions. Automatic quality can lower the resting rate on slower devices. Use ?idleLoad=off to disable this governor.

Private local test candidate for the floating 3D garden. This folder continues the fifth through seventh mobile
experiments from Fenesyyy/js_site, version2-update, baseline 8162d43f7c370b621faa1d4613d463f148a021a4.
The folder includes the readable and minified bundles. Serve it over HTTP or HTTPS. Its own requests are
relative to the bundle. For a direct static check use v2.ru.html or v2.en.html. The site's controller in
server.ts selects the language for the full-window iframe in index.ejs. The host layout also loads
index.js (or index.min.js) to offer a retry if the same-origin Garden document itself fails to load.

## Returning to JS Experiments

The MaserPlay.ru wordmark in the header, Settings → Site versions → JS Experiments and the link above
the accessible project list lead to https://js.maserplay.ru/. On loopback, the site's
own version2 iframe uses the local JS index at /. A standalone static copy has no JS
index and keeps the public link. The separately labelled classic-list link remains
available. Internal overview, project, modal and browser history behavior is unchanged.
No destination is taken from a query, hash, previous arbitrary page or external message.

## Private Garden 8.7.3

Derived from the tested 8.6 series. Original Three.js r186. Approved blue inline MaserPlay.ru artwork.
Header and history still navigate to JS Experiments. The links registry is optional and requested after startup.
Preview only. No server roles or privileges are inferred on the client. QA controls are not a public build.
The isolated build manifest is stored with the test results outside the site archive.

## Keyboard in native dialogs

Tab stays inside announcements and full-size project images. Shift+Tab moves in the reverse direction.
Escape follows the existing cancel and history paths. The portal remains nonmodal.
Browser history dismisses an enlarged photo before applying the destination. The BETA version comes from the local page stamp.

## Observatory and portal transitions

The intro leaves as soon as the lift is requested, including the approach to the shuttle.
The intro is shown once per opening. Camera resets after entry keep it dismissed.
The trip status stays over the middle of the dock.
This is a private QA build with holiday previews and optional on-demand diagnostics.

## Changes for lower powered devices

The initial document now includes the real introduction, loading status and lite link.
The complete stylesheet and WebGL capability check must succeed before the scene starts.
Keep the introduction styles in both locales and the matching mobile sheet together.

The world builder yields between greenhouse and observatory sections. It skips two
temporary island surfaces only when the lake will fully replace them. Water normals
and UV distances are finalized once, after the lip has been aligned. The precompile
list only skips repeat visits to the same material and shader features.

Choose a city via the localized search in the settings panel. Automatic sun position
uses that city. Manual daylight settings persist. Firework audio uses the natural rate
of the original recording, with the launch fading at the matching burst.

## One flight and two page openings

In Settings → More → Performance test, choose a scene and select Test and reload.
This runs the existing 38-second camera path (4 seconds of warmup). A successful
flight leads to one ordinary reload of the current page or its same-origin wrapper.
In that tab the first observed opening, the repeat and the flight results appear
together. A normal reload does not guarantee an empty cache. The flight uses
uncapped rendering and fixed resolution. Compare it separately from normal gestures.
The readiness cutoff is the first completed draw with the controls bound and loader
hidden. Avoid comparing results with changed layouts, graphics or screen sizes.

The page uses Navigation Timing and local marks. Session storage is required for
the pair, but the single run works without it. Stop cancels a paired run before
any reload. Save JSON or copy the report manually. No telemetry is uploaded.
Missing counters stay unavailable. The browser cannot measure phone temperature.

## Phone controls

- Settings → More → Graphic quality selects Low, Medium, High or Ultra. Defaults depend on the device.
- Ultra keeps the mobile FXAA path and the 1.65 pixel ratio cap with automatic quality enabled.
  Full Ultra uses the 2.0 cap on mobile and requests MSAA. Use the reload button when the browser
  needs to recreate the canvas. A manual quality choice can override the recommendation.
- Low normally limits motion to 30 FPS. Medium, High and Ultra target 60 FPS. Match display refresh requests one frame per animation callback during motion. A 120 Hz or 144 Hz display does not guarantee the matching render rate. Battery draw and heat can rise. Reduced motion, static Low and background suspension take priority. The direct page accepts ?motionRate=display or ?motionRate=default. The earlier ?lowFps=high remains a separate Low-only choice.
- Switch on the FPS display, drag the scene continuously for at least three seconds, then reopen More.
  The summary counts completed render calls from the first to the last sampled frame. It shows frame
  intervals at the 95th percentile, resolution range and FPS. After ten seconds it also compares the
  opening and closing five seconds. It sends nothing and is cleared when the display is turned off.
  Performance marks are relative to the garden document. GPU presentation and temperature are unmeasured.
- Direct query options include `?lite=1` for a project list with a 3D retry, `?perf=1` for the display,
  `?adaptive=0` to hold the current ratio, `?lowFps=high` for Low and `?mobileUltra=off` for Full Ultra.
  The last two only affect the corresponding preset. The wrapper forwards these and the supported
  season, time and celebration parameters. With scripting blocked the static list still works.
  The 3D bootstrap checks for required JavaScript, Canvas 2D labels, dialogs and resize support
  before loading the bundle. Older engines, missing WebGL2 or failed bundle requests show the
  same project links. A failure of the outer site's own JavaScript may still affect its layout.

## Entry and rendering in V8

Both language pages request the renderer after the feature check. The build tag in
the page is `garden-mobile-v8.7.3`. In the FPS panel, open Garden startup to see
`garden873-private`, the stage timings and whatever script transfer data the browser exposes.
Times from the outer site appear only when the iframe has a usable same-origin time origin.

The combined garden.mobile.css follows the original order of garden.css, garden-controls.css,
garden-ui.css, garden-ui-panels.css and garden-project.css. Regenerate it after changing any
source stylesheet. Use esbuild with whitespace minification only. The five original sheets
are retained for maintenance. Do not deploy only the JavaScript file.

The worker entry points in src are mountains-worker.mjs and terrain-worker.mjs. The matching
*-early.mjs files are local esbuild browser bundles. The latter job uses the same seeded grass
and granite painters as the foreground code. Both workers transfer their results once. A failed
or late worker falls back to the foreground generator. No persistent cache is needed.

On slower transfers, map-levels-v1.bin contains temporary sRGB mip levels from the two original
foliage maps. The leaf level is 64 × 64 and the pine level is 128 × 128, RGBA8 in that order.
The 1024 × 1024 images are still requested. A failed level never blocks drawing. Regenerate
the two levels, update the integrity check and change the version in map-levels.mjs if either
source image changes. For direct comparisons, use `?mapLevels=off` or `?terrainWorker=off`.
Two long field recordings wait behind the visible atlases, with bounded delays, if the user
interacts before the maps arrive. The first gesture can still unlock the audio context.

The reflection uses a separate light state for its first six faces. Ultra queues the garden's
custom shadow programs while the GPU is compiling. The one-channel denoiser can skip the normal
filter for a uniform white neighbourhood in single-sample mode. It keeps all 12 sample positions.
Full Ultra with MSAA uses the original filter. The directional-light and depth warm-up paths
depend on Three r186. Validate the rendered images, shader variants and depth maps on upgrade.

## Maintaining the copy

The garden was exported from the maserplay.ru source project. A fresh export will overwrite the local
changes unless the updated source modules, language templates, styles and assets have first been ported
back. Keep the wrapper and controller in js_site. No repository or hosting changes are part of this test.

The entry is `src/garden.mjs`. The site uses three.js r186 from npm, with its vendor imports resolved by
the build. This test used esbuild 0.25.11 and uglify-js 3.19.3. The site's build.ts normally produces the
minified file from garden.bundle.js. Keep both in sync and refresh the HTML cache suffix after edits.
Use the original PNGs as fallbacks for the three WebP foliage maps. Keep all licensing notices.

V8 preserves triangle order and source attributes in the indexed architecture bake. The camera and the
directional light have independent draw selections. The light updates the union of old and new moving
bounds and returns to a full depth map on structural changes. During partial updates, batches outside
the scissor can be skipped. The adapter is scoped to the synchronous shadow pass in Three r186. Check
the pass order and re-run depth equality tests before upgrading Three. Use ?batchCull=view on a direct
page to keep camera culling without shadow batch clipping. The culling counters in the diagnostic object
distinguish main and depth draws. All controls keep water, sky, shafts, glow and occlusion where enabled
in V6. R16F stores monochrome AO. A separate screen-space target omits unneeded depth and MSAA.

On suitable links, local grass, granite and relief images and the cliff vine plans can replace procedural
work. The tree and vine alpha atlases use the original painters by default. Slow links, data saving and
missing or invalid optional caches use the procedural path. Flower maps start on demand in winter.
The mountain worker stays enabled. Persistent geometry storage remains opt-in. Diagnostic options include
`?bake=off`, `?progressive=off`, `?batchCull=off`, `?shadowRegions=off` and `?cpuAdaptive=off`.

The PCF directional light in Three r186 samples its depth map. V8 keeps the 4096 × 4096 depth texture,
projection, bias and filter, while the auxiliary colour buffer uses R8. The light releases its textures
on leaving Ultra or retiring a world. On a direct page, `?shadowStorage=off` restores RGBA8 for comparison.
The optimisation is restricted to r186. Recheck allocation order and PCF sampling on each Three upgrade.

A new layout can take ownership of the retiring world's PCF target, after the last reflection and
before a mandatory complete redraw. Use `?shadowReuse=off` to allocate a fresh target instead.
Leaving Ultra also releases the reflection cube. Verify depth on the first frame of each new layout.

## Remote content

The exported pages contain a snapshot of the projects. Project imagery, refreshed lists and comments may
depend on maserplay.ru, network access and CORS. Eight public entries and two notices are available for startup.
Anonymous refreshes and offline tests are separate. Keep the local placeholders even on hosts
with live access. The private preview uses the two short non-musical fireworks samples from
the supplied audio in audio/salute-85.wav after a gesture with sound enabled. Do not infer
redistribution rights from a private test. Check sound and thermal behavior on actual phones.

## Licenses

`three.licenses.txt` (three.js), `third-party-notices.txt` (code in the shaders by David Hoskins and Inigo Quilez),
`assets/README.md` and the notices in `audio/` and `assets/*/README.md`.
