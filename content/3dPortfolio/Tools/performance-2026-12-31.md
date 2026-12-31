# Оптимизация города — 31 декабря 2026

Локальная рабочая копия. Не публиковалось, без commit/push. Существующие изменения лифтов, коллизий и авторские меши сохранены.

## Изменения

- **Чанки RGB:** 21 альтернативный GLB уменьшает количество отдельных примитивов (цвет перенесён в нормализованный UINT16 COLOR_0, геометрия и нормали сохранены, вершины объединяются только при совпадении байтов). Проверено 536 781 треугольников, 431 узел и 24 неизменённых изображения. Максимальная погрешность канала цвета 0,5/65535. 379 сокращений потенциальных draw call, 81 496 точных объединений вершин. Все 29 исходных чанков сохранены. Альтернативы выбираются только при совпадении исходного SHA, подходящем hash в манифесте текущей сборки и меньшем gzip; при ошибке загрузки/декодирования происходит возврат к исходнику. Общая экономия по 29 чанкам: 1 026 520 gzip-байт (14,85%), 2 642 436 исходных байт.
- Полностью заменённые группы растительности больше не обходятся рендерером, но исходные узлы и матрицы остаются доступны; смешанные группы не скрываются.
- LOD далёких листьев на мобильном Auto/Economy: только проверенные индексные потоки, под пиксель по ближайшей глубине целого тайла, не ближе 35 м; полная геометрия вблизи всегда сохраняется. Подготовка отложена до свободного времени, до хеширования проверяются размеры.
- Транспорт: точная аффинная AABB-отсечка быстрее обработки восьми углов, прежняя bounding sphere вычисляется на том же проходе, GPU получает только активный префикс instanceMatrix/instanceColor, не всю зарезервированную ёмкость.
- Мобильные пресеты без теней дополнительно пропускают только гарантированно закадровые визуальные группы пешеходов/самокатов. Трафик, коллизии и анимация видимых персонажей прежние. При повороте камеры кадр пересчитывает отсечку собственных групп, при появлении восстанавливается вся цепочка костей; скрытые по причинам тумана и лифта объекты не открываются.
- Фрагментный шейдер: в компактном освещении нулевые и заведомо внерадиусные источники пропускаются до дорогого расчёта нормализации и затухания; проецируемые/теневые лампы остаются на стандартном пути. Трава не считает затухшие в ноль слои шума. GLSLang ES3 проверил оба извлечённых фрагмента.
- Исправлена очистка локальной папки сборки на Windows, не удаляется сам занятый каталог build; сборка без 3D-портфолио не требует его Three.js.

## Проверки и результаты

Реальный Chromium/Edge, NVIDIA GeForce RTX 5060 / ANGLE D3D11, окно 1000×700, обычный режим посетителя. A/B-переключатели отличаются включением RGB-чанков, пропуском заменённых групп и принудительным LOD на desktop. В обоих случаях одна и та же новая базовая реализация; это не сравнение с git HEAD до всех ночных исправлений.

| Метрика | A (отключены кандидаты) | B (включены кандидаты) |
|---|---:|---:|
| CPU медиана callback кадра | 12,90 мс | 11,60 мс |
| CPU p90 | 14,10 мс | 12,80 мс |
| GPU timer медиана | 10,59 мс | 9,39 мс |
| GPU p90 | 12,94 мс | 11,79 мс |
| Draw calls медиана | 3 087 | 2 942 |
| Submitted triangles медиана | 3,31 млн | 3,56 млн |
| Интервал vsync медиана | 16,7 мс | 16,7 мс |

Одинаковые 22 загруженных визуальных чанка, 0 ошибок/предупреждений консоли и 0 неудачных локальных загрузок. В B: 1 227 полностью заменённых групп и 4 672 их дочерних узла исключены из рендер-обхода. Видимых различий фасадов, ночного освещения и листвы между снимками не обнаружено (временные машины различаются). Градиент открытых шахт серый→чёрный без яркого шва на полу. Сокращение GPU-времени ~11%; количество геометрических треугольников увеличилось из-за более крупных объединённых примитивов, не следует трактовать уменьшение draw calls как уменьшение всей геометрии.

