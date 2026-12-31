# Photo booth

A guest taps the iPad, picks a layout, takes a pose idea per photo if
they want one, tries on props (a crown, heart glasses) live, poses
through a countdown with one shot per photo slot, picks a filter, and
gets a QR code to their photos. One postcard print comes out for the guestbook. The booth has
internet at the venue: the event's own site, where guests upload their
phone photos too, fills with the booth's photos as sessions finish.

Built for a wedding, named without it on purpose: the booth will be
lent to friends' parties, and nothing in the code is specific to one
event beyond the templates and the event name on the admin page.

## The shape of it

One pnpm workspace, no Turborepo. Node 24, TypeScript, Next.js 16 (App
Router, Turbopack), Drizzle with SQL migrations checked in, Tailwind v4,
Vitest for pure modules, Playwright for the API the iPad app uses, admin
and the TV.

| Path | What it is | Runs on |
| --- | --- | --- |
| `apps/booth` | Next.js: admin (`/admin`, `/admin/sessions`, `/admin/setup`; `/` goes there), slideshow (`/slideshow`), the session API, the SSE stream, `/media`. No guest-facing kiosk: that is the iPad app | The controller, or Coolify |
| `apps/ipad` | The kiosk: SwiftUI, a client of the booth app's API; `BoothKit` in it is the pure logic (see **The iPad app**) | The iPad |
| `packages/worker` | Node process: camera, compositor, the CUPS printer, the gallery sync, the jobs lanes | The controller, or Coolify |
| `packages/core` | Pure, tested: session state machine, short IDs, slot detection, print constants and the paper and ink counts, the IPP codec and what the printer's states mean, the filter catalogue, its pixel arithmetic and its finishes' pictures, the guest codes and names, the faces a photo holds and the face props' catalogue, artwork and placement, the pose ideas and their planner, the compositor's geometry, the `Camera` interface, the viewfinder crop, the gallery setting and sync plan | The app and the worker |
| `packages/db` | Drizzle schema + migrations, the repositories, the data directory, the snapshot | The app and the worker |
| `templates/` | Layout PNGs and optional JSON sidecars; the seed loads them | Uploaded through admin on the night |
| `ops/` | `tailscale.sh` (the booth's HTTPS address on the tailnet), `printer.sh` (the SELPHY's CUPS queue: USB on Linux, AirPrint on a Mac), `ca.sh` (the private certificate authority for `pnpm dev`); systemd units and the soak test arrive in phase 6 | The controller |
| `e2e/` | Playwright, against the real app, worker and Postgres; `Kiosk` in `helpers.ts` makes the iPad app's requests | |

Workspace packages are consumed as TypeScript source (`exports` point at
`src/index.ts`, Next has `transpilePackages`), so there is no build step
between a change in `core` and the app seeing it.

**There is no gallery app in this repo.** The gallery is the event's own
site: for the wedding, the wedding-planner app (`~/Projects/wedding-planner`),
whose album already takes guests' phone uploads. The booth pushes each
finished session there and the QR links there; see **The gallery**.

## Commands

- `docker compose up -d` - local Postgres on **5436**
- `cp .env.example .env` then set `ADMIN_PASSWORD`
- `pnpm db:migrate`, `pnpm db:seed` - the seed is idempotent and the worker runs it on start
- `pnpm assets` - regenerates the placeholder templates and the sample photos (sharp); `tsx scripts/sample-photos.ts` redraws the photos alone, a party's lights out of focus, which the picker and admin previews put in the slots
- `pnpm templates:wedding` - redraws the wedding's four layouts (needs the wedding planner's checkout for the roses)
- `pnpm icons` - rasterises `apps/booth/src/app/icon.svg` into the Apple touch icon, for an attendant with `/admin` on their home screen; commit it
- `pnpm ipad` - writes `apps/ipad/Booth.xcodeproj` from `project.yml` (XcodeGen; `--open` opens it); the project is never committed or edited by hand
- `pnpm props` - writes the props drawn as SVG files (`packages/core/art`) into core; commit both, then run `pnpm ipad:assets`. `pnpm test` fails while they are stale
- `pnpm props:3d` - photographs the 3D props (`scripts/prop-models/models.ts`) from every turn of a head into `packages/core/props`, 11 MB of WebP (`pnpm props:3d crown` for one; about 15 s on a Mac's GPU, in Playwright's Chromium); run it after changing a model or its `model` fit, then `pnpm ipad:assets`, and commit both
- `pnpm looks` - writes the pictures the filters are finished with (the light leak, the vignette, the grain) into `packages/core/looks`; commit them. `pnpm test` fails while they are stale
- `pnpm ipad:assets` - regenerates the iPad app's catalogue, artwork and parity fixture from `packages/core`; commit them. `pnpm test` fails while they are stale
- `pnpm ipad:testflight` - archives the iPad app and uploads it to TestFlight (`--no-upload` only exports it); the team and bundle ID are in the git-ignored `Config/Signing.local.xcconfig`
- `pnpm ipad:test` - BoothKit's tests, on the Mac
- `pnpm build`, then `pnpm start` - the booth for real: the built app and the worker on 127.0.0.1, which `tailscale serve` puts on the tailnet over HTTPS (`ops/tailscale.sh`, once per controller)
- `pnpm dev` - booth app over **HTTPS on 3100** plus the worker; `pnpm --filter @booth/booth dev:http` for a browser that will not trust the private CA
- `pnpm test` - Vitest, every pure module
- `pnpm typecheck`, `pnpm lint` - every package
- `pnpm e2e` - Playwright; starts the app and worker if they are not running
- `pnpm db:generate` - a migration from a schema change (never push/sync)
- `sudo ops/printer.sh` - the SELPHY's CUPS queue, once per controller; `pnpm print:test` prints the calibration card

