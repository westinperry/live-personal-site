# Homepage companion

The site uses [AmeerHamza3d’s beach character](https://www.cgtrader.com/free-3d-models/character/man/stylized-beach-male-character-cartoon-boy-rigged-and-animated). [Watch the earlier archive recording](companion-review/beach.webm) to see the entrance, camera pickup and laptop interaction. The [still pose](../static/companion/beach.png) comes from the same rig. [Package API](../packages/companion/README.md) · [Model credits](../static/companion/models/CREDITS.md)

## Prepare the beach character

Keep the original `lowpoly.zip` and `animations.zip` in `char/` at the project root. These licensed archives and the generated model data are excluded from Git. For a fresh build on a different machine, supply both archives privately before building, or deploy the complete local build. A checkout without the archives or previously prepared files uses the [cowboy](companion-review/cowboy.png).

The development server, validation and app build run the preparation step automatically when the archives are present and newer than the generated files. Run `npm run companion:prepare` to force regeneration. The script simplifies the skinned mesh to 35,992 triangles and combines its embedded texture with idle, walking, running and talking tracks. It converts the hip axis and removes forward travel so the companion controls distance. The site loads the scene description lazily and fetches a 3,028,100-byte buffer. Only the FBX motions are used, so FBXLoader warnings about discarded skin weights on the unused FBX meshes do not affect the GLB skin.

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

Set `PUBLIC_COMPANION=off` and restart the Node app to hide the character and controls. Set it to `still` for a stationary illustration. The default is on. The footer’s Hide companion button saves the visitor’s choice locally. Visitors who prefer reduced motion start with the illustration and can select Play walk to load the animated character.

## Edit the homepage trail

- The three `data-trail` markers in `src/routes/+page.svelte` determine where the path crosses each section. The station fractions in `src/lib/pixel/path.ts` measure from the start of each crossing in walking order.
- `src/lib/pixel/Trail.svelte` measures the page and moves one walker along the visible part of the trail. He approaches a fully visible station, performs its gesture once and idles there. Scrolling can change his destination. If he has left the screen, he walks back in from the corresponding edge. When no station fits, he waits on the visible trail. The walk pauses during a project, photo or About dialog. Use the play and pause button at the beginning of the trail to control it manually.
- Edit the terrain in `ground.ts`, the campfire, synth and camera artwork in `Station.svelte`, and the companion’s gestures in `walker.ts`, all under `src/lib/pixel`.
- Adjust `walkSpeedMultiplier` and `verticalSpeedMultiplier` in `src/lib/companion/characters/beach.ts`. The same walking multiplier sets stride timing and distance. `src/lib/companion/characters/site.ts` selects the model.

## Replace the demo

1. Westin prepares a full-body cartoon A-pose with separate limbs, visible hands and boots, a plain background and empty hands. Use only a reference suitable for sending to the third-party [Image to Rigged 3D Model Space](https://huggingface.co/spaces/Deus358/image-to-rigged-3d). Start at 1024 resolution and texture size, with the lowest practical face target. Inspect all sides, auto-rig and download the GLB. The running site never calls the generator.
2. Keep private photos, authoring files and editable masters outside the public tree. In Blender clean the mesh, check shoulder, wrist, knee, hip and boot deformation, and retarget or author compatible animations. Export self-contained glTF 2 binary with +Y up, +Z forward and origin at the soles. Verify distribution rights for all motions, models and textures.
3. Save the reviewed export at `static/companion/models/westin-v1.glb`. Copy the Rogue manifest to `src/lib/companion/characters/westin.ts`. Set URL, scale, floor, facing, walking speed, clip names, original bone names, socket offsets, markers, approach offsets and fallback illustration. Remove the Rogue-specific customize callback, unused equipment names and unavailable clips. Keep idle and walk. Calibrate the procedural routines for the new proportions.
4. Add the candidate to the validator list in `scripts/validate-companion.ts` and selector in `preview/Preview.svelte`. Run validation and test contacts, interruption, mobile layout and still mode before changing the host. The validator checks the manifest and binary inventory. Visual inspection remains necessary for deformation and proportions.
5. A future licensed `samoyed-v1.glb` belongs only in the About factory. Keep the tail and head motions coordinated with the hand and dispose stale results. No GLB upload route was added. The editor still accepts only JPEG, PNG and WebP.

The code license needs an owner decision before publication. Deployment and npm publication remain separate owner steps.

## Earlier cowboy walk

Watch the trip on [desktop](companion-review/cowboy-walk.webm) or [mobile](companion-review/cowboy-walk-mobile.webm). Both recordings show the cowboy moving from the fence to the camera, walking down alongside the photos to the laptop and walking back up to the camera. The mobile recording also shows both waiting corners. The outfit is built in `src/lib/companion/characters/cowboy.ts` after loading the original pinned model. The hat follows the head joint and the buckle follows the spine.

## Earlier review results before the cowboy update

- [Desktop recording](companion-review/1280.webm) and [touch viewport recording](companion-review/360.webm) show the fence, native scrolling and pickup. The desktop run interrupts the camera, visits the [workbench](companion-review/type1280.jpg), pets the [About dog](companion-review/pet1280.jpg) and exits to Log. Compare the camera at [1280 pixels](companion-review/shoot1280.jpg) and [360 pixels](companion-review/shoot360.jpg).
- The alternate rig [walks](companion-review/robotwalk.jpg), [waves](companion-review/wave.jpg) and [uses a text fallback](companion-review/robot.jpg) for unavailable actions. The loader uses local assets only. Blob IDs matched both pinned downloads. Rogue has 76 clips, 6,377 triangles including hidden equipment and 3,616,284 bytes. RobotExpressive has 14 clips, 3,237 triangles and 463,988 bytes. Both are below the triangle budget.
- Visual review found the lens at face height, feet near the contact shadow and the laptop within reach. The fence was moved behind the actor. Grip and release are approximations. The crouch brings the faces close enough to obscure the petting hand, and the short walk has no foot locking. Recheck contact and sliding with the final rig. The reserved spaces kept controls separate from the demo photographs and captions. Review unusually long edited introductions separately.
- On an AMD Ryzen 7 8845HS running headless Chromium with SwiftShader enabled, the built app on loopback transferred 3,616,584 bytes for Rogue including headers. The 1280 × 800 recording had first contentful paint at 120 ms and the actor settled by 1.75 s. The 360 × 740 touch emulation had first contentful paint at 44 ms and the actor settled by 1.57 s. Over 70 animation-frame intervals during camera use the median was 16.7 ms and p95 was 17.0 ms in both recordings. These are browser frame intervals on one laptop. Physical phone, GPU timing and real network performance remain unmeasured.
- A fresh copy passed npm ci, both Svelte checks, 63 unit tests, build:app and 16 Chromium tests. The protected Firebase editor CRUD test skipped without E2E_ADMIN_EMAIL and E2E_ADMIN_PASSWORD. The separate authorization suite covered private media and Budget. The Node smoke test returned 200 for Budget and 404 for both retired paths with member locals. Login with a live Firebase identity was not exercised.
- The packed example installed with one Three.js instance in an unrelated temporary app and passed SSR, hydration and Wave. Browser checks included all three widths, back and forward, delayed About loading, interruptions, reduced motion, preference persistence, orientation, gallery focus, disabled WebGL, missing model and failed texture. Separate smoke runs confirmed empty Photos and Log, About without links, JavaScript disabled and PUBLIC_COMPANION=off. Use the standard Playwright port 5173 for the existing Firebase assertions.