Мобильная эмуляция 390×844 CSS, DPR 2, canvas 351×759, CPU slowdown 4×, тот же RTX 5060 (не эмуляция старого мобильного GPU): первый кадр 3,81 с, медианный интервал 33,3 мс (~30 Гц), CPU callback 25,9 мс, GPU 17,39 мс. 18 загруженных чанков, 0 ошибок и 0 неудачных загрузок. К моменту снимка некоторые дальние проектные лифты ещё не завершились. Для настоящего десятилетнего телефона FPS не заявляется; браузерное vsync ограничивает частоту видимого обновления.

CPU-профиль реальных GLB (текстуры заменены заглушками, без GPU):

| Мобильное представление | A | B |
|---|---:|---:|
| Посещения узлов при обходе | 9 231 | 4 105 (-55,5%) |
| Кандидаты draw | 599 | 558 (-6,8%) |
| gzip выбранных визуальных чанков | 1 977 658 | 1 756 900 байт (-11,2%) |
| Медиана CPU-обхода и отсечки, отдельный повтор без film GPU | 0,366 мс | 0,244 мс |
| Отправленные треугольники с LOD, высота 760 px/fog124 | 602 619 | 563 650 (-6,47%) |

В пробе 8 транспортных пакетов по 200 машин GPU-upload матриц 512 000 → 102 400 байт/кадр, а CPU-обработка ~0,29 → ~0,15 мс. Для фактической ёмкости 1000 и малого количества машин сокращение объёма зависит от активного count. Микропрофиль настоящего пешеходного rig (27 узлов/персонаж), 4 из 6 скрытых: CPU матриц 0,0181 → 0,0068 мс; стресс 24 из 36 скрытых: 0,135 → 0,048 мс. Это изолированные операции, не суммарный FPS.

Выборка 32 730 точек горизонтальной плоскости из видимого мобильного фрустума с четырьмя реальными ближайшими уличными лампами: потенциально дорогие проверки затухания 196 380 → 16 952 (-91,4%), две комнатные лампы в обзоре имеют нулевую яркость. Это оценка числа пропущенных операций на выборочных точках, не измерение времени шейдера.

## Воспроизведение

    npx tsc -p tsconfig.json --outDir node_modules/.city-tests
    node content/3dPortfolio/Tools/profile-city-geometry.mjs mobile

    npm run build
    node content/3dPortfolio/Tools/profile-city-render.mjs base palette mobile

Последний скрипт использует отдельный временный профиль Edge, только loopback, закрывает свои процессы и сохраняет скриншоты, сообщения и измерения в уникальной папке node_modules/.city-render-profile-... Доступен дополнительный профиль mobile-base для повторного A/B на той же эмуляции. Снимки фактического ночного прогона находятся локально в node_modules/.city-night-smoke/ (base/palette/mobile, first/lift/settled, JSON). Он не использует браузер пользователя.

Диагностический откат:
- city-palette-chunks=0 исходные GLB, =1 явный тест, включая debug;
- city-static-group-prune=0 обычный обход растительности;
- city-foliage-lod=0 полные листовые меши, =1 принудительный тест;
- stock-light-loop=1 оригинальные циклы Three.js;
- city-low-actor-visuals=0 прежний визуальный обход актёров.

Финальный результат: npm run build успешно; npm test — 382/382 теста; git diff --check без ошибок. Readback манифеста сборки: обычный режим включает 21 из 21 проверенных альтернатив, debug и city-palette-chunks=0 отключают их, явный debug + city-palette-chunks=1 включает. Последующие мобильные изменения отсечения актёров проверены тестами и CPU-профилем, повторный GPU-прогон не выполнялся.
## Second pass: measured mobile renderer submission