## Hard rules

- **Every schema change is a migration file**, committed, under `packages/db/drizzle/`.
- **Pure modules get unit tests, UI does not.** `packages/core` is pure: no database, no clock, no filesystem. Anything that decides what happens next belongs there.
- **The state machine is the only way a session changes.** `applySessionEvent` in `packages/db/src/sessions.ts` loads the row under a lock, runs `transition`, persists, enqueues effects and NOTIFYs, in one transaction. Route handlers and worker handlers call it; nobody writes `sessions.phase` by hand.
- **Every state change ends with NOTIFY inside the transaction**, so the worker and the SSE stream learn about it on commit and never see a half-written row.
- **The booth has internet, but a session never waits on it.** The gallery sync is a job with an hour of retries; the QR is made on the controller and its link is known before anything is uploaded; fonts are files in the repo. A slow or dropped connection delays the gallery, never the countdown, the review or the print.
- **`/admin` and `/api/admin` stay behind the password.** Anybody on the booth Wi-Fi can reach the controller, and admin can delete sessions and see every photo. `src/proxy.ts` is the gate; `ADMIN_PASSWORD` unset means nobody signs in.
- **Stored paths are relative to the data directory** (`BOOTH_DATA_DIR`), so the directory can move or be restored without touching a row. `resolveData` refuses anything that escapes it.
- **A stored file is never overwritten.** `/media` serves everything as immutable, so `sessionPaths` names a new file on every call (a retake, a recompose) and the row is how it is found again. Reusing a name shows the guest the old photo from a cache.

## The session state machine (`packages/core/src/session.ts`)

```
countdown ─(countdown_elapsed)─▶ capturing ─(shot_taken)─▶ countdown (next shot)
                                     │                 └─▶ review (last shot, or the one redone)
                                     └─(shot_failed)─▶ countdown (retry, 3 attempts) | failed
review ─(filter_chosen | prop_chosen | mirror_chosen | still_here)─▶ review
       ├─(retake)─▶ countdown (shot 1)
       ├─(retake shot n)─▶ countdown (shot n, redo)
       └─(accepted | timed_out)─▶ composing ─(composed)─▶ delivering ─(finished | timed_out)─▶ done
                                            └─(compose_failed | timed_out)─▶ failed
delivering ─(still_here)─▶ delivering
any active phase ─(cancelled)─▶ abandoned
```

`print` runs alongside from `composed`: `print_started`, then `printed`,
`print_failed` or `print_skipped`. Those are accepted in any phase while
the print is pending, because a card takes most of a minute and the
guest may have tapped Done long before it is out.

The review comes before the compositor because the review is where the
guest settles the look, the props and the mirror (the props are first
picked before posing: `startSession` takes them, so the session begins
wearing them); the JPEGs are made once, from what
was accepted, and the print and the sync follow from `composed`.

A retake with a shot (`POST /api/sessions/{id}/retake` with `{"shot": n}`,
a blink in photo 2) redoes that photo alone: `redo` is set, the countdown
is to shot n, the new frame replaces the old one in its row (a new file,
as always), and the session goes back to the review. The other photos are
never touched, so a redo the camera cannot take after its three attempts
returns to the review with the photos as they were, not to `failed`.

`transition(state, event, now)` returns the next state plus **effects**,
which become rows in the `jobs` table: `countdown` (due at the deadline),
`capture`, `compose`, `print`, `sync`, and `timeout` (due later, carrying
the phase and shot it guards). Timing events that arrive late are ignored
as stale; commands in the wrong phase are refused. A guest who walks away
from the review still gets a print and a QR after 60 s; a QR screen
nobody dismissed returns to the attract loop after 90 s. The constants are
`TIMEOUTS_MS`. Neither is a surprise: for the last `TIMEOUT_WARNING_MS`
(15 s) the kiosk says what is about to happen (`timeoutWarning`), and a
tap then is `still_here`, which gives the phase its full time again. The
deadline is on the session (`timeoutAt`), and the timeout job carries the
one it was armed for, so a job for a deadline that was pushed back is
stale.

There is no "idle" or "pick layout" state in the database: with no active
session the kiosk shows the attract loop and the picker locally, and
`startSession` creates the row already counting down. At most one session
is active; starts are serialised with an advisory lock.

## The `Camera` interface (`packages/core/src/camera.ts`)

```ts
interface Camera {
  readonly kind: "fake" | "gphoto2";
  start(): Promise<void>;          // begin liveview, idempotent
  stop(): Promise<void>;           // release the device
  shoot(destPath: string): Promise<void>;  // stop preview, fire, download, restart preview
  status(): { ok: boolean; detail: string };
}
```

gphoto2 cannot stream liveview and capture a still from two processes,
so `shoot` owns the whole stop-fire-restart cycle and the kiosk shows
"Hold still" from the moment the digits reach zero. `FakeCamera`
returns the sample photos.

## The iPad camera

The **iPad camera is not a `Camera`**: in `ipad` mode the app is the
camera and the worker's capture job only logs that it is waiting.

- The app holds the front camera open for as long as it runs, so exposure
  and focus have settled before a guest taps, and reports its health to
  `PUT /api/kiosk/camera` every few seconds. In iPad mode the worker
  leaves the `camera` component alone.
- `CapturePlanner` in BoothKit decides when: the frame is taken at the
  app's own zero, under the flash, and held until the snapshot says
  `capturing`, then PUT to `/api/sessions/{id}/shots/{n}` (refused before
  then). A frame that cannot be read is POSTed to `.../shots/{n}/failed`
  at once, so the state machine retries without waiting out the
  capturing timeout.
- The photo is the camera's full, unmirrored frame. The preview is
  mirrored on the screen only, so the photo reads the other way round
  from what the guest posed in; a guest who wants it the way the mirror
  showed it flips it on the review screen (see **Filters**).
