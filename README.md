# Leprechaun Saga - Lancio del Magic

## Accademia di Magia

Apri **Accademia di Magia** dal menu o usa `?level=academy`. Con **Gioca con le mani** puoi provare tutte le magie con una sola mano. Lo scudo para una sfera innocua, il colpo accende la lanterna e la telecinesi porta il masso sulla runa. Al bivio indica una delle due rune con l’indice. Wis raggiunge la seconda zona per le ultime tre prove. Puoi usare anche tastiera, mouse e touch.

Il riquadro mostra i fotogrammi al secondo del gioco, i rilevamenti al secondo della camera e la durata media dell’inferenza in millisecondi. Il riepilogo conta lanci, comandi diversi da quello richiesto e perdite di tracciamento durante le prove. Anche allontanare volontariamente la mano può contare come perdita. Questi contatori da soli non misurano la precisione del riconoscimento.

L’Accademia avvia subito la pratica. Il sistema adatta le soglie in memoria dopo aver osservato palmo e pugno stabili. La calibrazione manuale completa ha la precedenza. Se la camera perde la mano per oltre 300 ms, la telecinesi viene annullata senza imprimere velocità al masso. Nessun fotogramma viene salvato.

## Capitolo II · La palude dei sussurri

Scegli il secondo capitolo dal menu o premi **Continua** dopo la radura. Wis segue i sentieri automaticamente. Ai bivi indica una runa con la mano, cliccala, toccala o premi il numero mostrato. Puoi visitare la Foresta delle radici e le Rovine sommerse in qualsiasi ordine. Il ritorno al bivio, il lago e il santuario sono punti di salvataggio nel browser. **Riprendi II** carica l’ultimo punto raggiunto. La vittoria cancella il salvataggio.

- **Vista Arcana** si attiva tenendo indice e medio alzati per 1,5 secondi, premendo **V** o toccando l’occhio. Non costa magia. Rivela il ponte, le tracce nascoste, i ragni e la crepa nella corazza del Guardiano. La grotta facoltativa estende la durata da 8 a 12 secondi.
- **Guardiano antico**. Respingi i massi con il vento e para le onde con lo scudo. Nella seconda fase attiva la Vista, poi solleva e rilascia due massi con la telecinesi. La Vista corregge la traiettoria. Nella terza fase apri il guscio con il vento o l’esplosione e colpisci con i fulmini.
- Il livello e gli incontri sono in `public/data/levels/marsh.json`. Le creature e la Vista sono in `public/data/marsh.json`. Per le prove usa `?level=marsh`, `&step=fork`, `&step=shore` o `&step=boss`. Le prove usano lo stesso salvataggio della partita.

## Il gioco

Prima "fetta verticale" giocabile di un gioco web 3D tratto dal racconto fantasy **The Leprechaun Saga**. Il protagonista è il lepricauno **Wis** (sprite disegnati, configurabile in `public/data/characters.json`) e la magia si lancia **con i gesti delle mani** davanti alla webcam.

- Three.js con materiali PBR, ombre morbide, nebbia, tone mapping ACES, bloom, vignettatura e grana. La resa pittorica si attiva e disattiva con il tasto **P**.
- MediaPipe Hand Landmarker riconosce fino a 2 mani **interamente nel browser**: nessuna immagine esce dal dispositivo.
- Si può giocare anche senza fotocamera, con tastiera e mouse o con il touch.
- È un sito statico, quindi si pubblica su GitHub Pages senza server e senza chiavi API.
- Gira su PC (anche collegato alla TV) e su smartphone in orizzontale.

---

## 1. Avvio in locale