All film exports were completed and the GPU was idle before these tests. Edge mobile emulation: 390x844 CSS, DPR 2, 4x CDP CPU slowdown, real RTX 5060 (not an emulated old mobile GPU); each run waited until all eight project lift offsets reached zero, and replayed the same touch drag. Auto stayed at scale 0.65/fog 87 with traffic on; fixed Economy used scale 0.50/fog 71 without traffic. The existing Auto quality thresholds/settings remain unchanged: forcing Economy would make the city blurrier and less lively. A focused profile showed renderer submission accounted for ~89-95% of median CPU frame time, rather than simulation/UI.

Conservatively batch only tiny static eligible meshes: Y55 signal housing, apron sidewalk, parking paint, cast drain metal, grouped by material identity/attribute layout/shadow flags/render order/layers/24 m tile. Mobile only and only when the independent collision proxy is verified, no signal lenses, actors, lift components, custom hooks or negative transforms. Original nodes and geometries remain intact and only their rendering is suppressed after the merged geometry succeeds. Real core: 76 tiny meshes -> 15 draw calls, 1,306 copied vertices, 2,004 indices. Regression tests cover world position/normal/UV/index, raycast and exclusions. Rollback: city-small-batches=0 (explicit =1 additionally permits desktop when verified collision proxy is active).

| Actual fixed-Economy A/B (batch disabled -> enabled) | Before | After |
|---|---:|---:|
| Draw calls | 641 | 585 (-8.7%) |
| CPU median per city frame | 20.4 ms | 19.4 ms |
| CPU p90 | 22.0 ms | 20.9 ms |
| Renderer CPU median | 19.4 ms | 18.2 ms |
| Mean steady city FPS | 44.56 | 46.88 |
| GPU median | 13.83 ms | 13.06 ms |
| GPU p90 | 15.04 ms | 15.56 ms (run variance) |

The controlled comparison loaded 12 chunks and showed identical touch-drag camera end, all 8 lifts settled and no errors/warnings/failed resources in either run. Post-drag screenshots are byte-identical (SHA-256 1C4EFAD339C8E5FAED8D500DF65F0655B1092892A90623E9A596FAD316053937); settled screenshots show no obvious differences on the reviewed contact sheet. The screenshots are in node_modules/.city-render-profile-1798680107801/.

Mobile Auto before vs after (separate same-configuration runs): 734 -> 675 calls (-8.0%), CPU median 27.5 -> 26.5 ms, renderer CPU 24.6 -> 23.4 ms, CPU p90 30.8 -> 29.5 ms, new average 34.35 city FPS, median frame interval 33.3 ms. 18 chunks loaded, all lifts settled, same camera response; traffic stays enabled. This is still not a measured old physical phone. The remaining larger bottleneck is renderer submission of hundreds of distinct building/scene draws; further aggressive savings would require broader asset/material restructuring and physical-device profiling rather than forcing quality down without evidence.

Reproduction (after npm run build):

    node content/3dPortfolio/Tools/profile-city-render.mjs mobile-economy-no-small mobile-economy mobile

Set CITY_CPU_RATE to change CPU slowdown (default 4). Profiling uses an isolated temporary Edge profile on loopback, not the user browser.

Final second-pass verification: npm run build succeeded, npm test **385/385 passing**, git diff --check clean (existing CRLF advisory only). No commit, push or deployment.

## Third pass: exact compact project facades and static morph-target cost

The project shells still arrived as uncompressed GLB geometry even after the
background city palette changes. A separate lossless repacker combines only
opaque primitives with the same original material and complete attribute
layout, preserving the texture bytes, index order, float attributes, material
properties, node transforms and source metadata. Same-primitive layout groups
are split at the existing contact-shadow bounds boundary. Geometry streams are
Meshopt-encoded in exact-byte mode (including exact index order); original GLBs
remain untouched. The alternative is chosen only when both source and
candidate hashes match the current version map, Meshopt is supported, and
SHA-256 plus texture decoding succeed; failure falls back to the same revision
original, without touching lazy interiors or project signs.