- The faces found in the frame that was taken go with the photo in the
  `x-booth-faces` header; the route stores them on the shot with the
  frame's size (see **Props**). Faces that do not parse are dropped,
  never the photo.

**What guests see is what the layout keeps.** `viewfinderCrop`
(`packages/core/src/viewfinder.ts`, and BoothKit's) crops the live
preview to the centred cover crop of the slot(s) the shot fills, which is
how `Composite` and the compositor (`placePhotos`) crop the photo.

## The iPad app (`apps/ipad`)

The booth's only kiosk: it follows `/api/events` and posts commands. There
was a web kiosk at `/` before it, for Safari; it was removed because the
booth is only ever used with the app. Every open app takes the photos: **one kiosk at a time**.

- **`BoothKit` is `packages/core` for the iPad**: the snapshot's types,
  which screen shows, the capture plan, the crops, the props' placement,
  the pose planner, the looks, the guest codes and the copy rule, with no
  UI, tested on the Mac. Two implementations drift, so core generates
  what they share: `catalogue.json` (the props, looks, poses and
  timings), the props' and poses' PNGs, and `parity.json`, core's own
  answers, which `ParityTests` holds BoothKit to. A new prop, look or
  pose needs `pnpm ipad:assets` and a new build of the app.
- **Faces and codes are Apple's Vision**. In the simulator
  Vision's face landmarks drift to nonsense and the newer code readers
  find nothing, so there it uses the face boxes with typical proportions,
  and the older reader. The looks are Core Image on sRGB values.
- **A shot is a burst of three** (`Burst`, 250 ms apart) under a flash that is
  the white screen at the iPad's full brightness (`ScreenLight`, put back
  after). `bestFrame` in BoothKit keeps one: the most guests with their eyes
  open, each measured against their own widest in the burst, then Vision's
  capture quality if clearly better, then the earliest. Only that frame and
  its faces are sent, so the booth sees one photo as always. Frames later
  than 1.5 s are not waited for. In the simulator the eyes are never judged.
- **Liquid Glass is for controls only** (buttons, panels, status lines),
  never glass on glass, and never on a photo or the camera. The controls are
  the system's; Marcellus is for the big words and SF for everything else.
  The room behind (`Ambience`) is a soft blur of the camera or the
  guests' photo, drawn once behind every screen. Hence iPadOS 26.
- **Things carry from screen to screen** (`Carried`): the layout tapped
  becomes the viewfinder, which fills the screen for the countdown, and
  one print goes from the review to the QR. Off with Reduce Motion.
- **A photo opens full screen** (`PhotoViewer`) from the review, the QR
  screen and a copy: pinch, double tap, swipe to the next, pull down to
  close, at the camera's full resolution. On the review, "Retake photo n"
  is in there, so picking a photo is looking at it.
- The simulator has no camera: `BOOTH_CAMERA_PHOTO` is a file to use in
  its place, and `BOOTH_URL` the booth's address (debug builds only).
- **Marcellus, not the admin page's Bodoni Moda**: Bodoni's hairlines
  vanish over a photo from a step back (a countdown "5" came apart into
  two pieces). It is also the face of the wedding's invitation, so an event
  named after a couple ("Ana & Bo", or "and") is set as their wordmark
  (`Wordmark`, `coupleNames`): engraved capitals and a gold EB Garamond
  ampersand, which is that one glyph's outline and not a second font. Any
  other event name is set as typed. The name is still only admin's.
- **Nothing a guest waits for runs on the main thread**: `LivePainter`
  draws the camera straight from its own queue, `Artwork` decodes the props
  and puts them in a look ahead of the screen that shows them, `Sounds`
  starts the audio at launch, and the countdown's ring is one Core
  Animation. Screens cross-fade; a full-screen blur over glass and a live
  camera is more than a frame's work. A snapshot that only says the booth
  is still there redraws nothing.
- **Measuring it**: in the simulator `BOOTH_FRAMES` is a file `FrameMeter`
  writes each screen's missed frames to, and `BOOTH_WALK=2` goes round the
  kiosk twice by itself in the second layout (it takes real sessions, so
  point it at a test booth). It sees the main thread, not the GPU.

## Props (`packages/core/src/faces.ts`, `props.ts`, `prop-art.ts`)

Face filters, as a photo booth's props: a crown, a tiara, a flower
crown, a veil, a halo, a top hat, a cowboy hat, a party hat, bunny ears,
cat ears, heart glasses, shades, gold specs, a masquerade mask, a
moustache, a beard, lips and a bow tie. One is worn by every face in the
photos, or a **mix** gives each guest their own. They are a choice on the
session like the look, never a change to the files:

- **Finding the faces.** The app runs Vision (`App/Camera/Finders.swift`),
  live while the props are on screen (`trackFaces` smoothing and following
  each face), and on each photo taken, whose faces are stored on the shot
  (`shots.faces`, positions as fractions of the unmirrored frame, with
  `shots.width` and `height`). A shot nobody looked at (another camera)
  has null faces and no props.
