# Playerr

Build realistic 3D worlds in **Playerr Studio** or play the premade ones (Coral Isle, Neon Harbor, Alpine Lake,
Sky Obby, The Glass Museum, Red Rock Canyon) with friends. Sign-in is **Continue with Sync** only.

Everything in this folder is static (HTML, CSS, JS) and can be dropped straight into **Cloudflare Pages**.
The one server piece, `worker/playerr-service.js`, is a separate Cloudflare Worker.

## 1. Firebase (database)
1. Firebase console → **Authentication → Sign-in method → Anonymous → Enable**.
   (Anonymous auth only proves “this browser”; who the person is comes from Sync.)
2. **Realtime Database → Rules**: paste the contents of `firebase/database.rules.json` and **Publish**.
   To change the rules later, edit `tools/build_rules.py` and run `python3 tools/build_rules.py`.
3. Authentication → Settings → **Authorized domains**: add `playerr-a6i.pages.dev`.

## 2. playerrService worker
1. Cloudflare → Workers → create a worker named **playerrservice** (→ `playerrservice.rec-proxy.workers.dev`).
2. Paste `worker/playerr-service.js` as its code.
3. Settings → Variables and secrets:
   - `SERVICE_KEY` (secret): your Sync client secret.
   - `ID_SALT` (secret, recommended): any long random text. **Set it once and never change it** — player ids
     are derived from it, so changing it would give everyone a new, empty account.
4. Recommended: create a KV namespace (e.g. `PLAYERR_LIMITS`) and bind it as **`LIMITS`**. It counts Script Help
   questions (50 per person per day). Without it, the limit is only counted per worker instance.

## 3. Sync
Your Sync app needs `playerr-a6i.pages.dev` as an authorised domain. Playerr sends people back to
`https://playerr-a6i.pages.dev/callback` and asks for **name**, **email** and **banned**.

## 4. Cloudflare Pages
Upload this whole folder as the project (it serves at `playerr-a6i.pages.dev`). No build step.
`_headers` sets caching and security headers. If your domain changes, nothing in the code needs editing —
it uses whatever address it's served from (just update the Sync and Firebase authorised domains).

## Run it on your computer
```
python3 tools/serve.py
```
Open http://localhost:8080. Add `?offline=1` to any page (e.g. `/play.html?world=island&offline=1`) to look
around the worlds without signing in — this only works on localhost.

## What's where
| Folder | What it does |
| --- | --- |
| `index.html`, `play.html`, `studio.html`, `room.html`, `profile.html`, `friends.html`, `settings.html`, `callback.html` | The pages |
| `css/` | Look and feel (desktop + phone) |
| `js/core/` | Config, Firebase, Sync sign-in, settings (66 of them), friends, rooms, photos, navigation |
| `js/engine/` | The 3D engine: renderer + post-processing, sky & time of day, terrain, water, real-time reflections, grass & trees, weather, lights, physics, characters, camera, controls, multiplayer, chat, audio |
| `js/worlds/` | The six premade worlds and the Studio templates |
| `js/scripting/` | Room scripts (sandboxed Web Worker), the game API, Script Help (Dash Lite 1.2) |
| `js/studio/` | Studio editor: gizmos, undo/redo, Explorer, Properties, World and Script panels |
| `worker/` | playerrService (Sync code exchange + Script Help) |
| `firebase/` | Database security rules |
| `tools/` | Local server and the rules generator |
| `img/worlds/` | Thumbnails of the premade worlds |

## Good to know
- **Room scripts run on each player's own device** in a locked-down Web Worker (no network, storage or page
  access). That keeps them safe, but it means two players don't share script state — e.g. a coin one player
  collects is only gone for them.
- **Banned accounts**: Playerr asks Sync on every visit; a banned account sees the banned screen and can't play.
- **Deactivated accounts** hide the profile and every room the person owns. Signing in again offers to reactivate
  (about 20 seconds).
- **Photos** are compressed to small JPEGs and stored in the Realtime Database (the free plan has 1 GB).
- Graphics are as realistic as a browser can manage (physically based materials, real-time reflections, filmic
  tone mapping, ambient occlusion, bloom, shadows, animated motion-captured characters). Phones automatically use
  lighter settings; everything is adjustable in Settings → Performance.
- The characters and a few textures come from the three.js example library via jsDelivr.

## Art credits
- **Photo-scanned building textures** (`assets/textures/scan/`): [Poly Haven](https://polyhaven.com), CC0 — see `sources.json` for each one.
  Settings → Graphics → "Photo-scanned textures" switches them off.
- **Characters**: Vanguard, Michelle and X Bot from the three.js examples; Riley, Big Vegas, Clown and Goblin from the
  [Babylon.js asset library](https://github.com/BabylonJS/Assets) (CC BY 4.0 for the library; the originals are Mixamo / Ready Player Me
  characters — check Adobe Mixamo's terms before a commercial launch).
- **Sports car** (`assets/models/cars/`): Ferrari 458 Italia model by [vicent091036](https://sketchfab.com/models/57bf6cc56931426e87494f554df1dab6) on Sketchfab, as shipped with the three.js examples — check its licence before a commercial launch.
- **Other textures**: three.js examples (brick, hardwood, grass, water normals).