The independent validator re-decodes and compares attributes, index offsets,
textures, material descriptors, root metadata, actual GLTFLoader bounds and
project contact-shadow bounds. Nine v1 alternatives: 221,963 triangles
verified, 49 potential primitive draws removed, 14,731,156 -> 7,373,660 raw
bytes, 2,973,500 -> 2,373,404 gzip bytes (about 600 kB saved across all
alternatives, including fallback revisions). EscapeFromLava Astra stays
original because its candidate gzip grew; no extra transfer is forced.

Controlled real Chromium mobile Economy A/B (4x CPU emulation, actual RTX
5060; both all 8 lifts settled, exact same touch-drag end):

| Metric | Original shells | Compact v1 shells |
|---|---:|---:|
| Draw calls | 585 | 551 (-5.8%) |
| CPU median | 22.2 ms | 20.2 ms |
| Renderer median | 20.9 ms | 18.9 ms |
| GPU timer median | 15.26 ms | 12.83 ms |
| Mean steady FPS | 40.00 | 45.23 |
| Actual project shell encoded bytes | 2,480,640 | 2,238,007 (-9.8%) |
| Total project shell decoded file bytes | 13,809,320 | 7,799,172 (-43.5%) |

Seven alternate shells plus one original loaded. Zero browser warnings,
errors or failed requests; both settled and after-drag screenshots were
byte-identical. Actual server encoded bytes are reported separately from
offline gzip, not conflated. First-paint time varies per run; no causal
claim made from the single measurement. Output:
node_modules/.city-render-profile-1798711855621/.

Further QuickVox v2: combine compatible primitives while preserving all nine
morph target streams including implicit zero arrays; 55 -> 34 draws in that
shell. 46,828 QuickVox triangles and all original index/vertex/morph byte
streams verified, exact material/texture/bounds. Costs 3,452 gzip bytes more
than compact v1 but avoids 21 possible draws. On audited static QuickVox
facades, 32 meshes with all-zero weights use a base-only geometry sharing the
same attributes/index and original bounds; all original morph data and
weights remain available, and nonzero weights restore the full geometry
before render. No morph textures are required at zero. Formula estimated
26,858,304 B of RGBA32F array-texture payload avoided (not measured VRAM).
The separate real mobile diagnostic produced 535 calls vs 551, exact
settled/post-drag screenshot hashes, same drag/camera/lifts, 0 failures.
Its 42.25 FPS / 21 ms CPU median did not improve on the previous v1
45.23 FPS run; no additional FPS gain is claimed. Fewer submissions and
lower texture memory are the verified additional benefits, particularly for
constrained mobile GPUs. Opt in for current verified mobile assets; desktop
uses compact v1 and debug original by default. Rollbacks:
project-compact-shells=0, project-compact-morph=0, project-zero-morph=0.
Actual diagnostic output: node_modules/.city-render-profile-1798712141443/.

Reproduce:

    node content/3dPortfolio/Tools/pack-project-shell-compact.mjs <original-project-interiors-v1> <new-output-directory>
    node content/3dPortfolio/Tools/validate-project-shell-compact.mjs <original-project-interiors-v1> <output-directory>
    node content/3dPortfolio/Tools/profile-city-render.mjs mobile-economy-no-compact mobile-economy mobile-economy-morph

No original assets modified, settings changed, remote push or deployment.

Final third-pass verification: 389/389 full npm tests, ordinary production
build succeeded, git diff --check showed no whitespace errors (existing
CRLF notices only). Built asset-versions manifest readback advertises ten
compact shell files. With ordinary mobile selection it chooses QuickVox v2;
desktop chooses v1; missing v2 falls back to v1. Base-pose cache is only
applied to byte-verified compact QuickVox shell data; original/unknown assets
are untouched. Actual GPU diagnostic used explicit switches; mobile default
selection and certified marker integration are covered by tests and built
manifest readback. A physical old-phone benchmark remains necessary.