- **Drawing them.** `placeProp` pins each prop's artwork to a point of
  the face (the eyes, the nose, the mouth), offset along the face's own
  axes, sized in face widths (the box, which does not shrink as a head
  turns), turned with the eye line. The fits were tuned on the crew
  portrait (`e2e/fixtures/crew.jpg`: short hair, long hair and a bald
  head), a close-up of one face and the group tilted 15°, so a hat's
  brim sits in the hair, the halo floats clear of it and the bow tie
  lands at the collar. The app draws them itself; admin and the TV, for a
  session not composed yet, lay the whole frame out behind each slot (`FramedPhoto`: the same centred cover crop) and
  draws the SVG at those percentages (`PropLayer`); the compositor
  rasterises the same SVG with sharp at the same place on the frame
  (`packages/worker/src/props.ts`) before the frame is cut into slots,
  flopped and put through the look. So a prop is cut off at a slot's
  edge, mirrored and filtered exactly as on the screen. The artwork
  keeps to what librsvg and Safari draw alike (paths, circles, ellipses,
  gradients and `<use>`; no text, filters, masks or clip paths), nothing
  in it reads one way only, and it is drawn to read at 60 px, which is a
  face in a group print: bold silhouettes, a dark edge, no detail finer
  than 2% of the artwork. New props: art in `prop-art.ts`, or an SVG
  file in `packages/core/art` (the crown, from Quiver) that `pnpm props`
  checks, crops and writes into core; an entry in
  `PROPS` (which gives the booth row's default, so `pnpm db:generate`),
  the id in `e2e/helpers.ts`; existing booths keep their stored list and
  the attendant turns new ones on in Setup.
- **They are 3D models**: three.js code in `scripts/prop-models`,
  built round a stand-in head in face widths with the eyes at the origin.
  No 3D engine runs at the booth. `pnpm props:3d` photographs each model
  once from 65 turns of the head (`VIEWS`: every 6° of yaw to 36°, every
  10° of pitch to 20°), with what the head hides left out and the
  prop's shadow on the face left in, and everything that draws a prop
  takes the picture nearest the guest's turn: `placeProp` returns its
  name (`view`) with the place, and swings a hat's pin with the head
  (`ModelFit.depth`: how far behind the eyes it is). So the iPad, the
  browser and sharp agree by construction, as they do for a drawing, and
  twelve guests cost no more than one. The pictures live in
  `packages/core/props`: the compositor reads them there, the iPad
  project bundles that folder, and `apps/booth/scripts/props.mjs` copies
  it to `public/props` before `dev` and `build`. Each has a `chip`,
  trimmed to the prop, for tiles. `Face.turn` is Vision's yaw and pitch,
  which only its face rectangles request gives: `FaceFinder` runs that first
  and hands its faces to the landmarks request, which alone has no pitch;
  the simulator has none, and draws every prop from the front. Live it follows with 2° of
  slack (`TURN_SLACK`), so a still head's crown does not flicker between
  two pictures. The renderer refuses a model that runs off its picture. A
  prop with a `model` still has its drawing (`art`, `fit`): delete the
  `model` in `PROPS` and it is worn again.
- **Hats go by the head** (`Fit.by`: "head" for the crown to the cat ears,
  "face" for the rest). The iPad app measures each head, hair and all, from
  the guests' outline (Vision's person segmentation, `measureHead` in
  BoothKit): its width at the hairline and its top above the eyes, in face
  widths, as `Face.head`. A hat's width and height above the eyes scale by
  it against `TYPICAL_HEAD`, within `HEAD_SCALE`. Live it is measured four
  times a second and settles slowly, and the photo keeps the head its guest
  was followed with, so the hat prints the size it was posed in. No head (the
  simulator, which has no segmentation; two heads touching) is a typical one, which is the fit as written.
- **The mix** gives every guest a different prop, and another in every
  photo. `prop` is "mix" (`PropChoice`; not in the catalogue, and offered
  once two props are) and `sessions.mix` is a deal per photo,
  made by the app (`PropsWorn.dealt`) when Mix is tapped and stored whole, not
  as a seed: nobody repeats a prop until they run out, a change in Setup
  never changes a session, and what a guest sees in a photo's countdown is
  what prints. Who wears which goes by **seat** (`Face.seat`): the live
  tracker gives each new face the lowest free one, and `seatFaces` gives a
  photo's faces the seats of the guests followed into it. A guest lost for
  more than a second may come back in another seat. `wearing(props, shot)`
  is what one photo is in and `propFor` what one face wears; every renderer
  goes through them. Tapping Mix again deals again.
- **Choosing.** After the layout, the get-ready screen (`ReadyScreen`)
  shows the viewfinder with the props on live; the guests start the
  countdown in the ones they like (`POST /api/sessions` with `prop`, and `mix` for a mix),
  pose in them, and may change them on the review, where each swatch is
  the biggest face in the first photo wearing that prop (`prop_chosen`,
  review only). `booth.props` is which ones the attendant offers; none
  offered leaves the props off that screen and the review's tab.

## Pose ideas (`packages/core/src/poses.ts`)

For the guests who freeze when the countdown starts. With
`booth.poseIdeas` on (Setup; the default), the get-ready screen after
the layout has a "Pose ideas" switch, off to start with so a group that
knows what to do waits out no reading time; on, it lays one idea per
photo along the foot of the viewfinder
("Big smiles", "Back to back", "Jump!", a title of two to four words,
a line on how to do it and a picture of it), drawn by `planPoses` to
climb from a classic to a wild one (`energyLadder`), with "Other
ideas" drawing again. The pictures (`pose-art.ts`) are stick figures
built from joint angles by one small figure builder, so every idea is
one style and a new one is a line of numbers: ivory on nothing, in the
same SVG subset as the props, rasterised for the app by `pnpm ipad:assets`. On the iPad the live tracker counts the faces in the frame and
the plan is for that many (the most seen at once, so a face lost for a
moment does not reshuffle it); with another camera, no detector or
nobody in the frame yet, only what one person can do is suggested
(`poseFits`). The guests who turn them on start the countdown with
them, and `POST /api/sessions` carries the plan as
`poses`; `startSession` checks it is one known idea per shot and that
the booth offers them, and stores it on `sessions.poses`, fixed from
then on, so a reload mid-count and a retake show the same ideas. The
session's countdown is the booth's plus `POSE_READING_SECONDS`
(`countdownWith`), time to read. The countdown shows the shot's idea
across the top from the first tick until the photo is taken, and the
admin Live card names it. The guests who know what to do start without
(`poses` null) at the booth's own countdown. Nothing about an idea
reaches the files or the print; the catalogue is closed, there is no
per-idea setting.

