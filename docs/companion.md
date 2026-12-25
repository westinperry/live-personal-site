# Homepage companion

The default companion is BlockImagine’s Medieval Alchemist. The [model](../static/companion/models/Alchemist.glb) and [still pose](../static/companion/alchemist.webp) come from `07-alchemist` in the BlockImagine v2 voxel pack. The GLB includes its texture and walk, idle and potion inspection clips. The homepage works from a fresh checkout without the source ZIP. [Package API](../packages/companion/README.md) · [Model credits](../static/companion/models/CREDITS.md)

## Playground

Open **Playground** from the homepage or go to `/playground`. In **Scene**, choose a character, switch between **Trail** and **Free** movement, set the walk speed, and preview an animation in place.

- In **Stations**, add a prop or select one from the stage or the station menu. Drag it along the trail or across the scene in Free mode. Edit its label, prop type, interaction clip, duration, or position.
- In **Path**, draw a trail by placing waypoints on the stage. Drag, insert, or remove waypoints and adjust smoothing.
- In **Behavior**, control idle movement, viewport following, the spawn shortcut, and whether stations trigger when they enter view.
- In **Model**, open a local animated GLB, assign its idle and walk clips, and apply it to the scene. You can also map an interaction clip and adjust the model's scale, floor offset, and facing.

Edits live on the open playground page. Use **Export JSON** to save a local configuration before reloading or leaving, and **Import JSON** to restore it later. JSON includes the model filename and clip assignments. Reattach the matching GLB in **Model** when restoring a custom character. **Reset** restores the default Alchemist scene.

## Optional beach character preview

The preview also offers the [earlier beach character](companion-review/beach.webm) when its prepared files are available. The development server, validation and app build prepare the beach character if the original `lowpoly.zip` and `animations.zip` are in `char/`. These licensed archives and their generated model data are excluded from Git. Run `npm run companion:prepare` to force regeneration.

## Run locally

Use Node 24.10 or later on 24.x and npm at the repository root. Follow the [local setup](../README.md) with an isolated MySQL 8 schema and separate upload directory. Set `DATABASE_URL` explicitly for the disposable database. The seed edits content. Keep it away from live data.

```sh
npm ci
npm run companion:validate
npm run check
npm test
npm run build:app
node scripts/test-routes-production.mjs
npm run test:e2e
npm run companion:pack-test
npm run companion:preview
```

Install Playwright Chromium first if needed. The preview is a separate local Vite app at `http://127.0.0.1:5198`. Switch actor and stop with the selectors. Choose a page entrance mode and corner, then select **Replay entrance**. Use the preview to test the other stations. Selecting RobotExpressive at the camera displays the missing clips and uses text. Use `npm run dev` for the site. Development, tests, checks and the Node build regenerate the package. Rerun `npm run companion:build` after editing the package during development.

## Configuration and rollback

The existing Hostinger application root, Node adapter and single lockfile remain in place. The normal production build runs migrations. Use `build:app` for build-only verification. Nothing in the companion needs database tables or a service. The historical Football migrations remain unchanged. The route smoke test checks anonymous, member and administrator access in the built app.

Set `PUBLIC_COMPANION=off` and restart the Node app to hide the character and controls. Set it to `still` for a stationary illustration. The default is on. The footer’s Hide companion button saves the visitor’s choice locally. Visitors who prefer reduced motion see the illustration until they explicitly select a destination. Animation stops again when the requested walk or interaction finishes.

## Edit the homepage trail