Requisiti: [Node.js](https://nodejs.org) 20 o più recente.

```bash
npm install
```

```bash
npm run dev
```

Apri l'indirizzo che compare nel terminale (di solito `http://localhost:5173`).
La fotocamera funziona su `localhost` e su HTTPS. Per provare dal telefono nella stessa rete serve HTTPS: il modo più semplice è pubblicare su GitHub Pages (sezione 2).

Altri comandi:

| Comando | A cosa serve |
|---|---|
| `npm run build` | crea la versione da pubblicare in `dist/` |
| `npm run preview` | prova la versione di `dist/` |
| `npm test` | test automatici del Gesture Engine (pose, colpo, vento, telecinesi, rune…) |

`npm install` copia da solo i file WASM di MediaPipe in `public/mediapipe/wasm` (script `scripts/copy-assets.mjs`). Il modello della mano `public/mediapipe/hand_landmarker.task` è già nel repository.

### Pagine utili

- `index.html`: il gioco.
- `gesture-test.html`: la **pagina di prova del Gesture Engine**. Mostra fotocamera, mano luminosa, anelli di conferma, eventi in tempo reale, rilevamenti al secondo e tempo d'inferenza. Ha anche una **mano simulata** comandata dal mouse (tasti 1–5 per le pose, rotella per la distanza, `M` per la seconda mano).

### Parametri di debug nell'indirizzo

- `?step=waves`: parte direttamente da un passo dello script del livello (`waves`, `puzzle`, oppure un numero).
- `?level=clearing`: carica un livello specifico.
- `?dev`: espone gli strumenti per i test automatici con la mano simulata, tra cui `__dev.spawnEnemy('banshee', 8, 0)` (chiave, distanza, angolo) per far comparire una creatura.
- `?hero=alf`: sceglie il protagonista da `characters.json` (`wis` sprite, `alf` procedurale).
- `?hands=2`: riconosce due mani (più lento; serve solo per l'Esplosione a due mani).
- `?delegate=cpu` / `?delegate=gpu`: forza dove gira il riconoscimento della mano (altrimenti lo sceglie da solo misurando).
- `?noworker`: riconoscimento della mano sul thread principale invece che nel Web Worker.
- Tasto **D**: pannello di debug con FPS, qualità, draw call, rilevamenti/s, inferenza, qualità del tracciamento e stato delle mani.

---

## 2. Pubblicare su GitHub Pages

Il repository contiene già il workflow `.github/workflows/deploy.yml`.

1. Carica il codice sul ramo `main` del repository GitHub.
2. Su GitHub apri **Settings → Pages** e in **Source** scegli **GitHub Actions** (si fa una volta sola).
3. A ogni `push` su `main` l'azione installa, esegue i test, costruisce e pubblica.
   L'indirizzo sarà del tipo `https://<utente>.github.io/<nome-repo>/`.

Il gioco usa percorsi relativi (`base: './'` in `vite.config.js`), quindi funziona in qualunque sottocartella senza modifiche.

---

## 3. Come si gioca

Il protagonista avanza da solo da un punto all'altro: le mani servono solo per la magia.
Ai **bivi** compaiono a terra due o tre rune luminose, una per strada. Per scegliere:
- Con la **mano**, tieni la punta dell’indice sulla runa per 1,25 secondi.
- **mouse**: clicca la runa (o tienici sopra il puntatore);
- **touch**: tocca la runa;
- **tastiera**: 1 / 2 / 3, oppure ← / → e Invio.

Nella radura, dopo il ruscello, si sceglie tra l'**albero cavo** (lore sulla lanterna e un piccolo agguato) e la **riva del ruscello** (lore e vita e magia ricaricate).
La radura prevede poi tre ondate di **creature d'ombra** (fumo e braci). Poi c'è un **enigma**: due rocce da posare sulle pietre runiche con la telecinesi e la lanterna nell'albero cavo da accendere con un colpo di energia. Risolto l'enigma, il sigillo si dissolve e il sentiero sale sulla collina.

| Incantesimo | Gesto (fotocamera) | Tastiera e mouse | Touch |
|---|---|---|---|
| Scudo di luce | palmo aperto **tenuto** (dura finché lo tieni) | tieni premuto Spazio o il tasto destro | tieni premuto il pulsante |
| Colpo di energia | **pugno**, tira indietro, **spingi** verso lo schermo (più carichi, più è forte) | tieni premuto e rilascia il clic sinistro (o F) | tieni premuto e rilascia |
| Raffica di vento | **palmo che scorre** di lato | Q / E | pulsanti ⟵ ⟶ |
| Telecinesi | **indice teso = puntatore**: tienilo su una roccia finché il cerchio si riempie per prenderla, sulla pietra runica per appoggiarla; **mano aperta** per lasciarla o lanciarla | tieni premuto T sopra una roccia, muovi il mouse, rilascia | trascina un dito partendo da una roccia |
| Esplosione | **pugno** tenuto un attimo, poi **apri la mano di scatto**; con `?hands=2` anche **due mani** vicine che **si allargano** (lunga ricarica) | R | pulsante |
| Runa dei fuochi fatui | **due dita → pugno → due dita** in sequenza | 1 | pulsante |

Altri tasti: **Esc** pausa, **P** resa pittorica, **D** debug.

### Regole del sistema di gesti

1. Ogni azione è una **posa tenuta** (0,3–0,4 s) oppure un **gesto ampio**, mai un movimento fine.
2. Il feedback visivo è continuo: mano luminosa, **anello** che si riempie mentre la posa viene confermata, **runa** che si accende al lancio.
3. Il tempo rallenta mentre prepari un incantesimo, i nemici si annunciano con un cerchio di braci, i bersagli sono grandi e la **mira è assistita**.
4. Il **filtro One Euro** sui 21 punti elimina il tremolio senza ritardo. Si elabora sempre il fotogramma più recente, mai una coda.
5. La **calibrazione** dura circa 20 s (palmo, pugno, pizzico) e restituisce soglie personali, salvate nel browser. La distanza consigliata è 1–2 m.
6. Il pannello di debug mostra FPS e qualità del tracciamento.

---

## 4. Struttura del progetto

```
public/
  data/
    spells.json        incantesimi: tipo, colori, costi, ricariche, gesti/tasti/touch
    enemies.json       nemici: vita, velocità, resistenze, sprite, deformazione, animazione, particelle
    characters.json    protagonisti: viste dello sprite, punto di lancio, ritratti
    gestures.json      parametri del Gesture Engine e sequenze delle rune
    lore.json          testi del racconto (IT/EN) → da sostituire con i tuoi
    quality.json       preset Alto/Medio/Basso e soglie della qualità automatica
    levels/clearing.json   il livello: terreno, atmosfera, oggetti, percorso, script, musica
    i18n/it.json, en.json  testi dell'interfaccia
  assets/characters/   sprite del protagonista (viste fronte/retro/profili, ritratti)
  assets/creatures/    pose disegnate delle creature (idle/attack/weak, webp)
  mediapipe/           modello della mano + WASM (in locale, niente CDN)
src/
  core/      Game (ciclo, mira assistita, slow-motion), QualityManager, AssetLoader, EventBus, math
  gestures/  GestureEngine, HandTracker (MediaPipe), OneEuroFilter, PoseClassifier, Calibration, mano simulata
  input/     InputManager: gesti, tastiera/mouse e touch → stesse "azioni"
  spells/    SpellSystem + types/ (Shield, Bolt, Gust, Telekinesis, Nova, Wisps)
  entities/  Alf (procedurale), SpriteHero (Wis), nemici (enemies/: Creature, CreatureSprite, ombre, Rovospino, Banshee, Sciame, Golem di torba), props.js
  world/     Level (da JSON), Director (script), Terrain, Atmosphere, Vegetation, Water, Wind, texture procedurali
  fx/        particelle, deformazione degli sprite (spriteDeform.js), luci dinamiche, post-processing (bloom, shockwave, resa pittorica)
  camera/    camera in terza persona sopra la spalla
  audio/     Web Audio: tema d'armonica generativo + effetti sintetizzati
  ui/        interfaccia, sovraimpressione della mano, stili
tests/       test del Gesture Engine (node --test)
tools/       slice_creature_sheets.py: ritaglia i fogli di sprite delle creature in pose webp
```

Il Gesture Engine non sa nulla del gioco: emette eventi puliti (`pose:start`, `push`, `swipe`, `pinch:start/move/end`, `spread`, `burst`, `sequence`…). `InputManager` li traduce in **azioni** (`{spell, phase, aim, …}`), come fa con tastiera, mouse e touch.

---

## 5. Aggiungere un incantesimo

**A) Stesso effetto, parametri diversi.** Aggiungi una voce in `public/data/spells.json`:

```json
{
  "id": "bolt_ice",
  "type": "bolt",
  "name": "spells.bolt_ice",
  "rune": "bolt",
  "color": [0.5, 0.8, 1.0],
  "trigger": { "gesture": "hold:two", "keys": ["KeyG"], "touch": "button" },
  "cost": 20, "cooldown": 2, "damage": [30, 80], "speed": 16, "splash": 3, "knockback": 3,
  "sound": "bolt"
}
```

Poi aggiungi il nome in `public/data/i18n/it.json` e `en.json` (sezione `spells`).

Gesti disponibili per `trigger.gesture`:
- `hold:palm`, `hold:fist`, `hold:pinch`, `hold:two`, `hold:point` (posa tenuta)
- `push` (pugno spinto)
- `swipe` (palmo di lato)
- `pinch` (presa: indice puntato o pizzico, trascinamento, rilascio aprendo la mano)
- `spread` (due mani che si allargano)
- `burst` (pugno che si apre di scatto)
- `sequence:<id>`

Valori per `trigger.touch`: `hold`, `charge`, `swipe`, `drag`, `button`.

**B) Effetto nuovo.**
1. Crea `src/spells/types/MioSpell.js` che estende `BaseSpell` e implementa `handle(phase, payload)` e `update(dt)`. Prendi esempio da `GustSpell.js`, il più semplice.
2. Registralo in `src/spells/types/index.js`: `mio: MioSpell`.
3. Usa `"type": "mio"` nel JSON.

