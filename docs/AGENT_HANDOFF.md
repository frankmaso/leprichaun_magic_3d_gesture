# Agent handoff — Leprechaun Saga: Lancio del Magic

This file lets a new coding agent, on a different computer, pick up this project with no earlier conversation.
Part 1 is a prompt to paste into the new agent. Parts 2–9 are the reference it should read.

---

## 1. Prompt to paste into the new agent

> You are continuing an existing project: **"Leprechaun Saga - Lancio del Magic"**. It is a static 3D web game. Magic spells are cast with **hand gestures** in front of the webcam: MediaPipe hand tracking runs in the browser. Keyboard, mouse and touch work as alternatives.
>
> **Repository:** https://github.com/frankmaso/leprichaun_magic_3d_gesture (branch `main`).
> **Live site:** https://frankmaso.github.io/leprichaun_magic_3d_gesture/ (GitHub Pages; every push to `main` deploys automatically through GitHub Actions).
>
> **Before doing anything else:**
> 1. Clone the repo and read `docs/AGENT_HANDOFF.md` (this file) and `README.md` completely.
> 2. Run `npm install`, `npm test` (12 tests should pass) and `npm run build`. Then run `npm run dev` and open the game in a browser to confirm it works.
> 3. Ask me for anything listed in section 7 ("What to ask the owner") that you need for the task I give you and do not already have. Do not invent story text, character art or names.
>
> **Hard constraints (non-negotiable, from the owner):**
> - Everything free: only open-source or CC0 libraries and assets. No paid services, no API keys.
> - Static web game for GitHub Pages: HTTPS, no server.
> - Runs on a PC connected to a TV and on smartphones, **landscape only**. In portrait, show "ruota il telefono" / "rotate your phone".
> - Hand recognition runs entirely in the browser, locally. No image leaves the device, and the camera permission screen says so.
> - Must also work without a camera: keyboard, mouse and touch alternatives for every spell.
> - JavaScript with JSDoc (no TypeScript). Interface in Italian and English. Code comments are in Italian; keep that style.
>
> **Working style the owner expects:**
> - The owner writes mostly in Italian (sometimes English). Answer in the language they use.
> - Show previews (screenshots or short clips) of visual changes before or right after publishing. The owner wants to validate creatures and visuals personally.
> - Commit with clear messages and push to `main` only when the owner has agreed to publish. After pushing, check that the "Pubblica su GitHub Pages" workflow succeeded.
> - Be honest about what you could and could not test, especially real-webcam behaviour.
>
> My first task for you is: **<WRITE YOUR TASK HERE>**

---

## 2. What the project is

- The game is based on the owner's fantasy story **"The Leprechaun Saga"**.
- The current playable slice is one level, **"La radura dell'albero cavo"** (The Hollow-Tree Clearing).
- **Protagonist:** **Wis**, "the Sage of the Whispers". He is an old leprechaun with a staff, drawn as 2D sprites with four views (front, back, left, right) plus portraits. An older procedural character, **Alf**, still exists in the code and can be selected with `?hero=alf`.
- **Level flow** (`public/data/levels/clearing.json`, run by `src/world/Director.js`):
  1. intro;
  2. cross the stream;
  3. **fork choice** between two paths (westGlade / eastBank, picked with rune markers);
  4. three waves of enemies;
  5. **final puzzle**: put a rock on each of two rune stones and light the lantern in the hollow tree with an energy bolt;
  6. the seal opens, walk to the hilltop, victory.
- **Movement:** the hero walks automatically between waypoints ("rails"). The player only casts magic and chooses at forks.

### Spells and controls

| Spell | Gesture (webcam) | Keyboard / mouse | Touch |
|---|---|---|---|
| Shield (Scudo di luce) | open palm held still | Space or right mouse button | hold button |
| Energy bolt (Colpo) | fist, pull back, push toward the screen | hold and release left click or F | charge button |
| Gust (Vento) | palm swiped sideways | Q / E | swipe |
| Telekinesis | **index finger out = pointer**. Hold it on a rock until the ring fills ("Sposta"), hold it on a rune stone ("Appoggia") to place it. Open hand drops or throws the rock. | hold T over a rock, move the mouse, release | drag from a rock |
| Burst (Esplosione) | fist held briefly, then **snap the hand open**. With `?hands=2`, also two hands spreading apart. | R | button |
| Wisp rune (Runa dei fuochi fatui) | sequence: two fingers → fist → two fingers | 1 | button |

### Enemies