## Network priority and parallel project gallery (31 Dec, afternoon)

Default visitor startup now admits the required local layout/navigation/core scene first, then submits all eight project facade downloads concurrently (browser transport decides physical connection scheduling), and only then permits the optional background queue. Render preflight/lift animation retains its existing batching. An explicitly opened project instead owns foreground facade/interior/details loading; unrelated in-flight speculative facade/background binary downloads are cancelled and queued again, and the gallery resumes in parallel after the project closes. Nearby chunks may preempt optional work when the visitor actually moves outside. Short non-abortable work can settle, but no other background jobs start while a project is active. Failed facades settle rather than starving the city's background queue. `city-network-priority=0` restores the earlier behavior for diagnosis.

Local isolated Chromium, 5 Mbps down / 110 ms RTT, fresh browser contexts; baseline rollback versus new direct route `?project=appai`. City ready 14.46 s → 14.31 s. Entry loading 5.62 s → 2.54 s (55% shorter), room inside 21.75 s → 18.54 s (3.21 s earlier). Unrelated transfer starts during entry 15 → 0, no local request failures, JS errors or warnings in either run. Raw CDP traces: `node_modules/.city-network-profile-1798713985993/` (the first profiler summary incorrectly classified selected compact facade as unrelated; corrected classifier excludes it from these counts). External side services deliberately blocked in the isolated test, so this measures the actual local asset waterfall, not real remote-service latency or every device. Run profiler with `node content/3dPortfolio/Tools/profile-city-network.mjs baseline priority gallery`; `CITY_NET_MBPS` overrides throttle and `CITY_SOFTWARE=1` uses software rendering.

Final normal gallery verification (5 Mbps, 110 ms, isolated SwiftShader): all eight facade requests entered the browser queue between 18067.998–18069.000 ms, i.e. a 1.002 ms spread, beginning ~33 ms after initial city readiness at 18034.900 ms. Last facade transfer completed 22052.453 ms. Gallery phase settled and background queue reopened; no local request failures or JS errors. Only warning: SwiftShader lacks KHR_parallel_shader_compile. Raw trace `node_modules/.city-network-profile-1798714296159/gallery.json`. Note: module imports needed by the essential scene graph and initial visible chunks are intentionally not delayed.

Later request: warm one project room at a time, only after all facades settle and camera pauses for 1 s. Uses existing 8 MiB mobile / 24 MiB desktop LRU compressed-byte cache, not WebGL objects, and loads room then detail sequentially. Low priority waits behind existing background work; camera motion/near chunk or unrelated selected room preempts it. Selecting the same room preserves its in-flight transfer, and the foreground loader shares bytes with it; no speculative gallery pictures or all-room parsing. Data Saver, extreme slow links and ≤2 GiB reported device RAM skip warming; `city-interior-prefetch=0` disables only room warming. Warm attempts are bounded to one per successful/failed room per view (aborted work can retry); normal foreground still retries errors and loads evicted bytes conventionally. Focused suite 12/12 for cache and lane priority, including byte-only no-parse promotion and unrelated cancellation.

### Measured early visual-core startup (14:20 local)

Initial waterfall: the core dominates: 4,561,057 wire bytes (11.65 MiB GLB), whereas 18 embedded images sum to only ~0.73 MB and ~9.87 MB is already meshopt-compressed geometry. Exact duplicate compressed buffer views total ~219 KiB uncompressed; gzip savings would be smaller. Largest components are the continuous road mesh (~976 KB meshopt) and river safety rails (~782 KB); do not remove or split these without new collision/visual certification. The core alone has a theoretical 7.3 s minimum at 5 Mbps. Enabled the existing exact-hash-certified early core preload by default in visitor mode, with capability checks and `startup-core-preload=0` rollback (`city-network-priority=0` also restores prior default). No early heavy fallback or other project/traffic transfers.