Nel contesto `this.world` trovi `scene`, `alf`, `enemies`, `rocks`, `fx.glow` / `fx.smoke` (particelle), `lights.request()` (luci dinamiche), `post.shock()` (distorsione), `camera.shake()`, `audio.play()` e `findTarget(aim)` (mira assistita).

**Una nuova runa (sequenza di pose):** aggiungi in `public/data/gestures.json` → `sequences` una voce come `{ "id": "rune_fuoco", "poses": ["point", "fist", "point"] }` e collegala a un incantesimo con `"gesture": "sequence:rune_fuoco"`. Un incantesimo può avere più gesti: `"gestures": ["burst", "spread"]`. Evita il passaggio pugno → palmo nelle rune: è il gesto dell'Esplosione. Il glifo della runa si disegna in `RUNE_GLYPHS` (`src/ui/HandOverlay.js`).

**Un suono nuovo:** aggiungi una funzione in `src/audio/sfx.js` (`SFX.mioSuono`) e usa `"sound": "mioSuono"`.

---

## 6. Aggiungere un nemico

**Stesso comportamento** (creatura d'ombra): aggiungi una voce in `public/data/enemies.json`:

```json
"shade_fast": {
  "type": "shadow",
  "name": { "it": "Ombra lesta", "en": "Swift shade" },
  "health": 40, "speed": 2.2, "radius": 0.7, "height": 1.6,
  "damage": 10, "attackRange": 1.8, "attackCooldown": 1.4, "mass": 1,
  "announce": 1.5, "smoke": 0.9, "embers": 1.2, "eyeColor": [0.4, 0.8, 1.0]
}
```

Poi usala nelle ondate del livello: `{ "enemy": "shade_fast", "count": 4, ... }`.

**Comportamento nuovo:** estendi `Creature` (`src/entities/enemies/Creature.js`) e registra la classe in `src/entities/enemies/index.js`. `Creature` gestisce già vita, resistenze per tipo di danno (`resist`: `bolt`, `splash`, `gust`, `nova`, `wisp`, `rock`, `shield`, `reflect`), finestre di vulnerabilità (`weakMult`), il suggerimento al primo incontro (`hint`) e lo sprite.

**Sprite disegnati:** aggiungi alla voce un blocco `sprite`:

```json
"sprite": {
  "poses": { "idle":   { "image": "assets/creatures/x_idle.webp", "size": [466, 587], "foot": 579, "scale": 1 },
             "attack": { ... }, "weak": { ... } },
  "height": 2.7, "selfLight": 0.16, "center": 0.55, "lightScale": 0.25,
  "unlit": false, "translucent": false,
  "deform": { "sway": 0.05, "flutter": 0.015, "ripple": 0, "pulse": 0, "swirl": 0, "speed": 0.9 },
  "anim":   { "breathe": 0.01, "sway": 0.008, "bob": 0.05, "rock": 0.035, "stepRate": 3.5, "lean": 1, "lunge": 1 },
  "particles": [ { "type": "leaf", "rate": 1.2, "color": [0.22, 0.2, 0.08], "band": [0.5, 0.95], "agitation": 4 } ]
}
```

Le pose passano l'una nell'altra con una dissolvenza; `deform` muove i vertici dello sprite (ondeggiamento, svolazzo, increspature, pulsazione, vortice), `anim` dà peso (respiro, passo con dondolio, inclinazione in anticipo dell'attacco e slancio nel colpo) e `particles` aggiunge particelle legate al corpo (`type`): foglie (`leaf`), gocce (`drip`), foschia (`mist`) o scintille (`spark`). Per ricavare le pose da un foglio di sprite: `python3 tools/slice_creature_sheets.py`.

---

### Animazione ibrida nella radura

Il Gigante di Torba usa una gerarchia di articolazioni 3D in `src/entities/enemies/PeatRig.js`. La posa `idle` fornisce la texture. Le coordinate UV sono tarate sul disegno originale di 576 × 638 pixel. Se cambi l'inquadratura del disegno, aggiorna anche le zone campionate da `volume`. Dopo il primo lancio il gigante avanza tra un tiro e l'altro. A distanza ravvicinata batte i pugni sul terreno e rimane vulnerabile per `stuckTime` secondi.

Per Wis, `"staff": true` in `characters.json` aggancia il punto di lancio al cristallo del bastone 3D. Le altre viste del personaggio condividono la stessa impugnatura. I personaggi a sprite senza bastone usano `castPoint`.

## 7. Aggiungere un livello

1. Copia `public/data/levels/clearing.json` in `public/data/levels/<nuovo>.json` e cambia `id`.
2. Modifica:
   - `terrain`: dimensione, rumore, colline, ruscello, sentiero (coordinate in metri; il protagonista parte a sud e guarda a nord)
   - `atmosphere`: cielo, nebbia, sole, lucciole; `hdri` per un HDRI vero
   - `vegetation`: numero di alberi, erba, felci
   - `props`: oggetti di scena (`tree`, `hollowTree`, `boulder`, `log`, `sealGate`, `model` per un glTF)
   - `interactives`: `rock`, `runePlate`, `lantern`
   - `waypoints`: i punti in cui si ferma il protagonista, ciascuno con `look`, il punto verso cui guarda la camera
   - `script`: la sequenza degli eventi
   - `music`: tempo, tonalità e modo del tema d'armonica
3. Collega i livelli: nel livello precedente imposta `"next": "<nuovo>"`. Alla vittoria compare **Continua**. Puoi anche aprire direttamente `?level=<nuovo>`.

Passi dello script disponibili:

| Passo | Esempio |
|---|---|
| `place` | `{ "do": "place", "at": "start" }` |
| `say` | `{ "do": "say", "text": "intro", "time": 5 }` (chiave di `lore.json`) |
| `move` | `{ "do": "move", "to": "center" }` |
| `waves` | `{ "do": "waves", "waves": [ { "delay": 1, "spawns": [ { "enemy": "shade", "count": 3, "angle": [-40, 40], "distance": [15, 19], "interval": 2 } ] } ] }` |
| `puzzle` | `{ "do": "puzzle", "id": "x", "requires": [ { "type": "plateWeighted", "target": "plateWest" }, { "type": "lanternLit", "target": "hollowLantern" } ] }` |
| `open` | `{ "do": "open", "target": "pathSeal" }` |
| `wait` | `{ "do": "wait", "time": 2 }` |
| `end` | `{ "do": "end", "result": "victory" }` |
| `choose` | `{ "do": "choose", "id": "fork", "prompt": "forkChoice", "options": [ { "id": "tree", "label": "pathTree", "rune": "tree", "toward": "westGlade", "color": [1, 0.7, 0.4], "then": [ …passi… ] } ] }` |
| `restore` | `{ "do": "restore", "health": 100, "mana": 100, "banner": "streamBlessing" }` |

Con `choose` i passi `then` dell'opzione scelta vengono eseguiti subito dopo il bivio, poi lo script riprende. Dentro `then` puoi usare qualsiasi passo, anche ondate o un altro bivio. `toward` è il punto del percorso verso cui si orienta la runa, `rune` è un simbolo di `RUNE_GLYPHS` (`src/ui/HandOverlay.js`), `label` e `prompt` sono chiavi di `lore.json` o testi `{ "it": …, "en": … }`. La scelta fatta resta in `director.choices` e viene emessa come evento `choice`: è il punto da cui partire per far cambiare il seguito della storia in base alle scelte.

Per un passo nuovo aggiungi un metodo `step_<nome>` in `src/world/Director.js`. Per un tipo di oggetto nuovo aggiungi un costruttore in `PROP_BUILDERS` (`src/world/Level.js`) o in `INTERACTIVE_TYPES` (`src/entities/props.js`).

---

## 8. Lore, modelli e risorse CC0

- **Testi del racconto**: sono tutti in `public/data/lore.json`, in italiano e inglese. Sono segnaposto da sostituire con quelli di *The Leprechaun Saga*.
- **Protagonista a sprite**: in `public/data/characters.json` ogni personaggio ha le viste (`front`, `back`, `side_left`, `side_right` con il loro angolo), il pivot dei piedi, il punto da cui parte la magia e i ritratti per i dialoghi. La normal map viene calcolata dallo sprite. Nei testi `{hero}` diventa il nome del protagonista.
- **Protagonista con un modello vero**: nel livello aggiungi `"hero": { "model": "assets/models/alf.glb", "scale": 1 }`. Il segnaposto procedurale viene nascosto e, se il glTF contiene animazioni, parte la prima.
- **Modelli glTF compressi** (Draco, KTX2, Meshopt) sono supportati. Mettili in `public/assets/models/` e usali con `{ "type": "model", "url": "assets/models/x.glb", "x": 0, "z": 0 }`. Per comprimere: `npx @gltf-transform/cli optimize in.glb out.glb --compress draco --texture-compress webp`.
- **HDRI** (es. da [Poly Haven](https://polyhaven.com/hdris), CC0): mettilo in `public/assets/hdri/` e scrivi `"hdri": "assets/hdri/forest_dusk_1k.hdr"` in `atmosphere`. Sostituisce cielo e illuminazione procedurali.
- **Texture**: oggi terreno, corteccia, roccia, foglie e acqua sono generate dal codice (`src/world/ProcTextures.js`), quindi non c'è alcun file esterno. Per usare texture CC0 vere, sostituisci le funzioni corrispondenti con un `TextureLoader`.

---

## 9. Qualità e prestazioni

- La modalità **Automatica** parte da Bassa su telefono, Media su PC oltre due milioni di pixel e Alta sugli altri PC. La qualità scende sotto 40 FPS e risale sopra 57 FPS per periodi prolungati. Se il livello Basso scende sotto 30 FPS, il gioco può ridurre ancora la risoluzione interna. Menu e pausa aggiornano la scena 3D al massimo dieci volte al secondo.
- Il preset decide risoluzione, ombre, bloom, densità di erba e particelle, numero di luci dinamiche e frequenza del riconoscimento della mano (30/24/15 al secondo).
- Le luci dinamiche sono un insieme fisso "prestato" agli effetti, così non si ricompilano gli shader a metà partita.

## 10. Privacy

Il riconoscimento della mano avviene **solo nel browser** (MediaPipe in WebAssembly/WebGL, servito dallo stesso sito). Nessun fotogramma viene inviato o salvato. Nel browser restano solo le preferenze: lingua, qualità, volumi e soglie della calibrazione.

## 11. Licenze e crediti

- [three.js](https://threejs.org) (MIT), [postprocessing](https://github.com/pmndrs/postprocessing) (Zlib), [MediaPipe Tasks Vision](https://developers.google.com/mediapipe) e modello Hand Landmarker (Apache 2.0), [Vite](https://vitejs.dev) (MIT).
- Sprite di Wis e delle creature: dai pacchetti grafici dell'autore del progetto.
- Ambiente, texture, musica ed effetti sonori sono generati dal codice di questo progetto.