- Older "shadow" creatures (`shade`, `wisp_shade` and so on).
- Four drawn creatures, each with a weak point:
  - **Rovospino** (bramble): resists bolts. Gust, burst or a rock opens it and exposes its heart.
  - **Banshee** (wail → scream wave): blocking with the shield stuns her; a gust during her windup scatters her.
  - **Sciame del Pantano** (marsh wisp swarm): it dives at the hero; the burst kills it.
  - **Golem di torba** (peat golem): throws clods, which a gust reflects back. After its slam it is stuck and vulnerable.

---

## 3. Tech stack and layout

- **Libraries:** three 0.187, postprocessing 6.39.6, @mediapipe/tasks-vision 1.4.0, Vite 8. Node 22 is used in CI.
- `npm install` runs `scripts/copy-assets.mjs`, which copies the MediaPipe WASM files into `public/mediapipe/wasm`. Nothing is loaded from a CDN. The hand model is `public/mediapipe/hand_landmarker.task`.
- `vite.config.js`: `base: './'` (relative paths for Pages), two entry pages (`index.html` and `gesture-test.html`), and `worker: { format: 'es' }`.
- **CI:** `.github/workflows/*.yml` runs `npm ci`, `npm test`, `npm run build`, then deploys `dist` to Pages. In the repo settings, Pages → Source must be set to "GitHub Actions" (already done).

### Folders

```
public/data/        JSON-driven content
  spells.json         spells: costs, cooldowns, triggers (gesture/gestures, keys, touch)
  enemies.json        enemies: stats, resistances, weak points, hint text, sprite blocks (poses, deform, anim, particles)
  characters.json     hero definitions (Wis sprite views, pivot, cast point, portraits; Alf procedural)
  gestures.json       Gesture Engine thresholds, sequences, burst/grab/spread params
  lore.json           story text (IT/EN), currently PLACEHOLDERS
  quality.json        High/Medium/Low presets and auto-quality thresholds
  levels/clearing.json  terrain, atmosphere, objects, waypoints, script (say/move/choose/waves/puzzle/open/end)
  i18n/it.json, en.json UI text
public/assets/characters/wis/  front/back/side_left/side_right.png, portrait_01..03.png
public/assets/creatures/       {bramble,banshee,peatgolem,marshwisp}_{idle,attack,weak}.webp
public/icons/                  favicon, app icons, og-image.jpg (link preview); public/manifest.webmanifest (PWA)
src/core/          Game (loop, assisted aim, slow-mo, rocks), QualityManager, AssetLoader, EventBus
src/gestures/      GestureEngine, HandTracker (+ handWorker.js Web Worker), PoseClassifier, handFeatures, OneEuroFilter, Calibration, syntheticHand (simulated hand for tests)
src/input/         InputManager: gestures / keyboard+mouse / touch → same "actions" {spell, phase, aim, ...}
src/spells/types/  Shield, Bolt, Gust, Telekinesis (pointer mode for gestures), Nova (burst), Wisps
src/entities/      Alf (procedural), SpriteHero (Wis), props.js (LiftableRock, RunePlate, Lantern), enemies/ (Creature base, CreatureSprite, Bramble, Banshee, MarshWisp, PeatGolem, shadow types)
src/world/         Level, Director (script runner + puzzle guide), ChoiceSystem (forks), Terrain, Atmosphere, Vegetation, Water, Wind, ProcTextures
src/fx/            particles, LightPool, PostFX (bloom etc.), spriteDeform (vertex deformation for sprites), Beacon (guide arrows)
src/ui/            UI (HUD, guide line, gesture pointer, banners, dialogue with portraits), HandOverlay, style.css
tests/             gestures.test.js (node --test), 12 tests
tools/             slice_creature_sheets.py: cuts the owner's creature sheets into pose webp files
```

---

## 4. Important design decisions and gotchas (learned the hard way)

### Gestures and hand tracking

- **One hand by default** (`HandTracker.numHands = 1`; `?hands=2` for two hands). With two hands, MediaPipe re-runs full palm detection every frame while only one hand is visible, which is very slow.
- **Hand tracking runs in a module Web Worker** (`handWorker.js`).
  - Frames are sent as transferred ImageBitmaps, downscaled to 480 px wide, with one frame in flight at a time.
  - It falls back to the main thread if the worker fails; `?noworker` forces the main thread.
  - In a module worker, `FilesetResolver.forVisionTasks(url, true)` is required.
  - MediaPipe **cannot create a second landmarker in the same worker** ("ModuleFactory not set"). To switch between GPU and CPU, the tracker **restarts the worker**.