Matched isolated hardware Chromium, 5 Mbps + RTT110 ms, fresh cache-enabled contexts: initial city ready **14.312 s → 12.740 s** (−1.572 s / −11.0%). Exact same core bytes start 4.237 s → 0.792 s, end 13.313 s → 11.752 s. No duplicate cold wire transfer. All eight facades begin within 0.29 ms after the first usable city; traffic/background queue follows settled facades. Warm reload 3.246 s, core served from cache (0 network bytes). Both runs have no local errors or warnings. Raw traces `node_modules/.city-network-profile-1798716097472/late.json`, `node_modules/.city-network-profile-1798716001996/early.json`. 14/14 focused startup/priority/cache tests passed. These timings are actual local emulated-network tests, not a guaranteed time for arbitrary devices/service latency.

### Idle interior interleaving and real cache reuse

Refined the idle lane so room warming and remaining city work interleave: after two background jobs, one waiting idle room may take its turn, still only one background transfer at a time; nearer required chunks and explicit navigation preempt unrelated warming. No speculative queued room survives motion/navigation. 15/15 focused tests after this change; final build Finish!; previously CPU-contended crossing test separately passes in 1.189 s.

Final hardware Chromium, normal HTTP cache enabled, no request interception: all gallery facades settled, then QuickVox room started at 21.382 s, ended 22.140 s (387,446 bytes); detail 22.144–22.387 s (72,246 bytes). Its room warmed while eight optional jobs were still queued. Opening it took 0.993 s from entry indicator start to hidden; room actual ID `building.avenue.06`. Closed and reopened same actual room. CDP requests for the two exact GLBs stayed 2→2, i.e. zero repeat requests/downloads during both foreground opens. No console errors, warnings or failed local requests. Trace `node_modules/.city-network-profile-1798716294416/warm.json`.

Real hardware rapid-switch regression, same 5 Mbps/110 ms and normal cache: idle QuickVox room started at 20.058 s and was intentionally aborted at 20.289 s when AppAi was selected. AppAi room started 20.279 s and was aborted at 20.509 s when switched again; its already finished tiny detail was not retried. Last selected TelegramBot room and detail fetched at 20.515 s, finished at 20.773/20.680 s (63,435 + 12,913 bytes). Only actual room opened was `building.avenue.07` (TelegramBot, slug `chtgptforpers`), inside at 22.748 s; no obsolete room opened. Probe asserts both navigation changes, canceled warm, final actual room, and no errors/failures; passed exit 0. Raw trace `node_modules/.city-network-profile-1798716443610/warm-switch.json`.

Final validation: `npm run build` completed `Finish!` on the final default/fair scheduler source. `npm test` with original timeout settings completed 398 passing, 1 timing-only failure (pre-existing Amara animation test exceeded its 2-second Mocha timeout, no assertion failure). Immediate same-test isolated rerun with its original timeout passed in 1.071 s. Thus all 399 distinct tests verified across the full and isolated runs, not represented as a single 399/399 run. Prior crossing timing-only failure also passed independently and during the final full suite. Full logs: `node_modules/.city-network-final-release-tests.log`, `node_modules/.city-network-amara-retry.log`, `node_modules/.city-network-final-release-build.log`. `git diff --check` clean of whitespace errors (only pre-existing/worktree LF/CRLF notices). No commit, push, or deployment performed.

## Visible loading progress HUD (31 Dec, 15:37 request)

Initial loader preserves the existing illustrated city screen and now shows actual stage labels: metadata (indeterminate), city model resources completed/total (initial verified core and each required near chunk counted after successful decode), then preparation (indeterminate). Never estimate a percentage from elapsed time or unknown HTTP lengths. After first usable city, the nonmodal compact gallery HUD counts settled facades out of the actual project count (including eager fallbacks). A failed facade is explicitly counted as unavailable while the phase continues, cancellation does not increment completion, selecting a project hides the gallery meter immediately and resuming returns to the real count. The selected room shares the HUD slot and uses the existing real content-length/byte report when known; unknown compressed length remains indeterminate with a teal moving track (reduced-motion static). Both transient meters hide on ready/inside, and cannot intercept camera gestures. No persistent low-priority background bars. Russian/English copy.