## How a screen works

The app, admin and the TV each open `GET /api/events` (Server-Sent Events) and redraws
from each **snapshot**: booth settings, component health, templates, the
active session with its shots, the recent sessions, queue counts. One
shape for the kiosk, admin and the TV. Commands are plain POSTs. The
first message is the current state, so a screen restarted mid-session lands
where the session is.

`apps/booth/src/lib/bus.ts` holds one Postgres LISTEN per process and
fans out to every stream; notifications are coalesced for 25 ms and a
10 s timer re-reads regardless.

The worker (`packages/worker/src/main.ts`) runs lanes over the `jobs`
table: each claims the next due row of its kinds with `FOR UPDATE SKIP
LOCKED`, the handler runs, the row is marked done or re-queued with
backoff. The session's steps share one lane; `print` and `sync` have
their own, so a minute-long print or a slow upload never delays the
next guest's countdown. LISTEN wakes them all; a 250 ms poll catches
due countdowns. It reports `worker`, `camera`,
`printer` and `sync` health every 5 s into `components`, serves
`/health` on 3101, and will serve the MJPEG preview there in phase 3.

## The gallery (`packages/core/src/gallery.ts`, `packages/worker/src/gallery.ts`)

The booth is lent to other parties, so it knows nothing about any one
site: it knows how to push a session to a URL with a token, and what
link to put in the QR. Four variables, all optional:

- `GALLERY_SYNC_URL` and `GALLERY_SYNC_TOKEN` (the worker): where each
  finished session is POSTed as multipart form data: `session` (the
  short ID), `takenAt`, `width`, `height`, `photo` (the web JPEG) and
  `thumb`, with the token as a bearer. The gallery keys on `session`,
  so a retry or an admin "send again" replaces its copy. A GET with the
  same header is the reachability check the heartbeat makes once a
  minute, which is the `sync` card on admin.
- `GALLERY_SESSION_URL` (the app): the QR link, with `{id}` where the
  session ID goes (or a prefix it is appended to). `galleryLink` reads it
  into the snapshot (`qr`); unset or not an http(s) URL, the kiosk shows
  no QR at all, only the print, because a code that scans to nothing is a
  broken promise, and Setup says so. The app draws the QR itself from the
  link, so it never waits on an image.

- `GALLERY_GUEST_URL` (the app, with `GALLERY_SYNC_TOKEN`): where a
  guest's scanned code is looked up; see **Whose photos they are**.

`gallerySetting(env)` reads the sync's two and reports half a configuration
instead of guessing; `planSync` decides whether a session is uploaded,
skipped (no gallery, or deleted), composed first (all its photos but
no web JPEG: a session from before the compositor, or one it failed on)
or failed for the queue to retry (misconfigured). **The sync sends the
compositor's web JPEG and thumbnail, never the raw shots**: the look and
the mirror are baked in, and the shots are the camera's own frames.
With no gallery configured a session is simply never `synced`, and the
admin row says so.

**Whose photos they are** (`packages/core/src/guests.ts`). In iPad mode
the get-ready screen reads QR codes off the live camera, and a guest holding up the one from
their invitation has the photos filed under their name. `guestCode`
takes only links to `GALLERY_GUEST_URL`'s host, so no other code a guest
holds up is sent anywhere. The kiosk asks `POST /api/kiosk/guest`, which
asks the gallery with the token (`{"code"}` for `{"name"}`, or 404) and
gives up after 5 s; no answer is not a no, and the countdown never waits
for one. `POST /api/sessions` carries the code and name as `guest`, a
tag that does not hold up is dropped rather than refused, and the sync
sends the code as the `guest` field, which the gallery reads for itself
and answers with the name. **The code is the guest's credential on the
site**: it lives in `sessions.guestCode`, goes to the gallery and nowhere
else, never into the snapshot (`tagged` and `guestName` are) or a log,
and deleting the session clears it. The last code held up wins: one
session, one name. With codes on, the get-ready screen shows even when
there are no props or pose ideas.

The wedding-planner's end is `POST /api/booth/photos` (the token is its
`BOOTH_SYNC_TOKEN`), `POST /api/booth/guests` (a household's name for its
invitation link; the venue's dance floor code is shared, so it names
nobody), `/i/{token}/code` (that link as a QR, for a guest with only
their phone) and the page `/i/booth/{id}`, which shows the print
with a save button, says "on its way" until the sync lands, and 404s
like the rest of its public surface when the site is unpublished or the
couple hid the photo.

## Templates

A layout is a Canva PNG with every photo slot painted `#FF00FF`.
`ingestTemplate` (admin upload and seed alike) decodes it with sharp,
`detectSlots` finds the connected magenta regions (within a colour
distance of 80, so anti-aliased edges count), orders them in reading
order, and `knockOutMarkers` makes them transparent with a one-pixel
halo. Three files are written: the original, the knocked-out overlay at
print size, and the same overlay at screen size. The optional sidecar
maps slots to shots (`{"shots":[1,1,2,2,3,3]}` is the double strip) and
may list text fields, which nothing draws yet: ingesting one adds a
warning, so the words belong in the design.