- **Automatic GPU/CPU choice:** if inference takes more than 45 ms, the tracker tries the other delegate, keeps the faster one and remembers it in `localStorage` (`lms.handDelegate1` / `2`). `?delegate=cpu|gpu` forces a choice.
- **Telekinesis with gestures is "pointer mode".**
  - The pinch was too ambiguous: it was read as fist or palm. Instant grabbing also picked the wrong rock.
  - Now an extended index finger (or a pinch) shows a cursor (`#pointer`) and hides the hand skeleton. Hovering 0.5 s grabs a rock; hovering 0.6 s over a rune stone places it.
  - The grab is "sticky": misreads do not drop the rock. Only a really open hand ends the grab.
  - Rocks placed on rune stones get `locked = true` and can never be moved again.
- **Burst is a one-hand gesture** (fist held, then a fast open). After a burst or a release, the open palm is blocked from raising the shield until the hand closes again (`blockPose`). The wisp rune sequence was changed so it does not contain fist → palm.
- **Slow motion** happens only in combat, while charging a bolt or burst, at 50 % speed and for at most 2 s in a row.
  - It used to trigger on any uncertain pose or while pointing. On a PC, where the hand stays in frame, the game ran permanently at 35 % speed.

### Rune-stone puzzle aids

- Light beams over the free rune stones.
- Golden arrows (`Beacon.js`) over the next thing to use.
- A step-by-step guide line (`#guide`) worded for the current input mode.
- A rock resting within 3 m of a free stone slides onto it.

### Sprites and lighting

- Creatures are drawn sprites shown as billboards:
  - poses idle / attack / weak, with a 0.22 s crossfade (the old pose stays opaque until the new one is half in);
  - vertex deformation (sway, flutter, ripple, pulse, swirl) plus lean, stretch and squash for anticipation and strikes;
  - attached particles.
- Wis's normal map is generated from the sprite alpha.
- Lighting is tuned per creature through `selfLight`, `lightScale`, `unlit` and `translucent` in `enemies.json`.

### Link preview, PWA and URL parameters

- `index.html` has Open Graph and Twitter tags with **absolute** image URLs, and **no `og:url`** on purpose, so links like `?v=2` get a fresh preview.
- WhatsApp caches previews per URL; when sharing again, change `?v=` (for example `?v=3`).
- PWA manifest: fullscreen and landscape when the game is added to the home screen. There is no Play Store build; publishing there would need a paid Google developer account, which is not allowed.
- **Debug URL parameters:**

  | Parameter | Effect |
  |---|---|
  | `?step=waves` / `?step=puzzle` / a number | start at that step of the level script |
  | `?level=clearing` | load a specific level |
  | `?dev` | exposes `window.__dev` (`spawnEnemy(key, dist, angle)`, `syntheticResult`, `attachSimulatedHands()`); `window.__game` is always available |
  | `?hero=alf` | use the procedural Alf instead of Wis |
  | `?hands=2`, `?delegate=cpu\|gpu`, `?noworker` | hand-tracking options described above |

- **Key D** opens the debug panel (FPS, quality, draw calls, detections/s, inference ms with GPU/CPU, tracking %, hand pose, slow-mo).
- **Gesture test page:** `gesture-test.html` shows the camera, the hand overlay, live gesture events and a simulated hand (mouse; keys 1–5 for poses).

---

## 5. How to test

- **Unit tests:** `npm test`. They use synthetic hands from `src/gestures/syntheticHand.js`. Add a test for every gesture change.
- **Manual or automated testing in a browser:** `npm run build && npx vite preview --port 4173`, then use Playwright (Chromium).
  - Click `#btnPlayNoCam` (with `noWaitAfter: true`) to start without a camera.
  - For a fake webcam, launch Chromium with `--use-fake-device-for-media-stream --use-fake-ui-for-media-stream`. That video has no hand, so it cannot measure tracking speed with a real hand.
  - For gesture flows, call `__dev.attachSimulatedHands()` and feed `engine.process(syntheticResult([...]), now, aspect, 0)` on a timer.
  - Headless software rendering is very slow (about 3–11 fps, and game time runs slower than wall-clock time). Make waits generous. For frame-accurate clips, use `page.clock.install()` / `runFor`.
- **Real webcams and phones cannot be tested by the agent.** Ask the owner to test and to send a screenshot of the D panel.

### Owner's devices

- **Owner's PC:** Windows laptop with touchscreen, Edge browser. It is too weak for webcam play: about 30 FPS on Low quality, 3–4 detections/s, 210 ms (GPU) or 384 ms (CPU) per inference. The owner decided to **stop optimizing for that PC**. The target is normal PCs and phones, and keyboard/touch is fine on weak PCs.
- **Owner's phone:** works acceptably with gestures.

---

## 6. Current state and open backlog

**Done and live:**
- complete level;
- Wis sprite hero;
- four drawn creatures with smooth motion;
- forks;
- Web Worker tracking with automatic GPU/CPU choice and one hand;
- one-hand burst;
- telekinesis pointer;
- puzzle guide;
- icons, link preview and PWA manifest;
- README.

