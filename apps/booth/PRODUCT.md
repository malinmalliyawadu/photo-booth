# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

The kiosk is a home-screen web app on an iPad (Safari, fullscreen, status bar drawn over the page). Admin is the same app on the attendant's phone or a laptop. The slideshow runs in a browser on a TV.

## Users

- **Guests at the iPad (primary).** Party guests of every age, often in groups, often with a drink in hand, in a dim venue where the screen is the brightest thing in the room. Most have never used the booth before and will not read instructions. Their job: get a good photo of the group, wearing props if they like, and walk away with it (a guestbook print and a QR to the photos) in a minute or two.
- **The attendant (secondary).** Mostly the booth's owner, who knows the system. Uses `/admin` from a phone during the night: is everything healthy, how much paper and ink is left, pause, reprint, send again, delete on request, and the event's setup before doors open. Admin may assume a knowledgeable operator; it does not need to explain the system to a stranger.
- **The room (tertiary).** Everyone watching `/slideshow` on a TV: the evening's prints as they come out.

## Product Purpose

A photo booth built for one wedding and then lent to friends' parties. A guest taps the iPad, picks a layout, takes a pose idea per photo if they want one, tries on props live, poses through a countdown with one shot per slot, picks a look, and gets a QR code to their photos while one postcard prints for the guestbook. Finished sessions are pushed to the event's own site, where guests' phone photos already go.

Success on the night: every group that walks up leaves with a photo they like, the guestbook fills with prints, the event's album fills with the booth's photos, and nobody waits on a fault.

## Positioning

Not confirmed with the owner yet; left open. Facts future work can rely on without making a claim of them: the booth is homemade and carries no one event's branding beyond its templates and event name; its photos go to the event's own album, not a vendor gallery; the guestbook postcard is the physical keepsake; and a session never waits on the internet.

## Operating Context

- **The venue.** Dim room, music, a queue forming. The iPad is the camera (front camera, guests a metre or two away, ultra-wide). A controller (a Mac or a mini PC) at the booth runs the app and the worker; the iPad reaches it over Tailscale HTTPS. Venue internet exists but is never on the critical path.
- **A session.** Attract loop, layout picker, optional pose ideas, optional props, countdown per shot with a white-screen flash, review (look, props, mirror, retake), then composing, the QR screen and the print. A guest who walks away from the review still gets a print and a QR after 60 s; an undismissed QR screen returns to the attract loop after 90 s.
- **The print.** A Canon SELPHY CP1300 prints one postcard (148 x 100 mm) per session for the guestbook. The tray holds 18 cards, a cassette lasts 36 prints; paper and ink are counted apart and refilled apart. A print takes most of a minute.
- **Copies.** Guests can find their print from the attract screen and print a copy, within the attendant's per-session limit, keeping the last cards for new guests.
- **Layouts.** Designed in Canva at 148 x 100 mm with photo slots painted `#FF00FF`, uploaded on admin. The ones in `templates/` are placeholders.
- **The gallery.** For the wedding, the wedding-planner site's album (`/i/booth/{id}`); for other parties, anywhere that accepts the same POST, or nowhere.
- **Dates.** Hardware in the room by the end of October 2026; full dress rehearsal February 2027.

## Capabilities and Constraints

- **Event-agnostic.** Nothing in the product is specific to one event beyond the templates and the event name set on admin. Do not hard-code wedding language into guest-facing surfaces.
- **The countdown never waits.** No guest-facing step may depend on the internet, the printer finishing, or the gallery upload. The QR link is known before anything uploads; fonts and the face detector are served by the booth itself.
- **What guests see is what prints.** The viewfinder shows the slot's crop, the review shows the look, props and mirror as the print will have them, and once composed every screen shows the actual JPEG that was printed and sent.
- **Choices live on the session, not the files.** Look, props and mirror are settled on the review; the camera's frames are never altered.
- **Admin is behind a password.** Anyone on the booth Wi-Fi can reach the controller.
- **Kiosk sounds.** A tick per countdown second, the shutter, a chime when the photos are in and again when the print is out; synthesised, switchable off in Setup.
- **Terminology.** Session, shot, slot, layout, look (filter), props, pose ideas, review, print, copy, reprint, send again, attract loop, attendant.
- **Open.** Final layout artwork; whatever the hallway tests turn up; text fields from layout sidecars are not drawn yet; DSLR support is optional and not needed for the wedding.

## Brand Commitments

- **Voice (confirmed).** Short, warm, plain English, the way a friend at the party would say it: "That's a keeper", "Sorry about that", "The printer needs a refill; your photos are safe". No jargon or system words in front of guests, never blames the guest, and every fault tells them what happens next or that their photos are safe.
- **Name.** The product is "Photo booth", named without the wedding on purpose; the event's own name comes from admin.

## Evidence on Hand

- Placeholder layouts and sample photos in `templates/` and from `pnpm assets`; not final artwork.
- `e2e/fixtures/crew.jpg`, the group portrait the props were fitted on.
- No real event photos, testimonials or guest feedback yet. Do not invent any.

## Product Principles

1. **The guest is never kept waiting.** Anything slow (upload, print, compose) happens beside the guest's flow, never in front of it.
2. **What you see is what you get.** Every screen before the print shows exactly how the print will look; every screen after shows the print itself.
3. **One tap, no reading.** A first-time guest in a dark room with a drink in hand must get through without instructions; optional steps are easy to skip.
4. **Faults are calm and specific.** Guests hear what happens next in plain words; the attendant sees what is wrong and what fixes it.
5. **Lendable.** Every choice holds for a friend's party as well as the wedding.