- The four `data-trail` markers in `src/routes/+page.svelte` determine where the path crosses each section. The station fractions in `src/lib/pixel/Trail.svelte` measure from the start of each crossing in walking order.
- The package’s [WindingTrail](../packages/companion/docs/winding-trail.md) measures the page and moves one character along the entire path. The site passes its station list, artwork and gestures from `src/lib/pixel/Trail.svelte`. Click or tap the path to send him there. With the trail focused, arrow keys move the destination along the path. Choose a station to have him approach it, inspect a potion, play the keyboard, take a photo or post a letter, then idle and glance around. A new selection can interrupt a walk or gesture.
- Double-click the trail to spawn at that point. Double-click a station to spawn beside it and interact once. With the path focused, Enter spawns at the selected destination. Reduced motion skips the burst. The [package action controller](../packages/companion/docs/custom-renderers.md#handle-clicks) handles event bindings and the spawn animation.
- Scrolling keeps him on the trail. He walks every bend at the same pace, even offscreen. After a long scroll he can take a while to catch up. He stops with a margin above his hat or below his boots. He only visits a station on request. Opening a project, photo or About dialog temporarily pauses the animation.
- The Contact postcard uses the same public links as About, in the order set by `about_links`, plus an optional email or URL from `site_settings.footer_contact`. With neither configured, the contact section and mailbox are hidden. The mailbox animation never sends a message.
- Edit the terrain in `ground.ts`, the campfire, synth, camera and mailbox artwork in `Station.svelte`, and the companion’s gestures in `gestures.ts`, all under `src/lib/pixel`.
- Adjust `speed` and `verticalSpeedMultiplier` in `src/lib/companion/characters/alchemist.ts`. The walking clip rate is calculated from speed, model scale and stride length. `src/lib/companion/characters/site.ts` selects the model.

## Replace the demo

1. Westin prepares a full-body cartoon A-pose with separate limbs, visible hands and boots, a plain background and empty hands. Use only a reference suitable for sending to the third-party [Image to Rigged 3D Model Space](https://huggingface.co/spaces/Deus358/image-to-rigged-3d). Start at 1024 resolution and texture size, with the lowest practical face target. Inspect all sides, auto-rig and download the GLB. The running site never calls the generator.
2. Keep private photos, authoring files and editable masters outside the public tree. In Blender clean the mesh, check shoulder, wrist, knee, hip and boot deformation, and retarget or author compatible animations. Export self-contained glTF 2 binary with +Y up, +Z forward and origin at the soles. Verify distribution rights for all motions, models and textures.
3. Save the reviewed export at `static/companion/models/westin-v1.glb`. Copy the Rogue manifest to `src/lib/companion/characters/westin.ts`. Set URL, scale, floor, facing, walking speed, clip names, original bone names, socket offsets, markers, approach offsets and fallback illustration. Remove the Rogue-specific customize callback, unused equipment names and unavailable clips. Keep idle and walk. Calibrate the procedural routines for the new proportions.
4. Add the candidate to the validator list in `scripts/validate-companion.ts` and selector in `preview/Preview.svelte`. Run validation and test contacts, interruption, mobile layout and still mode before changing the host. The validator checks the manifest and binary inventory. Visual inspection remains necessary for deformation and proportions.
5. A future licensed `samoyed-v1.glb` belongs only in the About factory. Keep the tail and head motions coordinated with the hand and dispose stale results. No GLB upload route was added. The editor still accepts only JPEG, PNG and WebP.

Deployment and [npm publication](https://github.com/westinperry/companion/blob/main/CONTRIBUTING.md#publish-a-release) are separate steps for the owner.

## Earlier cowboy walk

Watch the trip on [desktop](companion-review/cowboy-walk.webm) or [mobile](companion-review/cowboy-walk-mobile.webm). Both recordings show the cowboy moving from the fence to the camera, walking down alongside the photos to the laptop and walking back up to the camera. The mobile recording also shows both waiting corners. The outfit is built in `src/lib/companion/characters/cowboy.ts` after loading the original pinned model. The hat follows the head joint and the buckle follows the spine.

## Earlier review results before the cowboy update

- [Desktop recording](companion-review/1280.webm) and [touch viewport recording](companion-review/360.webm) show the fence, native scrolling and pickup. The desktop run interrupts the camera, visits the [workbench](companion-review/type1280.jpg), pets the [About dog](companion-review/pet1280.jpg) and exits to Log. Compare the camera at [1280 pixels](companion-review/shoot1280.jpg) and [360 pixels](companion-review/shoot360.jpg).
- The alternate rig [walks](companion-review/robotwalk.jpg), [waves](companion-review/wave.jpg) and [uses a text fallback](companion-review/robot.jpg) for unavailable actions. The loader uses local assets only. Blob IDs matched both pinned downloads. Rogue has 76 clips, 6,377 triangles including hidden equipment and 3,616,284 bytes. RobotExpressive has 14 clips, 3,237 triangles and 463,988 bytes. Both are below the triangle budget.
- Visual review found the lens at face height, feet near the contact shadow and the laptop within reach. The fence was moved behind the actor. Grip and release are approximations. The crouch brings the faces close enough to obscure the petting hand, and the short walk has no foot locking. Recheck contact and sliding with the final rig. The reserved spaces kept controls separate from the demo photographs and captions. Review unusually long edited introductions separately.
- On an AMD Ryzen 7 8845HS running headless Chromium with SwiftShader enabled, the built app on loopback transferred 3,616,584 bytes for Rogue including headers. The 1280 × 800 recording had first contentful paint at 120 ms and the actor settled by 1.75 s. The 360 × 740 touch emulation had first contentful paint at 44 ms and the actor settled by 1.57 s. Over 70 animation-frame intervals during camera use the median was 16.7 ms and p95 was 17.0 ms in both recordings. These are browser frame intervals on one laptop. Physical phone, GPU timing and real network performance remain unmeasured.
- A fresh copy passed npm ci, both Svelte checks, 63 unit tests, build:app and 16 Chromium tests. The protected Firebase editor CRUD test skipped without E2E_ADMIN_EMAIL and E2E_ADMIN_PASSWORD. The separate authorization suite covered private media and Budget. The Node smoke test returned 200 for Budget and 404 for both retired paths with member locals. Login with a live Firebase identity was not exercised.
- The packed example installed with one Three.js instance in an unrelated temporary app and passed SSR, hydration and Wave. Browser checks included all three widths, back and forward, delayed About loading, interruptions, reduced motion, preference persistence, orientation, gallery focus, disabled WebGL, missing model and failed texture. Separate smoke runs confirmed empty Photos and Log, About without links, JavaScript disabled and PUBLIC_COMPANION=off. Use the standard Playwright port 5173 for the existing Firebase assertions.
