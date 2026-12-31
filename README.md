# Photo booth

Tap the iPad, pick a layout, take a pose idea, try on props, pose, pick a filter, print, scan. Runs on a
mini PC or a Mac at the venue, or on Coolify; the photos go to the
event's own site, where guests' phone photos land too.

See `CLAUDE.md` for the architecture, the state machine and the decisions.

## Run it locally

```bash
docker compose up -d          # Postgres on 5436
cp .env.example .env          # then set ADMIN_PASSWORD
pnpm install
pnpm db:migrate && pnpm db:seed
pnpm dev                      # https://localhost:3100 + the worker
```

Your browser will warn about the certificate until you trust
`ops/certs/ca.crt`. The kiosk is `/`, the attendant's page is `/admin`
(Live: status, supplies and pause; Sessions: reprint, send again,
delete; Setup: event, camera, countdown, sounds, pose ideas, looks and layouts),
the TV is `/slideshow`.

```bash
pnpm test        # unit tests
pnpm e2e         # Playwright, against the running stack
```

## Run it at the venue

The controller (a Mac, or a mini PC) runs the booth, and the iPad
reaches it through [Tailscale](https://tailscale.com), which gives it an
HTTPS address with a certificate Safari already trusts. Once:

1. Install Tailscale on the controller and the iPad and sign both in to
   the same tailnet. In the admin console, under DNS, turn on **HTTPS
   Certificates**.
2. On the controller, run `ops/tailscale.sh --name booth`. It names the
   machine `booth` on the tailnet only (macOS keeps its own name), and
   prints the booth's address, `https://booth.<tailnet>.ts.net`.

Then, on the night:

```bash
docker compose up -d          # Postgres
pnpm install && pnpm build
pnpm start                    # the app and the worker
```

The iPad opens the address `ops/tailscale.sh` printed. On the same
Wi-Fi, Tailscale connects the iPad to the controller directly, so the
booth does not wait on the venue's internet; where the Wi-Fi keeps
devices apart, Tailscale relays through the internet instead. Bring
both up while the venue has internet: Tailscale needs it to sign in
and to renew the certificate.

### The iPad app

`apps/ipad` is a native kiosk that takes the place of Safari on the
iPad. It talks to the same controller, so nothing changes on that side,
and `/admin` and `/slideshow` stay on the web. It needs an iPad on
iPadOS 26 and a Mac with Xcode 26 and [XcodeGen](https://github.com/yonaskolb/XcodeGen)
(`brew install xcodegen`).

1. Put your Apple developer team in `apps/ipad/Config/Signing.local.xcconfig`
   (git ignores it): `DEVELOPMENT_TEAM = ABCDE12345`, and
   `BOOTH_BUNDLE_ID = ...` if the default one is taken.
2. `pnpm ipad --open` writes the Xcode project and opens it. Pick the
   iPad and press Run.
3. On the iPad, type the booth's address, the one `ops/tailscale.sh`
   printed, and allow the camera. To change the address later: Settings,
   Apps, Booth.
4. On the night, turn on Guided Access (Settings, Accessibility) so the
   guests stay in the app.

**One kiosk at a time.** With the camera on the iPad, every open kiosk
takes the photos, so close the web kiosk while the app is running.

Or hand it out through TestFlight: `pnpm ipad:testflight` archives and
uploads a build, once App Store Connect has an app record for the bundle
ID. A TestFlight build stops opening after 90 days.

An app signed with a free Apple account stops opening after 7 days; one
from a paid team lasts a year. Install it again shortly before the party.

## Layouts

Design at 148 x 100 mm in Canva, paint every photo slot solid `#FF00FF`,
export a PNG at 300 dpi, upload it on `/admin`. Add a JSON sidecar when
two slots share a shot:

```json
{ "shots": [1, 1, 2, 2, 3, 3] }
```

`templates/` holds two sets, and the seed loads each file the first
time it sees it. `01` to `04` are generic placeholders, drawn by
`pnpm assets`, for a party with no artwork of its own. `05` to `08` are
the wedding's: Rose garden (one photo), Engraved (four), Bouquet
(three) and Two strips (a double strip), set as the invitation is, in
Marcellus and EB Garamond italic with its watercolour roses, brass
sprig and wax seal. `pnpm templates:wedding` draws them; the roses are
licensed artwork read from the wedding planner's checkout
(`WEDDING_PLANNER_DIR`, `~/Projects/wedding-planner` by default), so
only the finished PNGs are kept here. Switch off whichever set the
evening is not using in Setup.
The seed never loads a file twice, so when a placeholder changes, a
database that already has it keeps the old artwork until you replace
it on `/admin`: delete the layout, then upload the new PNG from
`templates/` under the same name (with `04-double-strip.json` as the
sidecar for the double strip, `08-two-strips.json` for the wedding's).
Uploads join the end of the list, so replace a set in file order to
keep the picker's order. A layout
that sessions were taken with is retired rather than removed, so those
sessions still show the artwork they were taken with.

## Filters

On the review screen a guest picks a filter for their photos: colour,
black & white, vintage, faded or pop. The photos on disk stay as the
camera took them; the look is applied where they are drawn and baked
into the print and the gallery photo. Choose which filters to offer on
`/admin`; with only one, nothing is asked.

## Props

With the iPad camera, guests try on props after picking a layout: a
crown, a tiara, flowers, a halo, a top hat, a party hat, bunny ears,
heart glasses, gold specs, a masquerade mask, a moustache or a bow tie,
worn by every face in the viewfinder, live. They pose in them and can
change them on the review screen; the print and the gallery photo have
them drawn in the same places. The photos on disk stay as the camera
took them. Choose which props to offer under Setup on `/admin`; with
none on, the step is skipped. The face detector (MediaPipe) runs on the
iPad from files the booth serves, so it needs no internet.

## Pose ideas

For guests who freeze when the countdown starts: after the layout, the
kiosk offers an idea for each photo ("Big smiles", "Back to back",
"Jump!"), each with a little stick-figure picture, climbing from a
classic to a wild one, with "Other ideas" to draw again. With the iPad camera the ideas suit however many people are
in the frame. Guests who take them get each idea on the screen while
that photo counts down, with two extra seconds to read it; guests who
know what to do start without. Switch the step off under Setup on
`/admin`.

## The gallery

The booth has no gallery of its own. Each finished session is sent to
the event's site, so the booth's prints sit in the same album as the
photos guests upload from their phones, and the QR code on the kiosk
links to that site's page for the session. Three variables in `.env`
say where (`GALLERY_SYNC_URL`, `GALLERY_SYNC_TOKEN`,
`GALLERY_SESSION_URL`; see `.env.example`). For the wedding they point
at the wedding-planner app's `/api/booth/photos` and `/i/booth/{id}`.
Leave them unset and the print is the copy: the kiosk shows no QR code,
and Setup on `/admin` says so. The "Sync" card on `/admin`
says whether the site is reachable, and every finished session has a
"send again" button there.

Guests can put their name on their photos: with the iPad camera, a
guest holds the QR code from their invitation up to the screen while
they get ready, and the photos are filed under their name. Set
`GALLERY_GUEST_URL` to switch it on (the wedding-planner's
`/api/booth/guests`); it uses the same token as the sync. For the
wedding it is the invitation's own code, the one that also opens the
song requests; guests without the card find it on their phone under
"Show my code for the photo booth". The dance floor code on the venue's
tables is the same for everyone, so it names nobody.

## The printer

A Canon SELPHY CP1300, through CUPS: on a Linux controller over USB
with Gutenprint, on a Mac by AirPrint over the Wi-Fi (Gutenprint has
no macOS build, so a Mac cannot drive it over USB). For AirPrint, join
the printer to the same Wi-Fi as the Mac from its own menu (Wi-Fi
settings) first. Once per controller, with the printer on:

```bash
sudo ops/printer.sh
```

Then set `BOOTH_PRINTER=cups` in `.env`, restart the worker and run:

```bash
pnpm print:test
```

The test card has a coloured frame at 1 to 10 mm from each edge;
borderless printing trims a little off every side, and the outermost
frame left whole is how far in a layout's photos and words must stay
(`SAFE_MARGIN_MM`, 4 mm until a real card says otherwise).

A KP-108IN pack is three ink cassettes of 36 prints and 108 postcards,
and the paper tray holds 18, so the tray needs refilling twice per
cassette. `/admin` counts both down: tap **Tray refilled** after loading
paper and **New ink cassette** after changing it. At zero the booth
skips the print and the kiosk says it needs a refill; the guest's
photos are safe and **Reprint** sends them again. Guests can print
their own copy of an earlier print from the kiosk (**Print a copy** on
the attract screen); **Copies** on Setup sets how many each print gets,
or switches it off, and copies stop while only a couple of cards are
left, so they never take a new guest's guestbook print. The printer card
says what the printer reports (out of paper, a jam, unplugged or off
the Wi-Fi), and a print the printer refuses fails within seconds with
that reason rather than holding up the guests behind it.

The paper goes back and forth out of the back of the printer four
times per card (yellow, magenta, cyan, the overcoat), so leave a
postcard's length clear behind it. A card takes about a minute.

## Using the iPad's own camera

The kiosk takes the photos with the iPad's front camera; no DSLR
needed. That is the default, and `/admin` can switch to the fake camera
(sample photos) for testing without one. Once per iPad:

1. Open the booth at its Tailscale address (see **Run it at the
   venue**), or the Coolify deployment's. Safari only gives a page the
   camera over HTTPS, and both have a certificate it already trusts.
2. Open the kiosk in Safari, then aA › Website Settings › Camera ›
   **Allow**, so Safari never asks mid-countdown.
3. Turn the brightness up and Auto-Lock off; the white screen is the flash.
4. Stand the iPad in landscape and start Guided Access.

The camera card on `/admin` shows what the iPad reports: the camera and
its resolution, a warning if it is interrupted or too small for a sharp
print, and "Not heard from the iPad" if the kiosk is closed.
