# Westin Perry · Interactive 3D companion

**Implementation brief for a coding agent**  
[westinperry.com](https://westinperry.com) · [Source repository](https://github.com/westinperry/live-personal-site) · [Reviewed revision 4789dd9](https://github.com/westinperry/live-personal-site/tree/4789dd9fde0b5a120c528f89e31e4fa6b236502e)

## Assignment

Implement a reusable Three.js and Threlte companion for Svelte 5 and integrate it into Westin's existing SvelteKit personal archive. Preserve the site’s photography, generous spacing, warm paper texture, serif type and quiet country feel. Remove Football while keeping Budget, authentication, the archive and the existing editor working. Work in the existing repository and deliver the changes for review. Leave deployment and npm publication to the owner.

The experience should make sense without reading instructions. A small cartoon Westin waits by a fence. Scroll to Recent Photos and he walks over to a camera. Choose **Take a picture** and he raises it. Farther down, he finds his laptop. On About, his Samoyed greets him. The reader always controls scrolling and can ignore or hide the character.

**Start with [Rogue.glb](https://raw.githubusercontent.com/KayKit-Game-Assets/KayKit-Character-Pack-Adventures-1.0/aff755064be46dc287967fc5aff7fad64c898e62/addons/kaykit_character_pack_adventures/Characters/gltf/Rogue.glb) and test swapping to [RobotExpressive.glb](https://raw.githubusercontent.com/mrdoob/three.js/b924f0cad4058dc4dde71445c796980c3cd5b5ed/examples/models/gltf/RobotExpressive/RobotExpressive.glb).** Section 4 includes download commands, local paths, clip names and hand attachment points. The final artwork can come later.

### Decisions already made

- Use Three.js with Threlte. Keep the existing SvelteKit, TypeScript, npm, Node adapter, MySQL, Firebase and Hostinger Business deployment.
- Build a general-purpose, open-source-ready package. Supply the personal content and assets from the site. Other developers must be able to use their own characters and locations without editing the package.
- Use scripted choices and short speech bubbles. A nod or small arm gesture is enough for talking. Omit chat services, free-text input, microphones, voice, facial animation and lip sync.
- Use the existing [Image to Rigged 3D Model Space](https://huggingface.co/spaces/Deus358/image-to-rigged-3d). Building a custom Space is future work. The website must run independently of Hugging Face.
- Keep the Samoyed exclusively in the About Me section. Keep the rest of the site dog-free, including previews, idle actions and the footer.

The scene choices, timing, package name and budgets below are implementation defaults. Tune them in the browser without changing the decisions above.

## 1 · What visitors see

Use small, grounded scenes with a fixed three-quarter view, warm diffuse light, a soft contact shadow and matte surfaces. Give Westin a slightly larger head, friendly proportions, simple readable facial features and enough painted detail to distinguish denim, flannel and boots. Keep limbs long enough to reach props. Avoid shiny materials, exaggerated baby proportions and dense photorealistic detail. Draw colors from the site's paper, brown, olive and ink variables.

| Route and stop | Staging | Visitor choices and visible result |
| --- | --- | --- |
| Home opening | A low split-rail fence in the open area below or beside the hero image. Preserve the configured landscape. | **Say hi** triggers a wave and a brief introduction. **Juggle** picks up three muted-color balls, completes a short cascade and puts them away. |
| Home Recent Photos and Photos gallery | A camera on a wooden crate beside the heading. Reuse the same definition in the Photos intro and at the gallery edge. | **Take a picture** raises the camera, gives a subtle shutter movement and lowers it. **About these photos** shows an approved line. No device camera access. |
| Home Log and Log page | An open laptop on a high, narrow wooden workbench. | **Use the laptop** walks to the keyboard and types. **Latest update** shows the latest visible public entry’s date and title, or a friendly empty state. |
| About Me | A fluffy white Samoyed with a curled tail sits near Westin, clear of the portrait and introduction. | **Meet my Samoyed** opens a short first-person note. **Pet the dog** makes Westin crouch and reach as the dog looks up and wags. |
| Between stops or at the end | Keep the character in a clear margin or let him settle at the last visible stop. | No new navigation or extra page is required. When the About introduction leaves view, the dog and dog actions leave with it. |

Write short, editable lines in the site's voice. The first About line can be “This is my Samoyed.” Keep a clearly identified place for Westin's own story in the site copy. Never invent a name, age, anecdote or photo backstory. Keep a readable About paragraph available independently of the animation. The current About editor can hold the longer story.

### Interaction rules

- One small button near the character opens the current choices. A visitor can also activate a prop directly. Give both paths the same underlying command. Show a clear way to close the bubble and a persistent **Hide companion** / **Show companion** control.
- The first arrival may include a single wave. Long actions and dialogue require a visitor choice. Avoid repeated prompts, automatic audio and constant motion.
- Use actual HTML buttons and text. Provide keyboard activation, visible focus, Escape to dismiss, focus return and a polite live region for requested dialogue. Avoid stealing focus on scroll. Keep the canvas decorative for assistive technology.
- On small screens reserve an inline landing area near a section heading or use a compact edge control when space is tight. Open choices above the safe area. Never cover a caption, photo, navigation, input, scroll cue or link. Let swipes and wheel events reach the page.
- Honor reduced motion with a still pose at each stop, no travel or looping motion and equivalent text choices. If graphics fail, show an accessible still illustration and the same text. Keep the archive useful with JavaScript disabled.

## 2 · Package boundary

Use an npm workspace at `packages/companion` with the provisional name `@westinperry/companion`. Keep the website at the repository root and retain one lockfile. Document the package as usable from a bare Svelte project. A second repository, a separate server and public npm credentials are unnecessary for development.

| Owner | Responsibilities |
| --- | --- |
| Package core | Plain TypeScript controller, stop selection, action cancellation, script sequencing and character capability checks. Test without a DOM or GPU. |
| Package Svelte adapter | Persistent companion host, registration of DOM anchors, accessible controls, preference handling and a lazily loaded Threlte scene. |
| Package renderer | Single transparent canvas, camera projection, GLB loader, clip blending, prop sockets, resource ownership and disposal. |
| Site adapter in `src/lib/companion` | Route allowlist, placements, dialogue, public content mapping, Samoyed scene, gallery suspension and theme. |
| Site assets in `static/companion` | Optimized models, site-specific clips, textures and fallback art. Keep private source photographs and large authoring files out of the public repository. |

Export a typed component, a registration action or attachment, configuration types and a small action API. Keep SvelteKit imports, URLs, Firebase, personal copy and database models outside the package. Declare compatible peer dependency ranges for shared runtimes and verify a single Three.js instance. Keep heavy imports behind the browser boundary.

### Example consumer contract

The following is a proposed interface for one reusable object. Keep the behavior stable even if implementation names change.

```ts
const camera = {
  id: 'camera',
  model: '/companion/props/camera.glb',
  approach: { x: -0.35, z: 0, face: 'prop' },
  actions: [
    {
      id: 'take-picture',
      label: 'Take a picture',
      steps: [
        { kind: 'approach' },
        { kind: 'play', clip: 'cameraPickup', until: 'grip' },
        { kind: 'attach', socket: 'rightHand' },
        { kind: 'play', clip: 'cameraShoot' },
        { kind: 'play', clip: 'cameraReturn', until: 'release' },
        { kind: 'restoreProp' },
        { kind: 'idle' }
      ]
    }
  ]
}

const stops = [
  { id: 'recent', anchor: 'home-photos', objects: [camera] },
  { id: 'photos', anchor: 'photos-intro', objects: [camera] },
  { id: 'gallery', anchor: 'photo-gallery', objects: [camera] }
]
```

During an action the actor and the active prop must share one 3D coordinate system. Use separate runtime instances for repeated objects. Define approach offsets in scene units relative to the prop. Map named markers such as `grip` and `release` to times in the character manifest. Continue clips across markers, including the follow-through. Resolve scripts from typed, local data. Allow a consumer to register a custom routine with a cancellation signal and cleanup callback for coordinated actions such as juggling or petting. Avoid special cases for individual routes or breeds in the package.

### Open-source readiness

Ship a README, typed public exports, documented peer versions, a minimal neutral example with original or redistributable assets, and instructions for authoring a new stop and replacing an actor. Build a distributable package with declarations and verify it via `npm pack` in a temporary unrelated Svelte app. Test the installed tarball, including server rendering and client hydration. Keep the example independent of Westin's assets. Inventory third-party licenses and flag the code license for owner selection before public release. Keep unlicensed models and motion files out of the distribution.

## 3 · Movement, animation and lifecycle

1. **Mount once.** Add a light site wrapper in `src/routes/+layout.svelte` outside the scrolling content. Enable it only on successful public pages at `/`, `/photos`, `/log` and `/about`. Preserve the same actor across those client-side navigations. Exclude individual photo views, login, admin, tools and error pages. Avoid loading graphics on excluded direct visits.
2. **Register landing spots.** Add explicit markers in the four corresponding `+page.svelte` files. Preserve `.opening-screen`, `#home-content`, `#photo-gallery`, `#log-content` and conditional `#about-content`. Use the About introduction itself for the Samoyed so the scene works with no Elsewhere links. Use a stable unique registration token and unregister on teardown.
3. **Pick the active destination.** Observe section visibility with IntersectionObserver. Prefer the section crossing a reading line near 55% of viewport height. At boundaries use a short settling period, initially 120 ms, to prevent oscillation. Handle short sections at the document bottom. Recalculate after navigation, scroll restoration, resizing, font changes and image loads. Use ResizeObserver and batch position reads in an animation frame.
4. **Make walking look grounded.** Use a fixed transparent orthographic scene aligned to CSS pixels. Convert landing rectangles to scene coordinates and place the feet on the same ground line as the prop. While scrolling, keep the actor in a safe visible lane. When the page settles, turn and walk the last stretch toward the object. Match travel speed to the walk cycle. For large jumps, use a quick exit and re-entry in clear space. Avoid sliding vertically across text, queuing every skipped stop or overriding native scroll.
5. **Run one activity at a time.** Use states for arriving, idle, walking, acting, talking and suspended. On a new destination, abort the previous routine, discard stale asynchronous loads, clear labels and timers, restore props and crossfade from the current pose. A second click must never start a duplicate sequence. When the page becomes hidden, pause playback. When leaving the set of eligible routes, release the renderer and its owned resources.
6. **Protect photo viewing.** In `src/routes/photos/+page.svelte`, use the existing `selected` state to suspend the companion and its shortcuts during inline viewing. Resume after closing and remeasure after scroll restoration. Preserve album rotation, arrow keys, focus and Escape behavior. Suppress choices while the mobile menu is open.
7. **Keep input simple.** Use pointer-transparent rendering with small, positioned HTML hit targets for the actor and props. Avoid a full-screen input layer. Remember the hide preference locally, tolerate unavailable storage and provide a site-level switch that prevents 3D imports altogether.

### Choreography

Use Three.js animation blending and named clips. Use time-based playback so a slow frame does not skip a release marker. Align the camera with a hand socket and store the resting transform before pickup. For juggling, author a short repeating hand cycle and synchronize the three ball arcs with throw and catch markers. Drive each arc from its endpoints and elapsed time. Reset all balls on interrupt. A physics engine adds little here.

For the laptop, choose table height from the actor's hand position in the typing pose. For petting, stage the dog at a measured contact point relative to the crouching actor. Coordinate the head lift and tail wag to the same clock as the hand. Unload the dog on exit and guard against a late model download recreating it elsewhere.

## 4 · Character and asset handoff

### Model downloads and file locations

Use **KayKit Rogue** for the first working scene and **RobotExpressive** for the model swap test. Both downloads below point to the exact GitHub revisions inspected for this brief. The paths are relative to the website repository root. Fetch each GLB once during development and serve the local copy. Load only the selected character in the browser.

| Character and source | Save in the repository | URL passed to the loader |
| --- | --- | --- |
| [Rogue.glb](https://raw.githubusercontent.com/KayKit-Game-Assets/KayKit-Character-Pack-Adventures-1.0/aff755064be46dc287967fc5aff7fad64c898e62/addons/kaykit_character_pack_adventures/Characters/gltf/Rogue.glb) · 3,616,284 bytes | `static/companion/models/Rogue.glb` | `/companion/models/Rogue.glb` |
| [RobotExpressive.glb](https://raw.githubusercontent.com/mrdoob/three.js/b924f0cad4058dc4dde71445c796980c3cd5b5ed/examples/models/gltf/RobotExpressive/RobotExpressive.glb) · 463,988 bytes | `static/companion/models/RobotExpressive.glb` | `/companion/models/RobotExpressive.glb` |
| Westin · [create in the selected Space](https://huggingface.co/spaces/Deus358/image-to-rigged-3d) | `static/companion/models/westin-v1.glb` | `/companion/models/westin-v1.glb` |
| Samoyed · original or licensed model, still needed | `static/companion/models/samoyed-v1.glb` | `/companion/models/samoyed-v1.glb` |

Only the first two files are available for download. Keep Westin and the Samoyed out of the loader until their files exist. For the About demo, create a friendly white dog from simple shapes if needed. The dog is a separate actor with its own controls.

From the repository root, run this Bash snippet once in a clean checkout. It checks the Git blob IDs before installing either model and leaves existing files alone.

```bash
set -eu
dest=static/companion/models
mkdir -p "$dest"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
curl -fLsS 'https://raw.githubusercontent.com/KayKit-Game-Assets/KayKit-Character-Pack-Adventures-1.0/aff755064be46dc287967fc5aff7fad64c898e62/addons/kaykit_character_pack_adventures/Characters/gltf/Rogue.glb' -o "$tmp/Rogue.glb"
curl -fLsS 'https://raw.githubusercontent.com/mrdoob/three.js/b924f0cad4058dc4dde71445c796980c3cd5b5ed/examples/models/gltf/RobotExpressive/RobotExpressive.glb' -o "$tmp/RobotExpressive.glb"
test "$(git hash-object --no-filters "$tmp/Rogue.glb")" = 'c8827661105eef7b2bfbef3bc676d41a47625733'
test "$(git hash-object --no-filters "$tmp/RobotExpressive.glb")" = '6fec9cfb4b41cb319c70d38cf86965aba5630964'
for model in Rogue.glb RobotExpressive.glb; do
  if test -e "$dest/$model"; then
    cmp "$tmp/$model" "$dest/$model"
  else
    cp "$tmp/$model" "$dest/$model"
  fi
done
```

Keep these models separate from the npm package code. Record the sources and CC0 notices in `static/companion/models/CREDITS.md` using the [KayKit pack README](https://github.com/KayKit-Game-Assets/KayKit-Character-Pack-Adventures-1.0#license) and the [Three.js model README](https://github.com/mrdoob/three.js/blob/dev/examples/models/gltf/RobotExpressive/README.md). Credit Kay Lousberg for Rogue and Tomás Laulhé with modifications by Don McCurdy for RobotExpressive.

### Animation and hand mappings

Create `src/lib/companion/characters/rogue.ts` and `src/lib/companion/characters/robot.ts`. Add `westin.ts` after validating the custom export. Each manifest maps the shared actions below to its own real clips, bones and offsets. Select the active manifest in the site adapter. Keep the robot selectable in the development preview.

| Shared action | Rogue · 76 clips | RobotExpressive · 14 clips |
| --- | --- | --- |
| Idle / walk / run | `Idle` / `Walking_A` / `Running_A` | `Idle` / `Walking` / `Running` |
| Greet | `Cheer` as a placeholder for waving | `Wave` |
| Sit | `Sit_Chair_Down` → `Sit_Chair_Idle` → `Sit_Chair_StandUp` | `Sitting`, then blend to `Idle` |
| Pick up / interact | `PickUp`, `Interact`, `Use_Item` | No matching clips. Use a gesture or text fallback. |
| Left / right prop attachment | `handslot.l` / `handslot.r` | Create calibrated sockets under `Palm2.L` / `Palm2.R` as a starting point. |

Use original GLB node names for the lookup. Three.js may sanitize punctuation in runtime names. Resolve the source node using the loader's node associations or a tested alias and verify that the attachment follows the intended bone. The robot's `Hand.L` and `Hand.R` are skinned meshes. Test the palm joint transforms before choosing final grip offsets.

**Clear Rogue's hands.** Hide the built-in equipment meshes `Knife_Offhand`, `Knife`, `1H_Crossbow`, `2H_Crossbow` and `Throwable` on the loaded instance. Preserve both hand slots and the armature. Attach the camera to the right slot at a visually measured grip time. Check pickup, release and interruption in the preview.

The camera sequence in section 2 uses logical clip names. Inspect `PickUp` and `Use_Item` for a starting pose, then tune the hold, shutter and return movement. Neither file supplies complete camera, typing, juggling or dog-petting routines. Author those for the primary demo and keep the robot test focused on portability and graceful fallback.

### Owner workflow

1. Prepare a full-body cartoon reference with a neutral A-pose, separated arms and legs, visible hands and boots, a plain background and no handheld objects. Keep the style in the reference image. The generator's settings control geometry and rigging.
2. Open [Image to Rigged 3D Model](https://huggingface.co/spaces/Deus358/image-to-rigged-3d). Start with 1024 resolution, a 1024 texture and the lowest practical face target. Generate the model, inspect all sides, run auto-rig and download the rigged GLB. Use a stylized reference you are comfortable sharing with the third-party Space.
3. Inspect in Blender. Check shoulders, elbows, wrists, knees, hips and boots under deformation. Clean up fused geometry, reduce mesh density, verify textures, normalize the scale and facing direction, and put the origin at ground level. Save the editable master separately.
4. Map the skeleton to the package's named joints. Retarget compatible motion or author the required clips and export a web GLB. Automatic rigging supplies a skeleton and weights. It does not guarantee suitable hand positions, a standard bone hierarchy or any of the required actions.
5. Use the documented site asset location and manifest to swap the model. Verify it in the preview scene before enabling it for visitors. Include a **How I made this character** link to the selected Space in the About companion menu. Only Westin prepares the website character.

### Required deliverable from the agent

Provide a preview outside production routes and a validation command for the model manifest. List missing clips, sockets, scale errors, unsupported references and file sizes. Set a consistent model orientation and record it. Include a mapping for hips, feet, hands and head, clip identifiers, marker times, prop offsets, floor height and fallback art. Support model-specific offsets so a new rig can use the same actions.

The baseline is idle and walk. Include wave, camera pickup/shoot/return, typing, juggling, crouch/pet and corresponding dog actions for the demo. Optional gestures can use an existing nod or idle pose. If a capability is missing, offer a graceful text alternative and identify the missing animation in the preview. Keep the last working model available.

Use a versioned file such as `static/companion/models/westin-v1.glb` and a site-owned manifest for the first release. Document how to replace both through the repository. The current editor's media endpoint only accepts JPEG, PNG and WebP. Preserve those restrictions. If the owner later wants browser uploads, add a dedicated admin workflow with GLB validation, preview and rollback.

## 5 · Football removal and hosting

Keep this a separate, reviewable change so it can be reverted independently of the companion.

- Audit Football references across the repository. Remove the Tools entry in `src/lib/components/Header.svelte`, the `src/routes/tools/football` tree including the catch-all API, `src/lib/football`, `src/lib/server/football` and the legacy `services/football` code. Remove dedicated scripts, tests, configuration examples, dependencies and documentation after confirming they have no other consumers. Update the lockfile.
- Keep Budget in Tools, shared authorization, Firebase login and callbacks, admin functions, uploads and the public/private content boundary. Replace the Football login-return case in `tests/login.test.ts` with a Budget destination and query string. Update shared browser checks without dropping their access-control assertions.
- Keep historical migrations `006_football.sql` and `007_football_node.sql` intact. Leave existing data alone and record that those tables remain, including on a fresh migration run. No table drops, production migrations or secret changes. Verify a signed-in request can no longer reach Football routes or APIs. Anonymous Tools redirects may still occur through the shared hook.
- Retain the root npm installation, Node 24.10 or newer on the supported 24.x line, SvelteKit Node adapter and Hostinger application root. If the package needs a build step, include it in the existing app build and clean development flow. Test from a fresh checkout. The normal root `npm run build` runs migrations. Use `npm run build:app` for verification. Use only an isolated local database for seeded browser testing.

## 6 · Order of work and review gates

| Step | Deliverable | Evidence to collect before continuing |
| --- | --- | --- |
| 1. Baseline | Inspect current branch, instructions, tests and workspace. Isolate Football removal. | Record baseline failures separately. Demonstrate Budget login and public routes still work. |
| 2. First playable example | Package shell, KayKit Rogue, two Home anchors, fence, camera and one working action. | Record a desktop and mobile scroll from the fence to the camera. Show a pickup and interruption without a leaked prop or duplicate actor. |
| 3. Complete the scenes | Scripted choices, juggling, laptop, Photos integration and About-only Samoyed. | Exercise every choice and direct route. Show the dog appearing, being petted and disappearing on exit. |
| 4. Model swap and packaging | Character manifest, preview, validator, neutral example, README and packed package. | Switch from Rogue to RobotExpressive through configuration alone. Demonstrate an unrelated Svelte consumer using the tarball. |
| 5. Release review | Accessibility, performance, errors, regression testing and rollback instructions. | Supply test results, asset inventory, remaining artwork and review captures. Keep deployment separate. |

Continue with stand-ins when final art is unavailable. Report a demo as a demo. Mark the final likeness as verified only after Westin's actual file passes the same checks.

### Acceptance checklist

- [ ] Verify both local GLBs against the pinned files in section 4. Record Rogue walking and picking up the camera with no original equipment visible. Switch to the robot, show idle, walk and wave, then check the missing pickup fallback. Confirm no duplicate actors, stale props or runtime requests to GitHub.
- [ ] Run `npm ci`, `npm run check`, `npm test`, `npm run build:app` and `npm run test:e2e` with the documented local prerequisites. Include package tests in the root workflow. Identify credential-dependent tests that were skipped. Smoke-test the built Node app.
- [ ] Unit-test destination tie-breaking, stale loads, route teardown, repeated clicks, interruption at grip and release, missing clips, reduced motion and two instances of the same prop.
- [ ] Keep the existing `tests/e2e/public.spec.ts` viewport-height and gallery assertions. Exercise 1280×800, 500×800 and a narrow 360×740 viewport. Check back/forward, direct entry, orientation changes, rapid scrolling, empty Photos and Log, and About with no external links.
- [ ] Demonstrate one canvas across public navigation. Verify no graphics requests on direct private visits and no dog requests before entering About Me. Leave About while the dog loads and while petting. Verify no leftover mesh, menu option, dialogue or event handler.
- [ ] Verify tab order, Escape, reduced motion, hide/show persistence, touch scrolling, blocked WebGL, a missing model and a broken texture. Test both an actual rendered scene and the fallback. Record visual checks of hand contact, foot sliding and text overlap.
- [ ] Measure model transfer, time to usable content and active frame times on named hardware. Aim for a 2–5 MB initial character or smaller, 15–40k triangles, approximately 60 fps desktop and 30 fps mobile while active. Defer props, cap device pixel ratio, stop unnecessary render tasks at rest and pause in background tabs. Document any missed targets.
- [ ] Verify existing photo privacy and Budget authorization tests. Confirm no active Football entry point or runtime dependency remains. Document any retained historical references.
- [ ] Deliver the code diff, run commands, example configuration, model replacement guide, asset credits, visual evidence and outstanding limitations. Verify that disabling the companion restores the regular archive without removing content or changing the database.

## Implementation references

- [SvelteKit layout reuse](https://svelte.dev/docs/kit/state-management) · [npm workspaces](https://docs.npmjs.com/cli/v11/using-npm/workspaces/) · [Hostinger monorepo setup](https://www.hostinger.com/support/how-to-deploy-monorepos-with-npm-yarn-or-pnpm-on-hostinger/)
- [Threlte](https://threlte.xyz/) · [Three.js animation system](https://threejs.org/manual/pages/animation-system.html) · [Blender glTF export](https://docs.blender.org/manual/en/5.1/addons/import_export/scene_gltf2.html)
- [Generator workflow](https://huggingface.co/spaces/Deus358/image-to-rigged-3d/blob/main/README.md) · [Generator settings in the reviewed source](https://huggingface.co/spaces/Deus358/image-to-rigged-3d/blob/dab6e9992ec5e44422ba958aa780c851b0ef8b00/app.py)
- [Intersection Observer](https://developer.mozilla.org/en-US/docs/Web/API/Intersection_Observer_API) · [W3C reduced-motion guidance](https://www.w3.org/WAI/WCAG22/Techniques/css/C39.html)