`templates/` holds two sets. `05` to `08` are the wedding's, drawn by
`scripts/make-wedding-templates.ts` (`pnpm templates:wedding`) as the
invitation's stationery: its colours, Marcellus and EB Garamond italic
(OFL, in `scripts/fonts`, set as glyph outlines so no font is installed
for librsvg), its sprig, the duogram's rings and the wax seal ported
from the wedding planner's components, and its watercolour roses, read
from the planner's checkout rather than copied (licensed stock). A rose
may lie over a photo's corner: the template PNG carries the petals with
their own alpha inside the slot, lifted off the cluster's wash (which
is not cut out on purpose) by a closed, hole-filled ink mask, and the
script runs the booth's own `detectSlots` on what it drew and refuses
a layout whose slots come back different or with a warning. The PNGs
`01` to `04` are placeholders from `scripts/make-sample-assets.ts`,
which centres each caption in the band under the photos by measuring the
rendered text, and refuses to write a layout whose caption would come
within `CAPTION_CLEARANCE` of a slot or the frame. **A changed PNG reaches
fresh databases only**: the seed never loads a file name twice, and
replacing a layout in place would redraw the sessions taken with it. An
existing database takes the new artwork as an admin upload after deleting
the old layout, which retires it if sessions used it (the README has the
steps).

## The compositor (`packages/core/src/compositor.ts`, `packages/worker/src/compositor.ts`)

Three renderers draw a session, and they must agree. Until it is
composed, each screen lays the shots under the overlay itself, using the
slot rectangles: the app for the picker and the review
(`App/Views/Composite.swift`, the look in Core Image), admin and the TV
in the browser (`Composite` in `apps/booth/src/components`, as
percentages, with the look as CSS). On `accepted` the worker's `composeSession` makes three JPEGs
with sharp: the postcard (`compositePath`, always landscape at
`PRINT_PX` and 300 dpi, a portrait layout turned a quarter clockwise),
the web photo (`webPath`, 1600 px long edge, the layout's way up) and a
thumbnail (`thumbPath`). From then on `Composite` is given the JPEG
(`composed`) and shows it in the same box: the QR screen, the attract
loop, the slideshow and admin show exactly what was printed and sent.

Core holds every number. `placePhotos` gives each slot a centred cover
crop of its shot (the viewfinder's `coverCrop`) drawn one pixel past
the slot, over the halo `knockOutMarkers` cleared. `applyLook` is the
CSS filter functions as the Filter Effects spec defines them, in sRGB,
clamped after every step and truncated to 8 bits, which is what
Chromium does: the tests hold Chromium's own output for every look and
the compositor lands within one level of it. The worker decodes each
shot once (EXIF-rotated, sRGB), draws the props on its faces (see
**Props**), cuts each slot from it, flops it if mirrored, runs the look, lays the photos on white with the print-size
overlay on top, and writes the three files under fresh names.

The compose job runs only in `composing`; the queue retries a failure
and the last attempt sends `compose_failed`, so the kiosk says so
rather than waiting out the 60 s timeout. A reprint or a "send again"
of a session with photos but no JPEGs composes it on demand.

## The look

The gilded darkroom: velvet black with an aubergine cast, ivory type,
and champagne gold as the one accent, for a dim venue where the screen
is the brightest thing in the room. The app has its own version of it
(`App/Theme.swift`, see **The iPad app**); this is admin's and the TV's
(`apps/booth/src/app/globals.css`). Bodoni Moda carries every big word,
Instrument Sans the controls and the sentences, Geist Mono the
attendant's data (session numbers, timestamps, a stepper's count). All
three are variable WOFF2 files in `apps/booth/src/assets/fonts`, so the
build fetches nothing, and each face states its weight range
(`app/layout.tsx`) rather than leaving the browser to infer it. The
tokens are the `@theme` block, the shared pieces are classes there
(`.btn`, `.card`, `.pill`, `.mat`, `.corner`) and `components/chrome.tsx`
(the grain, the lamp, the invitation frame, the aperture mark).
`Composite` takes `mat` to show a print on its ivory mat. One theme, no
light mode. In the app, nothing a guest reads is small: it is read from a
step back in the dark. A guest-facing apostrophe is a real one (’).

The kiosk's three sounds (a tick per countdown second, the shutter, a
chime when the photos are in and again when the print is out) are
synthesised in the app (`App/Sounds.swift`). `booth.sounds` switches them
off from Setup.

## Decisions made

- **HTTPS is Tailscale's job at the venue and Next's in dev.** `pnpm start` runs the built
  app and the worker on 127.0.0.1, and `tailscale serve` (set up once by
  `ops/tailscale.sh`) answers at `https://<machine>.<tailnet>.ts.net`
  with a certificate the iPad already trusts and proxies to the app; Go's
  proxy passes Server-Sent Events straight through. The iPad joins the
  tailnet and installs nothing, the controller keeps its own name (the
  tailnet name is set apart with `tailscale set --hostname`), and on one
  Wi-Fi the two connect directly, so a session never goes out to the
  internet; where the Wi-Fi keeps devices apart, Tailscale relays. This
  replaced Caddy with a private CA at `booth.local`, which needed the
  CA installed and trusted on every iPad and a Bonjour name the
  controller had to advertise. `pnpm dev` still serves HTTPS with
  `ops/ca.sh`'s certificate. The phase 3 preview (3101) joins the same
  address as a `tailscale serve --set-path /preview`.
- **Admin is three tabs on three routes**: Live (`/admin`: the verdict,
  the components, the guest in the booth, the supplies, pause),
  Sessions (reprint, send again, delete) and Setup (event, camera,
  countdown, sounds, pose ideas, the looks and the layouts). The route group's
  layout reads the snapshot once and `AdminShell` shares it with every
  tab over the stream, so switching tabs does not reconnect. The tab
  bar sits at the thumb on a phone and becomes a rail on anything wider.
- **The admin password** is one secret in `.env`; the cookie is an HMAC
  of a fixed label under it, so changing the password signs everyone
  out and the browser stores nothing reusable.
