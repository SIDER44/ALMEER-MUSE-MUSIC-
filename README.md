# ALMEER 💙💜

**Every sound. Your world.**

ALMEER is a colourful blue-and-purple music app that runs entirely in the
browser — no build step, no dependencies, no API keys. Play **full songs**
(their whole length, like 2:45 — not 30-second clips), search funk and
drill remixes and slowed + reverb, build playlists and favourites, and
upload your own audio files to play in full offline.

**Live:** <https://sider44.github.io/ALMEER-MUSE-MUSIC-/>

![Style](https://img.shields.io/badge/style-blue%20%C3%97%20purple-536dfe)
![Stack](https://img.shields.io/badge/stack-HTML%20%2B%20CSS%20%2B%20JavaScript-0066ff)
![Dependencies](https://img.shields.io/badge/dependencies-none-aa00ff)

## Features

- **Listen Now** — Apple-Music-style layout in ALMEER's blue-and-purple:
  big “Listen Now” title, trending hero, a **Daily Remix Pick** that rotates
  by date, **Recently Played** cards, “Made for Eunice” mixes and a numbered
  **Top Songs** list with full durations. Bottom navigation is Listen Now /
  Browse / Radio / Library / Search, like Apple Music — in blue and purple.
- **Full songs by default** — streamed in full via the public
  [Audius API](https://audius.co). Funk remix, drill remix, slowed + reverb
  and emotional songs play their whole length with real durations shown.
- **Browse** — genre chips for every type of song (Afrobeats, Amapiano,
  Arbantone, Bongo, Gospel, Hip Hop, R&B, Reggae, Dancehall, Phonk, Funk,
  Drill, Pop, Rock, Jazz, Classical, Country, Latin, K-Pop, EDM) plus the
  Remix Collections.
- **Radio** — **Mood Mixes** (Night Drive, Heartbreak, Gym Drill, Sunday
  Gospel, Kenya Vibes, Slowed + Reverb) that load full songs and keep
  playing through the queue.
- **Remix Collections** — Funk Remix (Brazilian funk / phonk funk), Drill
  Remix (UK / NY / Chicago drill), Slowed Drill (slowed + reverb drill) and
  Emotional Slowed (sad songs, slowed + reverb). Each card searches Audius
  with fallback terms and shows **full songs** with durations.
- **🎛️ ALMEER Remix Lab** — the unique part. Play one of your own uploaded
  full songs and turn it into a slowed + reverb version live: speed control
  (0.70×–1.10×, default 0.82×, pitch drops like real slowed versions),
  reverb amount (Web Audio convolver with a generated impulse response),
  and presets — Normal, Slowed, Slowed + Reverb, Dreamy, Sped Up. Settings
  persist in `localStorage`. Remix Lab applies to full songs — streamed
  Audius tracks and your uploads; catalogue previews always play normally
  (a note in the panel explains this while a preview is playing).
- **Search** — defaults to **Full Songs** (Audius) with artwork, artist and
  duration. A separate **Catalogue Previews** tab holds the public
  [iTunes Search API](https://performance-partners.apple.com/search-api)
  30-second previews, clearly labelled, with a “Full song ↗” link to
  Apple Music. Previews are never the default.
- **Player** — play/pause, next/previous, seek, volume, shuffle, repeat
  (off / all / one), a play queue, and a canvas visualiser (real Web Audio
  analyser for uploaded files, animated bars otherwise).
- **Library** — favourites and playlists, persisted in `localStorage`,
  plus the door to Downloads & Offline.
- **Downloads & Offline** — upload your own MP3/audio files; they are stored
  in the browser with **IndexedDB**, play in full offline, can be downloaded
  back, and can be deleted.
- **Installable shell** — `manifest.webmanifest` plus a service worker that
  caches the app shell so the interface opens offline (HTTPS or localhost).
- Responsive, mobile-first layout with accessible labels and visible
  keyboard-focus states.

## The legal full-song / preview / upload model

ALMEER does **not** pirate music:

- **Full songs** stream from Audius, a public platform where artists upload
  their own music for streaming. They play in full and are **stream-only**
  in ALMEER (no download button).
- **Catalogue Previews** are short clips served by Apple's public API, in
  their own labelled tab. They **cannot be downloaded** in ALMEER, and the
  full commercial song lives on Apple Music (linked).
- **Your uploads** are files you own the rights to use. Only those files
  are stored offline and downloadable.
- There is no stream-ripping, no YouTube downloading, and no bundled
  copyrighted audio in this repository. ALMEER's catalogue is not Apple
  Music's catalogue — full Apple Music playback would need an Apple Music
  subscription and developer account.

## Run it locally

Option 1 — just open the file:

```text
Open index.html in your browser.
```

Search and playback work from a local file in most browsers; the service
worker (offline app shell) needs HTTPS or localhost, so Option 2 is better
for testing everything.

Option 2 — a tiny static server (recommended):

```bash
# Python 3
python3 -m http.server 8000

# or Node
npx serve .
```

Then visit <http://localhost:8000>.

## Live on GitHub Pages (free)

ALMEER is live at <https://sider44.github.io/ALMEER-MUSE-MUSIC-/> from the
public repository `SIDER44/ALMEER-MUSE-MUSIC-`, deploying from the `main`
branch root. Every push to `main` redeploys automatically. No build step
or secrets are required.

To set up your own copy: push to GitHub, then **Settings → Pages → Build
and deployment → Deploy from a branch → `main` / `/ (root)` → Save**.
(On a free GitHub account the repository must be public for Pages;
Netlify and Cloudflare Pages can deploy from a private repository on
their free plans instead.)

## Project structure

```text
almeer-music-app/
├── index.html            # App shell: Listen Now, Browse, Radio, Library, Search, player, nav
├── styles.css            # Blue-and-purple design system
├── app.js                # Search, collections, Remix Lab, player, queue, playlists, uploads
├── icon.svg              # App icon
├── manifest.webmanifest  # Installable web-app manifest
├── sw.js                 # Service worker (offline app-shell cache)
├── .gitignore
└── README.md
```

## Tech notes

- **Full songs:** Audius public API —
  `GET https://api.audius.co/v1/tracks/search?query=…&app_name=ALMEER`,
  `GET /v1/tracks/trending`, streamed via
  `GET /v1/tracks/{id}/stream?app_name=ALMEER`. Results are filtered to
  streamable tracks of 60–900 seconds (full songs, not clips or hour-long
  mixes) and de-duplicated. If Audius is unreachable, the app falls back
  to clearly labelled catalogue previews with an explanatory message.
- **Catalogue Previews:** `GET https://itunes.apple.com/search?term=…&media=music&entity=song`
  (Kenya storefront first, then worldwide; JSONP fallback if `fetch` is
  blocked). Only results with a `previewUrl` are shown, only in the
  Catalogue Previews tab.
- **Offline uploads:** audio blobs in IndexedDB (`almeer-db` / `uploads`),
  played through object URLs. Storage limits depend on the browser/device.
- **Persistence:** favourites, playlists, Recently Played and Remix Lab
  settings in `localStorage` (`almeer-favourites`, `almeer-playlists`,
  `almeer-recently-played`, `almeer-remix-lab`). Track metadata only
  (id/title/artist/artwork/duration/source, enough to replay) — uploaded
  audio itself stays in IndexedDB.
- **Remix Lab:** one shared Web Audio graph
  (`MediaElementSource → Analyser → dry gain / convolver → wet gain →
  destination`), created when a full song plays. Audius streams and iTunes
  previews send `Access-Control-Allow-Origin: *` (verified 26 Dec 2026),
  so routing them through Web Audio does not silence them. Speed uses
  `playbackRate` with `preservesPitch` off; reverb is a generated stereo
  impulse response (2.8 s decay) with a dry/wet mix, applied to full
  songs (Audius + uploads). Previews run dry at 1.0×.
- **Visualiser:** Web Audio `AnalyserNode` for full songs; animated bars
  for catalogue previews.
- **Accessibility:** labelled controls, `aria-pressed` toggles, focus-visible
  outlines, and `prefers-reduced-motion` support for the hero animation.

## Ideas for next steps

- Connect a licensed streaming account (e.g. Apple Music via MusicKit,
  which needs a developer account and subscription) for the commercial
  catalogue in full.
- Lyrics, sleep timer, and crossfade.
- Shareable playlist links.
- A dark/light theme toggle — though blue-and-purple is ALMEER's signature.

---

Made with 💙💜 for Eunice.