**Not done, or ideas already discussed (do only if the owner asks):**
1. Replace the **placeholder story text** in `public/data/lore.json` with real text from *The Leprechaun Saga* (needs the owner's story; see section 7).
2. A warning on weak devices: if detections/s stay below about 8, suggest playing with keyboard or touch.
3. A gesture **mini-tutorial** at the start: an animated hand shows each gesture, and the game waits for the player to perform it once.
4. Tuning gesture thresholds in `public/data/gestures.json` after real-webcam feedback: pointer gain 1.25, hover times 0.5 / 0.6 s (constants at the top of `TelekinesisSpell.js`), burst timing.
5. Visual issues noted earlier:
   - the seal gate looks like a flat dotted panel;
   - the Banshee attack pose reads poorly at a distance (the owner could redraw it with a clearer face and mouth).
6. Possible future work:
   - more levels, using the other characters in the pack (Alf, Jepp, Fix, Argaat);
   - a cut-out rig for Wis, if the owner supplies layered art;
   - turning attack videos into sprite sheets;
   - an English version of the link preview image.
7. A Play Store build through a Trusted Web Activity. It is possible but needs a paid developer account, so it conflicts with the "everything free" constraint; only do it if the owner explicitly accepts the cost.

---

## 7. What to ask the owner (if the task needs it and you don't have it)

1. **GitHub access**:
   - push rights to `frankmaso/leprichaun_magic_3d_gesture`, or confirmation that you should work in a fork or new repository;
   - whether the Pages workflow should keep deploying from `main`.
2. **The Character Pack zip** (`Leprichaun_Character_Pack_v1.0.zip`, 67 files). It is **not** in the repo; only the derived Wis files are. It contains:
   - `concept/`: one sheet per character (CH01_Alf, CH02_Jepp, CH03_Fix, CH04_Wis, CH05_Argaat);
   - `sprites/` and `reference_crops/` (front, back, side_left, side_right per character);
   - `portraits/` (3–4 expressions per character);
   - `manifest.json`, `README.md`, `QA_preview.jpg`.

   It is needed to change the hero, add characters, or regenerate the icon and link preview image.
3. **The creature sheets zip** (`Leprichaun_LancioDelMagic_Sprite_Creature.zip`): `01_Rovospino.png`, `02_Lamentatrice.png` (Banshee), `03_Gigante_di_Torba.png` (peat golem), `04_Fuoco_del_Pantano.png` (marsh wisp). They are needed to re-slice or redraw creature poses with `tools/slice_creature_sheets.py`. The sliced webp files are already in the repo.
4. **The story text of *The Leprechaun Saga*** (or the passages to use): needed to replace the placeholder lines in `lore.json` (Italian and English) and for new levels. Also the canonical spelling of names. The repo name uses "leprichaun", while the game title uses "Leprechaun".
5. **New art**, for new creatures, characters or redrawn poses: transparent PNGs, one pose per image or a sheet. Ideally idle, attack and weak poses per creature, and the four views plus portraits per character.
6. **Language and tone** for any new player-facing text (Italian first, English second), and approval of new slogans or titles. The current slogan is "Alza la mano. Lancia la magia." ("Raise your hand. Cast the magic.").
7. **Test feedback from real devices**: which gesture fails, a screenshot of the D panel, the device model and the browser.

The icon and link preview generation sources are **not** in the repo. They were made from the Wis concept art (`concept/CH04_Wis.png`): background removed with `rembg` (`isnet-general-use` model), the Cinzel / Cinzel Decorative fonts (OFL, from github.com/google/fonts), and a clearing screenshot. Results: `public/icons/*`.

---

## 8. Quick start on a new PC

```bash
git clone https://github.com/frankmaso/leprichaun_magic_3d_gesture.git
cd leprichaun_magic_3d_gesture
npm install          # also copies the MediaPipe WASM into public/mediapipe/wasm
npm test             # 12 tests should pass
npm run dev          # opens on http://localhost:5173 ; the camera needs localhost or HTTPS
```

- To test on a phone over the local network, `npm run dev` already listens on all interfaces (`server.host: true`). Browsers only allow the camera on HTTPS, though, so use the published Pages site, or a local HTTPS setup, for phone camera tests.
- Publishing: `git push origin main`, then check the Actions tab (the "Pubblica su GitHub Pages" workflow).

---

## 9. Commit conventions used so far

- Commit messages are in Italian: a short first line, then bullet points explaining what changed and why.
- `README.md` is in Italian and is updated whenever controls, parameters or data formats change.