- **Phase 1 fakes**: `FakeCamera` cycles sample photos, `FakePrinter`
  waits 1.5 s and the paper and ink counts still come down. The camera
  mode is the booth row's, switched on `/admin`; it defaults to the
  iPad, which is what the booth shoots with (migration 0007 moved
  existing booths off the fake one).
- **Ports**: Postgres 5436, booth 3100, worker 3101, chosen to stay
  clear of the other projects on this machine.
- **The gallery is the event's site, not an app here.** There was an
  `apps/gallery` stub and a plan for R2 plus a gallery on Coolify; it
  went when the wedding-planner's album turned out to be where guests'
  own photos go, and one album beats two. The booth's end is generic
  (see **The gallery**), so a friend's party can point it anywhere that
  speaks the same POST, or nowhere.
- **The controller can run on the internet.** `docker-compose.coolify.yml`
  deploys Postgres, the worker and the booth app to Coolify as one
  resource, and the iPad app is given its domain; Coolify's certificate means
  no private CA. `apps/booth/Dockerfile` and `packages/worker/Dockerfile`
  build from the repo root (`.dockerignore` keeps data, certs and `.env`
  out; the app's image copies the traced `standalone` server into a
  `node:24-alpine` runner that binds `::` so a health check against
  `localhost` works whether that resolves to IPv4 or IPv6), share a
  `/data` volume as the same `node` user, and the worker applies
  migrations before the seed so a fresh database needs no manual step. The camera there is
  the iPad's (no USB), the printer is fake, and anyone with the URL
  reaches the kiosk's API and the slideshow; `/admin` stays behind the password. Pages that
  read runtime secrets must be dynamic, because the image is built
  without them.
- **The dev `.env` lives at the repo root** and is read by the worker,
  the db scripts and (through `next.config.ts`) the app.
- **Delete on request** keeps the session row for the numbering and the
  admin history, removes the shots and files, and drops pending jobs.
- **Deleting a layout** removes it outright when no session used it.
  One that sessions were taken with is retired instead (`deletedAt`):
  switched off, hidden from admin and the picker, unlocked if it was
  the locked one, and kept with its overlay so those sessions still
  draw. The seed records every file it loads in `seeded_templates`, so
  a deleted or renamed seed layout does not come back on the next start.
- **The printer is CUPS over IPP, not `lp`.** `ops/printer.sh` makes a
  queue for the SELPHY CP1300 through Gutenprint's own USB backend
  (CUPS's generic `usb://` cannot drive it), on postcard paper, with
  `printer-error-policy=abort-job`: a failed print fails that one job
  instead of stopping the queue behind it. `CupsPrinter` sends the JPEG
  with Print-Job and follows the job until it is completed, aborted or
  past `PRINT_TIMEOUT_MS`; `packages/core/src/ipp.ts` is the codec and
  `printer.ts` what the states mean. A job that cannot start while the
  printer reports something only a person can fix fails after
  `BLOCKED_GRACE_MS`, so one empty tray does not hold every guest
  behind it for the full timeout. CUPS cannot see a pulled cable until
  a job runs, so the admin card also looks for the printer itself,
  where the queue's device URI says (`printerLink`): in sysfs for USB.
  USB rather than the CP1300's AirPrint, which is Wi-Fi only, on
  purpose: no Wi-Fi to drop, and the driver reports paper and ink.
- **A Mac controller prints by AirPrint.** Gutenprint has had no macOS
  build since 2024, and macOS takes no third-party USB backend, so on
  a Mac `ops/printer.sh` finds the SELPHY on the Wi-Fi (`ippfind`) and
  makes a driverless queue on the borderless postcard, from the
  description macOS's own `ipp2ppd` writes. Not `lpadmin -m everywhere`:
  CUPS asks for everything in one request, and the SELPHY cuts that
  answer off at about 8 KB once a tray is in, so lpadmin fails with
  "Unable to query printer". Its device URI is the printer's own plain-IPP address by
  `.local` name, so the admin card asks the printer how it is every
  few seconds: no answer is "not answering on Wi-Fi", and its state
  reasons count with the queue's, so an empty tray shows before a
  guest's print finds it. macOS starts CUPS through a local socket
  (launchd) and listens on 631 only while CUPS runs, so on a Mac the
  worker reaches CUPS through `/private/var/run/cupsd`. A Mac in
  Docker was tried and dropped: Docker cannot reach USB there, and
  reaching the Mac's CUPS from a container took two `cupsd.conf`
  changes.
- **Paper and ink are counted separately.** The CP1300's tray holds 18
  postcards and a cassette lasts 36 prints, so `paperLeft` and `inkLeft`
  come down together and are refilled apart. At zero the print is
  skipped (`printBlocker`), and when the printer itself says the tray
  or the cassette is empty, that count goes to zero, so the guests
  after it are skipped with "needs a refill" rather than each failing.
- **Reprint** is a plain `print` job with `reprint: true`; it does not
  touch the session's phase.
- **The kiosk's path is short and staged.** Attract, the layout, one
  get-ready screen (props, pose ideas and the guest's code together;
  skipped when the booth offers none of them), the countdown, the review, the QR. Where the
  guests are shows as a strip of film frames
  counting only the screens this visit shows, never as a "Step n of m"
  label over the heading. The review opens on the print alone, centred
  on its mat with the chime, for two seconds or until a tap, then the
  choices come in; only when this screen watched the photos being taken,
  so a restart lands straight on the choices.
- **The kiosk works either way up.** Every screen with a print or a
  viewfinder beside its choices lays them side by side in landscape and
  stacks them in portrait. Admin is one column
  on a phone, two from `xl` up.
- **Throwing photos away takes two taps.** Start over (while posing and
  on the review) and Retake all (which redoes every photo, and says how
  many) ask first: the first tap turns the button claret and asks again, and lets go after 3 s, so a stray finger
  or the back of a hand holding a drink costs nothing. Retaking one
  photo is two taps the same way: opening it, then its button. While prints are paused
  (`printsPaused`: the printer down, no paper or ink) the attract screen
  says so beside Begin, so a group learns it before they pose. A failed
  session tells the guest what it means for their photos (every photo
  taken: the photos are safe, the print failed), never the reason, which
  is the attendant's, on admin.
- **Guests print copies at the kiosk.** "Print a copy" on the attract
  screen opens the evening's prints (`GET /api/kiosk/prints`), newest
  first; the guest finds theirs and asks for another
  (`POST /api/sessions/{id}/copy`), which queues the same job as
  Reprint. `copyRefusal` (`packages/core/src/copies.ts`) is the one rule,
  run by the server and by the kiosk before it offers the button: the
  attendant's per-session limit (`booth.guestCopyLimit`, Setup, 1 by
  default, 0 is off) against `sessions.guestCopies`, the printer card,
  and the cards left after the queued prints, keeping the last
  `GUEST_COPY_RESERVE` for new guests' guestbook prints. Only finished,
  composed, undeleted sessions from the last 24 hours are offered, so a
  database not cleared between parties shows nobody last week's guests.
  The attendant's Reprint ignores all of it. While no copy could be had
  by anyone (`copiesPaused`: off, the printer down, no paper or ink, the
  reserve reached) the attract screen does not offer the way in at all;
  a guest already browsing stays, told why on their print. The picker and the prints
  go back to the attract loop after `KIOSK_IDLE_MS` untouched. **Send again** (`/api/admin/sessions/{id}/sync`)
  is a plain `sync` job the same way.
