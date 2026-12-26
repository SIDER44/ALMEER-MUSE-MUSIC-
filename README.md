# ALMEER 💙💜

**Every sound. Your world.**

ALMEER is a colourful blue-and-purple music app that runs entirely in the
browser — no build step, no dependencies, no API keys. Search a real music
catalogue, play song previews, build playlists and favourites, and upload
your own audio files to play in full offline.

![Style](https://img.shields.io/badge/style-blue%20%C3%97%20purple-536dfe)
![Stack](https://img.shields.io/badge/stack-HTML%20%2B%20CSS%20%2B%20JavaScript-0066ff)
![Dependencies](https://img.shields.io/badge/dependencies-none-aa00ff)

## Features

- **Home** — trending hero, genre chips (Afrobeats, Amapiano, Bongo, Gospel,
  Arbantone, R&B and more) and “Made for Eunice” mixes.
- **Search** — live catalogue search with artwork, artist and album, using
  the public [iTunes Search API](https://performance-partners.apple.com/search-api).
  Catalogue songs play as clearly labelled **30-second previews**, with a
  “Full song ↗” link to Apple Music.
- **Player** — play/pause, next/previous, seek, volume, shuffle, repeat
  (off / all / one), a play queue, and a canvas visualiser (real Web Audio
  analyser for uploaded files, animated bars otherwise).
- **Library** — favourites and playlists, persisted in `localStorage`.
- **Downloads & Offline** — upload your own MP3/audio files; they are stored
  in the browser with **IndexedDB**, play in full offline, can be downloaded
  back, and can be deleted.
- **Installable shell** — `manifest.webmanifest` plus a service worker that
  caches the app shell so the interface opens offline (HTTPS or localhost).
- Responsive, mobile-first layout with accessible labels and visible
  keyboard-focus states.

## The legal preview / upload model

ALMEER does **not** pirate music:

- Catalogue tracks are short previews served by Apple's public API. They are
  labelled “Preview” in the app and **cannot be downloaded** in ALMEER.
- Full songs in ALMEER are files **you upload yourself** and own the rights
  to use. Only those files are stored offline and downloadable.
- There is no stream-ripping, no YouTube downloading, and no bundled
  copyrighted audio in this repository.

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

## Deploy on GitHub Pages

1. Push this repository to GitHub.
2. In the repository, go to **Settings → Pages**.
3. Under **Build and deployment**, choose **Deploy from a branch**.
4. Select the `main` branch and the `/ (root)` folder, then **Save**.
5. Your app will be live at
   `https://<your-username>.github.io/almeer-music-app/`.

No build step or secrets are required.

## Project structure

```text
almeer-music-app/
├── index.html            # App shell: Home, Search, Library, Downloads, player, nav
├── styles.css            # Blue-and-purple design system
├── app.js                # Search, player, queue, playlists, IndexedDB uploads, visualiser
├── icon.svg              # App icon
├── manifest.webmanifest  # Installable web-app manifest
├── sw.js                 # Service worker (offline app-shell cache)
├── .gitignore
└── README.md
```

## Tech notes

- **Catalogue:** `GET https://itunes.apple.com/search?term=…&media=music&entity=song`
  (Kenya storefront first, then worldwide; JSONP fallback if `fetch` is
  blocked). Only results with a `previewUrl` are shown.
- **Offline uploads:** audio blobs in IndexedDB (`almeer-db` / `uploads`),
  played through object URLs. Storage limits depend on the browser/device.
- **Persistence:** favourites and playlists in `localStorage`
  (`almeer-favourites`, `almeer-playlists`). Track metadata only — uploaded
  audio itself stays in IndexedDB.
- **Visualiser:** Web Audio `AnalyserNode` for uploaded files; routing
  cross-origin previews through Web Audio can silence them in some browsers,
  so previews use animated bars instead.
- **Accessibility:** labelled controls, `aria-pressed` toggles, focus-visible
  outlines, and `prefers-reduced-motion` support for the hero animation.

## Ideas for next steps

- Connect a licensed streaming account (e.g. Spotify or Apple Music) for
  full-song catalogue playback.
- Lyrics, sleep timer, and crossfade.
- Shareable playlist links.
- A dark/light theme toggle — though blue-and-purple is ALMEER's signature.

---

Made with 💙💜 for Eunice.