Final code type-check passed; focused 24/24 tests (startup screen/city progress, visitor UI/locales, network priority). Isolated full staged production-style build `node_modules/.city-progress-preview-154219` completed `Finish!`; live `build` and user server intentionally untouched. Final unknown-length CSS styling applied to the stage, which only changed CSS after the full staged compilation. Real hardware Chromium 390×844 RU, 5 Mbps, 110ms, actual loopback staged server: startup at 1/5, gallery at 1/8, selected interior panel visible, then selected room actually inside and both panels hidden; all browser assertions passed, no JS/local HTTP errors/warnings. Screenshots `node_modules/.city-network-profile-1798720995805/startup.png`, `gallery.png`, `interior.png`; raw JSON `progress.json`. The screenshots precede the final small indeterminate track styling improvement (determinate screens unchanged). No deployment/commit/push performed. Tool `profile-city-network.mjs progress` accepts `CITY_PROFILE_BUILD` for staging path.

Coordinated local preview switch at 15:45: verified the old sole port-3000 node process PID26648 (command line `node.exe index.js` and actual city HTTP), stopped only that PID, moved old generated build to `node_modules/.city-progress-backup-20261231-154548`, and promoted verified staged generated build to the ordinary `build` path. Started new hidden local node server PID23764; actual localhost port 3000 HTTP 200, HTML contains new HUD, CSS HTTP 200 contains final indeterminate animation, minified startup/controller and scene import both HTTP 200. Live URL `http://localhost:3000/content/3dPortfolio/`. No remote deployment. Full 2-minute CPU suite not repeated for this narrow HUD change while film rendering is active and the user is viewing the running preview (previous latest complete suite 398 passed + separate passing timing-only test; HUD additional focused 24 pass). Old generated backup retained for rollback.

## Matched HUD A/B and day/night + exact wire optimization (31 Dec, 15:56–16:15)

Exact previous build backup vs live HUD build, isolated hardware Chromium, fresh normal-cache contexts, RU/dark, 390×844, 5 Mbps RTT110, no concurrent film. Initial city **13.6358→13.6411 s (+5.3 ms)**, facade network completion **17.4396→17.4436 s (+4.1 ms)**, gallery-ready polling 19.607→19.599 s, selected AppAi entry indicator **0.8281→0.8302 s (+2.1 ms)**, actual room inside **22.1374→22.1461 s (+8.7 ms)**. Exact network delta before first frame +1265 bytes and still +1265 by room; asset export SHA manifest and core byte-identical. CDP main-thread TaskDuration city 2.611→2.665 s, room 6.592→6.591 s; LayoutDuration +8.55 ms and style +18 ms by room, no differences suggesting seconds of slowdown. One matched pair is not proof of absolute zero overhead, but practically identical observed timing; user partial static theme script differed by only 18 raw bytes. HUD mutations startup 2→33, gallery 0→26, entry 96→132. Follow-up cleanup skips identical value/hidden/label/phase DOM writes and removes the gallery beforeRender listener permanently when facades settle; focused test confirms repeated identical updates cause zero writes. Traces `node_modules/.city-network-profile-1798722407837/hud-ab.json`, `1798722439153/hud-ab.json`.

Theme API local commit `68b6d87` (`static/index.ts`, `test/theme.test.js`), 4/4 tests incl minification/external-private closure. Day/night local commit `6f44edf` (5 independent files, no earlier dirty optimization/HUD/Brotli included). Effective light initializes actual day before first draw; light/dark/auto system changes transition same scene without reload, existing ambient + directional + same bounded shadow budget, daytime fog/sky palette, selective nighttime street/facade emission fades, traffic and room lights unchanged, river detailed uniform/flat Economy tint. Visual staged headless hardware 1100×700 Economy: day c1d9ed sky/fog, night original 101a2d, auto light/dark, all same city ready timestamp 15.281 s, no JS/network warnings or failures. Screenshots `node_modules/.city-network-profile-1798722890941/day.png` and `night.png`. Targeted 19/19 daylight/old lighting/fog/water, 19/19 HUD/theme/day tests. No extra shadows enabled on weak quality.