- **Filters are a look on the session, not on the files.** The guest
  picks one on the review screen, comparing the looks on their own
  photos; the chips are the first shot through each. The tap is a
  `filter_chosen` event, accepted only in `review`, so `sessions.filter`
  changes like everything else does and is fixed once the print is on
  its way. A retake keeps it and poses through it. The shots on disk are
  the camera's own frames. `packages/core/src/filters.ts` is the one
  catalogue: each filter is a `Look` that the app draws with Core Image, that
  `cssFilter` turns into CSS for `Composite`, and that `applyLook` applies to pixels for the
  compositor with the same arithmetic, so the print matches the screen.
  A look is up to three things. The CSS functions (grayscale, sepia,
  saturate, contrast, brightness) are all the first five have. A `grade`
  (Crisp, Golden hour, Film, Noir, Dreamy, Disposable) is what those have
  no word for, an S-curve, raised blacks and tinted shadows and
  highlights, kept to a matrix and a cubic per channel because Core Image
  (`CIColorPolynomial`), SVG (`LookFilters`, on every page) and
  `applyLook` can each draw exactly that; the app is given the steps
  worked out. A `finish` is what depends on where in the photo a pixel
  is: a glow, a light leak, dark corners, grain. The last three are
  pictures (`pnpm looks`) laid over each photo, after its props and its
  mirror, by `drawFinish` in the worker, `.finished` in the app and
  `CoveredPhoto` in the browser. The live viewfinder leaves the glow out:
  it would be a second camera, blurred at every frame. More than five
  looks on offer are a grid on the review.
  Because the choice is made on the review, the JPEGs are composed on
  `accepted`, after it.
  `booth.filters` is which ones the attendant offers; with one on offer
  the review shows no chips and every session gets that one.
  **Mirroring is the same shape**: the "Mirrored" switch beside the
  chips (under the Look tab when props are offered too, since it
  changes the whole photo the way a look does) is a `mirror_chosen` event, `sessions.mirrored` is the choice,
  `Composite` draws the photos with `scaleX(-1)` (the overlay stays),
  and the compositor flops them with sharp. Off by default: the
  true frame is what a DSLR gives, and text in the shot reads correctly.
- **3D props are pictures, not a live 3D scene.** ARKit follows three
  faces at most, and a group is seven; a 3D engine on the iPad would also
  have to be matched pixel for pixel on the controller for the print.
  Photographing each model from every turn once keeps the screen and the
  print the same by construction (see **Props**).

## Phases

1. **The whole interface, nothing hooked up** - done: this repo.
2. **Compositor** - done: print, web and thumbnail JPEGs for any slot count, composed on `accepted` (see **The compositor**). Text fields from the sidecar are not drawn yet.
3. **Real camera** - not needed for the wedding, which shoots with the iPad camera; kept for a party that brings a DSLR: `GPhoto2Camera`, MJPEG liveview, the stop-shoot-restart cycle, USB reconnect.
4. **Printing** - built, not yet run on the printer: the SELPHY CP1300 over USB through CUPS and Gutenprint, the paper and ink counts (see **The printer is CUPS over IPP**). Left for the hardware: run `ops/printer.sh` and `pnpm print:test` on the controller, set `SAFE_MARGIN_MM` from the card, and confirm the printer's out-of-paper and jam reports reach the admin card; on a Mac, by AirPrint, also that the card comes out borderless and the right way round.
5. **Gallery and QR** - done, ahead of order, as the push to the event's site (see **The gallery**) and the wedding-planner's `/api/booth/photos` and `/i/booth/{id}`.
6. **Hardening** - systemd, a watchdog, recovery after a power cut, the 4-hour soak test.
7. **Polish** - in progress: the gilded-darkroom redesign of the kiosk, the admin page and the TV (see **The look**), the sounds, the retake button, the face props and the pose ideas are done; left: final artwork, whatever the hallway tests turn up.

Phase 4 is the gated one (and 3, for a DSLR) and needs the hardware in the room by
the end of October 2026. The full dress rehearsal is in February 2027.