Independent exact Brotli optimization: no mesh/texture/collision/picking changes. Top 30 largest meshopt attribute streams re-encode level3/v0 yielded zero byte savings (already compact), so no unnecessary asset refactor. Build precompresses only two configured startup cores using Brotli q9, verifies exact decoded bytes and original SHA, stores private companions keyed by SHA. Only matching immutable versioned non-Range requests negotiated exactly as existing compression middleware serve encoded companion; Vary: Accept-Encoding, original ETag/cache, original model/gltf-binary type, encoded Content-Length; normal fallback for unsupported/disabled br, ranges, unversioned/stale/missing. Real isolated raw HTTP with Chromium header `gzip, deflate, br, zstd`: dynamic **4,558,411→4,203,535 wire bytes** (−354,876 / −7.785%), both exact 12,217,632 decoded bytes and SHA b022533…; lower bound ~0.57 s at 5 Mbps, not a measured end-to-end timing. No runtime recompression; 8/8 server tests for q-values/wildcard/HEAD/304/Range/private fallback, real route body+metadata verified via `Tools/profile-city-brotli.mjs`. Combined isolated staged build `node_modules/.city-progress-preview-161415` Finish! with two companions (lawn 4203535, lossless 5043089 bytes); only the two compiled server modules patched in staging afterward to correct exact browser negotiation/private dot-directory sendFile, fully covered by raw HTTP test. Await coordinated local promotion; no remote push/deploy.

Coordinated second local preview promotion at 16:18: verified old sole port3000 PID23764 + actual city response; generated `index.js`, `config.js`, asset SHA manifest exact match prior build, no isolated harness persisted. Old build retained in `node_modules/.city-daylight-backup-20261231-161852`, final verified stage moved to standard `build`, new hidden PID29468 serves `http://localhost:3000/content/3dPortfolio/` HTTP200. Live day/night and public theme JS confirmed, actual live raw default core now 4,203,535 Brotli bytes with original decoded SHA. No remote deploy/push; only the two expressly authorized theme/day commits, HUD/Brotli and earlier optimization changes left local unstaged.

## Narrow theme/loader hotfix (31 Dec, 16:43)

Actual server menu uses `val="auto_theme"`; normalized that legacy UI/cookie token to public mode `auto` in the scoped theme controller. Auto menu and display icon remain selected across effective light/dark OS changes, no reload. Fixed EJS seasonal attribute by putting quote syntax outside escaped value; live DOM `data-bs-event-theme="snow"` (formerly escaped literal quotes). Existing loader SVG gains a light palette via effective theme CSS variables, including server `auto_theme` + preferred-light media query before JS; current night palette unchanged, no new imagery/filter/requests. Actual localhost DOM-only headless probe (renderer and preload intentionally suppressed) confirmed Auto in both OS modes, same page timeOrigin, real seasonal attribute snow, light/dark computed palette and portrait screenshots. Nine focused tests and TypeScript passed. Live four generated file updates applied without restart (PID29468), prior files backed up `node_modules/.city-theme-hotfix-backup-164321`. Separate narrow Auto/seasonal fix commit `dff4d3e`; loader palette is part of remaining city changes.

Before the user-authorized Git push: clean complete run `npm test -- --timeout 5000` **417/417 passing** (2m, isolated compute window), then complete isolated production build `Finish!` at `node_modules/.city-progress-preview-165351`, exact asset version manifest matches the verified live preview. Both verified Brotli startup companions produced, no live server restart. The general test timeout was raised only on the command line to accommodate known timing-sensitive older tests; application and test source timeouts unchanged. All legitimate site code/assets/tests/docs staged, 31 new optimized GLBs through Git LFS, no generated build/node_modules/credentials/backup artifacts.
