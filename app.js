"use strict";

/* ALMEER — dependency-free music app.
   Full songs: Audius public API streams (full length, stream only).
   Catalogue Previews: public iTunes Search API 30-second previews,
   only in their own labelled tab (not downloadable).
   Offline: the user's own uploaded audio files, stored in IndexedDB. */

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => Array.from(document.querySelectorAll(sel));

const audio = $("#audio");
const els = {
  searchForm: $("#search-form"),
  searchInput: $("#search-input"),
  homeResults: $("#home-results"),
  homeStatus: $("#home-status"),
  homeTitle: $("#home-results-title"),
  searchResults: $("#search-results"),
  searchStatus: $("#search-status"),
  favouritesList: $("#favourites-list"),
  favouritesStatus: $("#favourites-status"),
  playlists: $("#playlists"),
  playlistForm: $("#playlist-form"),
  playlistName: $("#playlist-name"),
  uploadInput: $("#upload-input"),
  uploadStatus: $("#upload-status"),
  uploadsList: $("#uploads-list"),
  queuePanel: $("#queue-panel"),
  queueList: $("#queue-list"),
  playerArt: $("#player-art"),
  playerTitle: $("#player-title"),
  playerArtist: $("#player-artist"),
  btnPlay: $("#btn-play"),
  btnPrev: $("#btn-prev"),
  btnNext: $("#btn-next"),
  btnShuffle: $("#btn-shuffle"),
  btnRepeat: $("#btn-repeat"),
  btnFavourite: $("#btn-favourite"),
  btnQueue: $("#btn-queue"),
  seek: $("#seek"),
  volume: $("#volume"),
  timeCurrent: $("#time-current"),
  timeTotal: $("#time-total"),
  dialog: $("#playlist-dialog"),
  dialogList: $("#playlist-dialog-list"),
  visualiser: $("#visualiser"),
  recentList: $("#recent-list"),
  recentStatus: $("#recent-status"),
  browseResults: $("#browse-results"),
  browseStatus: $("#browse-status"),
  browseTitle: $("#browse-results-title"),
  radioResults: $("#radio-results"),
  radioStatus: $("#radio-status"),
  radioTitle: $("#radio-results-title"),
  tabFull: $("#tab-full"),
  tabPreviews: $("#tab-previews"),
  homeNote: $("#home-results-note"),
  dailyPick: $("#daily-pick"),
  dailyPickTitle: $("#daily-pick-title"),
  dailyPickSub: $("#daily-pick-sub"),
  labPanel: $("#lab-panel"),
  labNote: $("#lab-note"),
  labSpeed: $("#lab-speed"),
  labSpeedValue: $("#lab-speed-value"),
  labReverb: $("#lab-reverb"),
  labReverbValue: $("#lab-reverb-value"),
  btnLab: $("#btn-lab"),
};

/* ---------- State ---------- */
let catalogResults = []; // current Listen Now list (full songs by default)
let searchTracks = [];
let browseTracks = [];
let radioTracks = [];
let searchMode = "full"; // full | previews
let lastSearchTerm = "";
let uploads = []; // metadata only; blobs live in IndexedDB
let queue = [];
let queueIndex = -1;
let shuffle = false;
let repeatMode = "off"; // off | all | one
let pendingPlaylistTrack = null;
const objectUrls = new Map(); // upload id -> object URL

function loadJSON(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}
let favourites = loadJSON("almeer-favourites", []);
let playlists = loadJSON("almeer-playlists", []);
let recentlyPlayed = loadJSON("almeer-recently-played", []);

function saveFavourites() {
  localStorage.setItem("almeer-favourites", JSON.stringify(favourites));
}
function savePlaylists() {
  localStorage.setItem("almeer-playlists", JSON.stringify(playlists));
}

/* ---------- Helpers ---------- */
function escapeHtml(value) {
  return String(value == null ? "" : value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}
function trackKey(track) {
  return track.kind + ":" + track.id;
}
function formatTime(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return m + ":" + String(s).padStart(2, "0");
}
function formatSize(bytes) {
  if (!bytes) return "";
  if (bytes < 1024 * 1024) return Math.round(bytes / 1024) + " KB";
  return (bytes / (1024 * 1024)).toFixed(1) + " MB";
}
function isFavourite(track) {
  return favourites.some((t) => trackKey(t) === trackKey(track));
}
function currentTrack() {
  return queueIndex >= 0 && queueIndex < queue.length ? queue[queueIndex] : null;
}

/* ---------- IndexedDB for uploaded audio ---------- */
const DB_NAME = "almeer-db";
const STORE = "uploads";

function openDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE)) {
        req.result.createObjectStore(STORE, { keyPath: "id" });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
async function idb(mode, run) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, mode);
    const store = tx.objectStore(STORE);
    const req = run(store);
    tx.oncomplete = () => { db.close(); resolve(req ? req.result : undefined); };
    tx.onerror = () => { db.close(); reject(tx.error); };
  });
}
const idbPut = (record) => idb("readwrite", (s) => s.put(record));
const idbGet = (id) => idb("readonly", (s) => s.get(id));
const idbGetAll = () => idb("readonly", (s) => s.getAll());
const idbDelete = (id) => idb("readwrite", (s) => s.delete(id));

async function uploadObjectUrl(id) {
  if (objectUrls.has(id)) return objectUrls.get(id);
  const record = await idbGet(id);
  if (!record || !record.blob) return null;
  const url = URL.createObjectURL(record.blob);
  objectUrls.set(id, url);
  return url;
}

/* ---------- Full songs (Audius public API) ---------- */
function mapAudiusTrack(item) {
  const art = item.artwork || {};
  return {
    kind: "audius",
    id: String(item.id),
    title: item.title || "Unknown title",
    artist: (item.user && item.user.name) || "Unknown artist",
    album: item.genre || "",
    artwork: art["480x480"] || art["150x150"] || art["1000x1000"] || "",
    duration: Number(item.duration) || 0,
    streamUrl: "https://api.audius.co/v1/tracks/" + encodeURIComponent(item.id) +
      "/stream?app_name=ALMEER",
    permalink: item.permalink ? "https://audius.co" + item.permalink : "",
    genre: item.genre || "",
  };
}

function isFullSong(item) {
  const d = Number(item.duration) || 0;
  // Full songs only: at least a minute, and skip hour-long mixes so
  // collections feel like songs (2-5 minutes), not DJ sets.
  return item.is_streamable !== false && d >= 60 && d <= 900;
}

async function audiusFetch(path) {
  const res = await fetch("https://api.audius.co/v1" + path);
  if (!res.ok) throw new Error("Full-song search failed (" + res.status + ")");
  const data = await res.json();
  const seen = new Set();
  return (data.data || []).filter(isFullSong).map(mapAudiusTrack).filter((t) => {
    const key = (t.title + "|" + t.artist).toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function searchFullSongs(term) {
  return audiusFetch("/tracks/search?query=" + encodeURIComponent(term) +
    "&app_name=ALMEER");
}

function trendingFullSongs() {
  return audiusFetch("/tracks/trending?app_name=ALMEER");
}

async function searchFullSongsMulti(terms) {
  const seen = new Set();
  const merged = [];
  let lastError = null;
  for (const term of terms) {
    try {
      const results = await searchFullSongs(term);
      results.forEach((track) => {
        const key = track.id;
        if (!seen.has(key)) { seen.add(key); merged.push(track); }
      });
    } catch (error) {
      lastError = error;
    }
    if (merged.length >= 12) break;
  }
  if (merged.length === 0 && lastError) throw lastError;
  return merged.slice(0, 24);
}

/* ---------- Catalogue search (iTunes previews) ---------- */
function mapCatalogItem(item) {
  return {
    kind: "catalog",
    id: String(item.trackId),
    title: item.trackName || "Unknown title",
    artist: item.artistName || "Unknown artist",
    album: item.collectionName || "",
    artwork: (item.artworkUrl100 || "").replace("100x100", "300x300"),
    previewUrl: item.previewUrl || "",
    appleUrl: item.trackViewUrl || "",
    genre: item.primaryGenreName || "",
  };
}

function itunesFetch(term, country) {
  const params = new URLSearchParams({
    term, media: "music", entity: "song", limit: "24",
  });
  if (country) params.set("country", country);
  return fetch("https://itunes.apple.com/search?" + params.toString())
    .then((res) => {
      if (!res.ok) throw new Error("Search failed (" + res.status + ")");
      return res.json();
    });
}

function itunesJsonp(term) {
  // Fallback if fetch/CORS is unavailable in some browser or network.
  return new Promise((resolve, reject) => {
    const cb = "almeerCb" + Math.random().toString(36).slice(2);
    const script = document.createElement("script");
    const timer = setTimeout(() => { cleanup(); reject(new Error("Search timed out")); }, 12000);
    function cleanup() {
      clearTimeout(timer);
      delete window[cb];
      script.remove();
    }
    window[cb] = (data) => { cleanup(); resolve(data); };
    script.onerror = () => { cleanup(); reject(new Error("Search failed")); };
    script.src = "https://itunes.apple.com/search?term=" + encodeURIComponent(term) +
      "&media=music&entity=song&limit=24&callback=" + cb;
    document.head.appendChild(script);
  });
}

async function searchCatalogue(term) {
  let data;
  try {
    data = await itunesFetch(term, "KE");
    if (!data.results || data.results.length === 0) {
      data = await itunesFetch(term, "");
    }
  } catch (fetchError) {
    data = await itunesJsonp(term);
  }
  return (data.results || [])
    .filter((item) => item.previewUrl)
    .map(mapCatalogItem);
}

async function searchCatalogueMulti(terms) {
  // Try each term in order, merging unique previews, until we have a
  // healthy list. Remix terms can be sparse in some storefronts.
  const seen = new Set();
  const merged = [];
  let lastError = null;
  for (const term of terms) {
    try {
      const results = await searchCatalogue(term);
      results.forEach((track) => {
        if (!seen.has(track.id)) {
          seen.add(track.id);
          merged.push(track);
        }
      });
    } catch (error) {
      lastError = error;
    }
    if (merged.length >= 12) break;
  }
  if (merged.length === 0 && lastError) throw lastError;
  return merged.slice(0, 24);
}

async function runSearch(term, target, fallbackTerms, label) {
  const isHome = target === "home";
  const statusEl = isHome ? els.homeStatus : els.searchStatus;
  const listEl = isHome ? els.homeResults : els.searchResults;
  const shown = label || term;
  statusEl.textContent = "Searching for “" + shown + "”…";
  listEl.innerHTML = "";
  try {
    const results = fallbackTerms && fallbackTerms.length
      ? await searchCatalogueMulti([term].concat(fallbackTerms))
      : await searchCatalogue(term);
    if (isHome) catalogResults = results;
    else searchTracks = results;
    if (results.length === 0) {
      statusEl.textContent = "No previews found for “" + shown + "”. Try another song or artist.";
      return results;
    }
    statusEl.textContent = results.length + " preview" + (results.length === 1 ? "" : "s") +
      " for “" + shown + "”. Tap ▶ to listen.";
    renderTracks(listEl, results);
    return results;
  } catch (error) {
    statusEl.textContent = "Search could not reach the music catalogue. Check your connection and try again. Your offline uploads still work in Downloads.";
    return [];
  }
}

const FULL_TARGETS = {
  home: () => [els.homeStatus, els.homeResults],
  search: () => [els.searchStatus, els.searchResults],
  browse: () => [els.browseStatus, els.browseResults],
  radio: () => [els.radioStatus, els.radioResults],
};

async function runFullSearch(term, target, fallbackTerms, label) {
  const [statusEl, listEl] = FULL_TARGETS[target]();
  const shown = label || term;
  statusEl.textContent = "Loading full songs for “" + shown + "”…";
  listEl.innerHTML = "";
  try {
    const results = fallbackTerms && fallbackTerms.length
      ? await searchFullSongsMulti([term].concat(fallbackTerms))
      : await searchFullSongs(term);
    if (results.length === 0) throw new Error("No full songs found");
    if (target === "home") catalogResults = results;
    if (target === "search") searchTracks = results;
    if (target === "browse") browseTracks = results;
    if (target === "radio") radioTracks = results;
    statusEl.textContent = results.length + " full song" +
      (results.length === 1 ? "" : "s") + " for “" + shown +
      "”. Tap ▶ — each one plays its whole length.";
    renderTracks(listEl, results);
    return results;
  } catch (error) {
    // Clear fallback: labelled catalogue previews, never a silent surprise.
    statusEl.textContent = "Full songs could not load for “" + shown +
      "”, so here are clearly labelled 30-second catalogue previews instead. " +
      "Check your connection and tap again for full songs.";
    try {
      const previews = await searchCatalogueMulti([term].concat(fallbackTerms || []));
      if (target === "home") catalogResults = previews;
      if (target === "search") searchTracks = previews;
      if (target === "browse") browseTracks = previews;
      if (target === "radio") radioTracks = previews;
      renderTracks(listEl, previews);
      return previews;
    } catch {
      statusEl.textContent = "Music could not load right now. Check your connection and try again. " +
        "Your offline uploads still work in Library → Downloads & Offline.";
      return [];
    }
  }
}

async function loadTrending(target) {
  const [statusEl, listEl] = FULL_TARGETS[target]();
  statusEl.textContent = "Loading trending full songs…";
  try {
    const results = (await trendingFullSongs()).slice(0, 24);
    if (results.length === 0) throw new Error("empty");
    if (target === "home") catalogResults = results;
    if (target === "browse") browseTracks = results;
    statusEl.textContent = results.length + " trending full songs. Tap ▶ — each one plays its whole length.";
    renderTracks(listEl, results);
    return results;
  } catch {
    return runFullSearch("afrobeats", target, ["amapiano", "drill remix"], "Trending");
  }
}

/* ---------- Rendering ---------- */
function trackRow(track, context) {
  const li = document.createElement("li");
  li.className = "track";
  const cur = currentTrack();
  if (cur && trackKey(cur) === trackKey(track)) li.classList.add("is-current");

  const isUpload = track.kind === "upload";
  const isFull = track.kind === "audius";
  const badge = isUpload
    ? '<span class="badge offline">Offline • Full song</span>'
    : isFull
      ? '<span class="badge full">Full song' +
        (track.duration ? " • " + formatTime(track.duration) : "") + "</span>"
      : '<span class="badge">Preview • 0:30</span>';
  const sub = isUpload
    ? escapeHtml(track.artist) + (track.size ? " • " + formatSize(track.size) : "")
    : escapeHtml(track.artist) + (track.album ? " • " + escapeHtml(track.album) : "");

  li.innerHTML =
    '<img class="track-art" alt="" width="54" height="54" loading="lazy" src="' +
      escapeHtml(track.artwork || "icon.svg") + '">' +
    '<div class="track-meta">' +
      '<p class="track-title">' + escapeHtml(track.title) + "</p>" +
      '<p class="track-artist">' + sub + "</p>" + badge +
    "</div>" +
    '<div class="track-actions"></div>';

  const actions = li.querySelector(".track-actions");
  const addBtn = (label, aria, handler, pressed) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = label.length > 2 ? "small-btn" : "icon-btn";
    b.textContent = label;
    b.setAttribute("aria-label", aria);
    if (pressed !== undefined) b.setAttribute("aria-pressed", String(pressed));
    b.addEventListener("click", handler);
    actions.appendChild(b);
    return b;
  };

  addBtn("▶", "Play " + track.title, () => playFromList(track, context));
  addBtn(isFavourite(track) ? "♥" : "♡",
    (isFavourite(track) ? "Remove from favourites: " : "Add to favourites: ") + track.title,
    () => toggleFavourite(track), isFavourite(track));
  addBtn("+Queue", "Add to queue: " + track.title, () => {
    queue.push(track);
    renderQueue();
    announceQueue(track.title + " added to queue.");
  });
  addBtn("+List", "Add to playlist: " + track.title, () => openPlaylistDialog(track));

  if (isFull && track.duration) {
    const dur = document.createElement("span");
    dur.className = "track-duration";
    dur.textContent = formatTime(track.duration);
    actions.appendChild(dur);
  }
  if (!isUpload && !isFull && track.appleUrl) {
    const a = document.createElement("a");
    a.href = track.appleUrl;
    a.target = "_blank";
    a.rel = "noopener noreferrer";
    a.textContent = "Full song ↗";
    a.setAttribute("aria-label", "Open full song on Apple Music: " + track.title);
    actions.appendChild(a);
  }
  if (isUpload) {
    addBtn("↓", "Download your file: " + track.title, () => downloadUpload(track));
    addBtn("🗑", "Delete upload: " + track.title, () => deleteUpload(track));
  }
  if (context && context.playlistId) {
    addBtn("✕", "Remove from playlist: " + track.title, () => {
      const pl = playlists.find((p) => p.id === context.playlistId);
      if (pl) {
        pl.tracks = pl.tracks.filter((t) => trackKey(t) !== trackKey(track));
        savePlaylists();
        renderLibrary();
      }
    });
  }
  return li;
}

function renderTracks(listEl, tracks, context) {
  listEl.innerHTML = "";
  const ctx = Object.assign({}, context || {});
  if (!ctx.tracks) ctx.tracks = tracks;
  tracks.forEach((track, index) => {
    const row = trackRow(track, ctx);
    if (listEl.classList.contains("numbered")) {
      const num = document.createElement("span");
      num.className = "track-number";
      num.textContent = String(index + 1);
      row.insertBefore(num, row.firstChild);
    }
    listEl.appendChild(row);
  });
}

function renderRecentlyPlayed() {
  els.recentList.innerHTML = "";
  if (!recentlyPlayed.length) {
    els.recentStatus.textContent = "Songs you play will appear here.";
    return;
  }
  els.recentStatus.textContent = "";
  recentlyPlayed.slice(0, 6).forEach((track) => {
    const card = document.createElement("button");
    card.type = "button";
    card.className = "recent-card";
    card.setAttribute("aria-label", "Play " + track.title + " by " + track.artist);
    card.innerHTML =
      '<img alt="" width="120" height="120" loading="lazy" src="' +
        escapeHtml(track.artwork || "icon.svg") + '">' +
      '<span class="recent-title">' + escapeHtml(track.title) + "</span>" +
      '<span class="recent-artist">' + escapeHtml(track.artist) +
        (track.duration ? " • " + formatTime(track.duration) : "") + "</span>";
    card.addEventListener("click", () => {
      queue = recentlyPlayed.slice();
      playAt(queue.findIndex((t) => trackKey(t) === trackKey(track)));
    });
    els.recentList.appendChild(card);
  });
}

function rememberPlayed(track) {
  recentlyPlayed = [track].concat(
    recentlyPlayed.filter((t) => trackKey(t) !== trackKey(track))).slice(0, 12);
  try {
    localStorage.setItem("almeer-recently-played", JSON.stringify(recentlyPlayed));
  } catch { /* storage full/unavailable */ }
  renderRecentlyPlayed();
}

function announceQueue(message) {
  els.searchStatus.textContent = message;
}

function renderLibrary() {
  if (favourites.length === 0) {
    els.favouritesStatus.textContent = "No favourites yet. Tap ♡ on any song to save it here.";
    els.favouritesList.innerHTML = "";
  } else {
    els.favouritesStatus.textContent = "";
    renderTracks(els.favouritesList, favourites);
  }

  els.playlists.innerHTML = "";
  if (playlists.length === 0) {
    const p = document.createElement("p");
    p.className = "status";
    p.textContent = "No playlists yet. Create one above, then use +List on any song.";
    els.playlists.appendChild(p);
    return;
  }
  playlists.forEach((pl) => {
    const block = document.createElement("div");
    block.className = "playlist-block";
    const head = document.createElement("div");
    head.className = "playlist-head";
    const h = document.createElement("h3");
    h.textContent = pl.name + " (" + pl.tracks.length + ")";
    head.appendChild(h);
    const playAll = document.createElement("button");
    playAll.type = "button";
    playAll.className = "small-btn";
    playAll.textContent = "▶ Play all";
    playAll.disabled = pl.tracks.length === 0;
    playAll.addEventListener("click", () => {
      queue = pl.tracks.slice();
      playAt(0);
    });
    head.appendChild(playAll);
    const del = document.createElement("button");
    del.type = "button";
    del.className = "text-btn";
    del.textContent = "Delete";
    del.setAttribute("aria-label", "Delete playlist " + pl.name);
    del.addEventListener("click", () => {
      playlists = playlists.filter((p) => p.id !== pl.id);
      savePlaylists();
      renderLibrary();
    });
    head.appendChild(del);
    block.appendChild(head);
    const ul = document.createElement("ul");
    ul.className = "track-list";
    if (pl.tracks.length === 0) {
      const p = document.createElement("p");
      p.className = "status";
      p.textContent = "Empty playlist — add songs with +List.";
      block.appendChild(p);
    } else {
      renderTracks(ul, pl.tracks, { playlistId: pl.id });
      block.appendChild(ul);
    }
    els.playlists.appendChild(block);
  });
}

function renderUploads() {
  if (uploads.length === 0) {
    els.uploadsList.innerHTML = "";
    const li = document.createElement("li");
    li.className = "status";
    li.textContent = "No offline songs yet. Upload audio files above and they will live here.";
    els.uploadsList.appendChild(li);
    return;
  }
  renderTracks(els.uploadsList, uploads);
}

function renderQueue() {
  els.queueList.innerHTML = "";
  if (queue.length === 0) {
    const li = document.createElement("li");
    li.className = "status";
    li.textContent = "Queue is empty. Use +Queue on any song.";
    els.queueList.appendChild(li);
    return;
  }
  queue.forEach((track, index) => {
    const li = trackRow(track, {});
    if (index === queueIndex) li.classList.add("is-current");
    li.addEventListener("dblclick", () => playAt(index));
    els.queueList.appendChild(li);
  });
}

function refreshLists() {
  renderLibrary();
  renderUploads();
  renderQueue();
  if (catalogResults.length) renderTracks(els.homeResults, catalogResults);
  renderRecentlyPlayed();
  updatePlayerMeta();
}

/* ---------- Favourites & playlists ---------- */
function toggleFavourite(track) {
  if (isFavourite(track)) {
    favourites = favourites.filter((t) => trackKey(t) !== trackKey(track));
  } else {
    favourites.push(track);
  }
  saveFavourites();
  refreshLists();
}

function openPlaylistDialog(track) {
  pendingPlaylistTrack = track;
  els.dialogList.innerHTML = "";
  if (playlists.length === 0) {
    const p = document.createElement("p");
    p.className = "status";
    p.textContent = "Create a playlist in Library first, then add songs to it.";
    els.dialogList.appendChild(p);
  }
  playlists.forEach((pl) => {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = pl.name + " (" + pl.tracks.length + ")";
    b.addEventListener("click", () => {
      if (!pl.tracks.some((t) => trackKey(t) === trackKey(track))) {
        pl.tracks.push(track);
        savePlaylists();
      }
      els.dialog.close();
      renderLibrary();
    });
    els.dialogList.appendChild(b);
  });
  if (typeof els.dialog.showModal === "function") els.dialog.showModal();
  else els.dialog.setAttribute("open", "");
}

els.playlistForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const name = els.playlistName.value.trim();
  if (!name) return;
  playlists.push({ id: "pl-" + Date.now().toString(36), name, tracks: [] });
  els.playlistName.value = "";
  savePlaylists();
  renderLibrary();
});

/* ---------- Uploads ---------- */
async function loadUploads() {
  try {
    const records = await idbGetAll();
    uploads = (records || [])
      .map((r) => ({
        kind: "upload", id: r.id, title: r.title,
        artist: r.artist || "Your upload", size: r.size || 0,
        artwork: "", addedAt: r.addedAt || 0,
      }))
      .sort((a, b) => b.addedAt - a.addedAt);
  } catch {
    uploads = [];
    els.uploadStatus.textContent = "Offline storage is unavailable in this browser session.";
  }
  renderUploads();
}

els.uploadInput.addEventListener("change", async () => {
  const files = Array.from(els.uploadInput.files || []);
  if (files.length === 0) return;
  els.uploadStatus.textContent = "Saving " + files.length + " file(s) for offline playback…";
  let saved = 0;
  for (const file of files) {
    const id = "up-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 8);
    try {
      await idbPut({
        id,
        title: file.name.replace(/\.[^.]+$/, ""),
        artist: "Your upload",
        size: file.size,
        type: file.type,
        addedAt: Date.now(),
        blob: file,
      });
      saved += 1;
    } catch {
      /* keep going with the rest */
    }
  }
  els.uploadInput.value = "";
  await loadUploads();
  els.uploadStatus.textContent = saved === files.length
    ? saved + " song(s) saved. They now play offline from Downloads."
    : saved + " of " + files.length + " song(s) saved. Some files could not be stored (browser storage may be full).";
});

async function downloadUpload(track) {
  const url = await uploadObjectUrl(track.id);
  if (!url) {
    els.uploadStatus.textContent = "That file is no longer in offline storage.";
    return;
  }
  const record = await idbGet(track.id);
  const ext = record && record.type && record.type.includes("/")
    ? "." + record.type.split("/")[1].replace("mpeg", "mp3")
    : ".mp3";
  const a = document.createElement("a");
  a.href = url;
  a.download = track.title + ext;
  document.body.appendChild(a);
  a.click();
  a.remove();
}

async function deleteUpload(track) {
  await idbDelete(track.id);
  if (objectUrls.has(track.id)) {
    URL.revokeObjectURL(objectUrls.get(track.id));
    objectUrls.delete(track.id);
  }
  favourites = favourites.filter((t) => trackKey(t) !== trackKey(track));
  saveFavourites();
  recentlyPlayed = recentlyPlayed.filter((t) => trackKey(t) !== trackKey(track));
  try {
    localStorage.setItem("almeer-recently-played", JSON.stringify(recentlyPlayed));
  } catch { /* ignore */ }
  playlists.forEach((pl) => {
    pl.tracks = pl.tracks.filter((t) => trackKey(t) !== trackKey(track));
  });
  savePlaylists();
  await loadUploads();
  refreshLists();
}

/* ---------- Player ---------- */
function playFromList(track, context) {
  // Build a queue from the list the track came from when we can.
  let source = null;
  if (context && context.tracks && context.tracks.length) source = context.tracks;
  else if (track.kind === "upload") source = uploads;
  else if (catalogResults.some((t) => trackKey(t) === trackKey(track))) source = catalogResults;
  else if (searchTracks.some((t) => trackKey(t) === trackKey(track))) source = searchTracks;
  else if (browseTracks.some((t) => trackKey(t) === trackKey(track))) source = browseTracks;
  else if (radioTracks.some((t) => trackKey(t) === trackKey(track))) source = radioTracks;
  else if (favourites.some((t) => trackKey(t) === trackKey(track))) source = favourites;
  if (context && context.playlistId) {
    const pl = playlists.find((p) => p.id === context.playlistId);
    if (pl) source = pl.tracks;
  }
  if (source && source.length) {
    queue = source.slice();
    playAt(queue.findIndex((t) => trackKey(t) === trackKey(track)));
  } else {
    queue = [track];
    playAt(0);
  }
}

async function playAt(index) {
  if (index < 0 || index >= queue.length) return;
  queueIndex = index;
  const track = queue[queueIndex];
  let src = "";
  if (track.kind === "upload") {
    src = await uploadObjectUrl(track.id);
    if (!src) {
      els.playerArtist.textContent = "File missing from offline storage";
      return;
    }
  } else if (track.kind === "audius") {
    src = track.streamUrl;
  } else {
    src = track.previewUrl;
  }
  audio.src = src;
  els.timeCurrent.textContent = "0:00";
  els.timeTotal.textContent = track.duration ? formatTime(track.duration) : "0:00";
  rememberPlayed(track);
  updatePlayerMeta();
  renderQueue();
  applyLab();
  try {
    await audio.play();
  } catch {
    /* autoplay restrictions: user can press play */
  }
  updatePlayButton();
}

function updatePlayerMeta() {
  const track = currentTrack();
  if (!track) return;
  els.playerTitle.textContent = track.title;
  els.playerArtist.textContent = track.artist +
    (track.kind === "catalog" ? " • Preview"
      : track.kind === "audius" ? " • Full song" : " • Offline");
  els.playerArt.src = track.artwork || "icon.svg";
  els.playerArt.alt = track.album ? track.album + " artwork" : "";
  els.btnFavourite.textContent = isFavourite(track) ? "♥" : "♡";
  els.btnFavourite.setAttribute("aria-pressed", String(isFavourite(track)));
  document.title = "▶ " + track.title + " — ALMEER";
  updateLabNote();
}

function updatePlayButton() {
  const playing = !audio.paused && !audio.ended;
  els.btnPlay.textContent = playing ? "⏸" : "▶";
  els.btnPlay.setAttribute("aria-label", playing ? "Pause" : "Play");
  document.body.classList.toggle("is-playing", playing);
  if (!playing) document.title = "ALMEER — Every sound. Your world.";
}

els.btnPlay.addEventListener("click", async () => {
  if (!audio.src) {
    if (queue.length) playAt(0);
    else if (catalogResults.length) { queue = catalogResults.slice(); playAt(0); }
    return;
  }
  if (audio.paused) {
    try { await audio.play(); } catch { /* ignore */ }
  } else {
    audio.pause();
  }
  updatePlayButton();
});

function nextIndex(auto) {
  if (queue.length === 0) return -1;
  if (auto && repeatMode === "one") return queueIndex;
  if (shuffle && queue.length > 1) {
    let n = queueIndex;
    while (n === queueIndex) n = Math.floor(Math.random() * queue.length);
    return n;
  }
  const n = queueIndex + 1;
  if (n >= queue.length) return repeatMode === "all" || !auto ? 0 : -1;
  return n;
}

els.btnNext.addEventListener("click", () => {
  const n = nextIndex(false);
  if (n >= 0) playAt(n);
});
els.btnPrev.addEventListener("click", () => {
  if (audio.currentTime > 3) { audio.currentTime = 0; return; }
  if (queue.length === 0) return;
  playAt((queueIndex - 1 + queue.length) % queue.length);
});
els.btnShuffle.addEventListener("click", () => {
  shuffle = !shuffle;
  els.btnShuffle.setAttribute("aria-pressed", String(shuffle));
});
els.btnRepeat.addEventListener("click", () => {
  repeatMode = repeatMode === "off" ? "all" : repeatMode === "all" ? "one" : "off";
  els.btnRepeat.textContent = repeatMode === "one" ? "↻¹" : "↻";
  els.btnRepeat.setAttribute("aria-label", "Repeat: " + repeatMode);
  els.btnRepeat.setAttribute("aria-pressed", String(repeatMode !== "off"));
});
els.btnFavourite.addEventListener("click", () => {
  const track = currentTrack();
  if (track) toggleFavourite(track);
});
els.btnQueue.addEventListener("click", () => {
  const open = els.queuePanel.hidden;
  els.queuePanel.hidden = !open;
  if (open) {
    els.labPanel.hidden = true;
    els.btnLab.setAttribute("aria-expanded", "false");
  }
  els.btnQueue.setAttribute("aria-expanded", String(open));
  if (open) renderQueue();
});
$("#queue-clear").addEventListener("click", () => {
  queue = [];
  queueIndex = -1;
  renderQueue();
});

audio.addEventListener("play", updatePlayButton);
audio.addEventListener("pause", updatePlayButton);
audio.addEventListener("ended", () => {
  const n = nextIndex(true);
  if (n >= 0) playAt(n);
  else updatePlayButton();
});
audio.addEventListener("loadedmetadata", () => {
  els.timeTotal.textContent = formatTime(audio.duration);
});
audio.addEventListener("timeupdate", () => {
  els.timeCurrent.textContent = formatTime(audio.currentTime);
  if (Number.isFinite(audio.duration) && audio.duration > 0) {
    els.seek.value = String((audio.currentTime / audio.duration) * 100);
  }
});
els.seek.addEventListener("input", () => {
  if (Number.isFinite(audio.duration) && audio.duration > 0) {
    audio.currentTime = (Number(els.seek.value) / 100) * audio.duration;
  }
});
els.volume.addEventListener("input", () => {
  audio.volume = Number(els.volume.value);
});
audio.volume = Number(els.volume.value);

/* ---------- Web Audio graph + ALMEER Remix Lab ----------
   Audius streams and iTunes previews both send CORS headers
   (Access-Control-Allow-Origin: *), verified 26 Dec 2026, so routing
   them through Web Audio does not silence them. The graph is created
   when a full song (Audius stream or uploaded blob) plays. Remix Lab
   speed + reverb apply to full songs; catalogue previews run dry at
   normal speed. */
let audioCtx = null;
let analyser = null;
let sourceNode = null;
let dryGain = null;
let wetGain = null;
let convolver = null;

const LAB_PRESETS = {
  normal: { speed: 1.0, reverb: 0 },
  slowed: { speed: 0.82, reverb: 0 },
  "slowed-reverb": { speed: 0.82, reverb: 0.45 },
  dreamy: { speed: 0.75, reverb: 0.75 },
  "sped-up": { speed: 1.1, reverb: 0.15 },
};
let labSettings = Object.assign(
  { speed: 0.82, reverb: 0.45, preset: "slowed-reverb" },
  loadJSON("almeer-remix-lab", {})
);
labSettings.speed = Math.min(1.1, Math.max(0.7, Number(labSettings.speed) || 0.82));
labSettings.reverb = Math.min(1, Math.max(0, Number(labSettings.reverb) || 0));

function saveLabSettings() {
  localStorage.setItem("almeer-remix-lab", JSON.stringify(labSettings));
}

function makeImpulseResponse(ctx, seconds, decay) {
  const rate = ctx.sampleRate;
  const length = Math.floor(rate * seconds);
  const buffer = ctx.createBuffer(2, length, rate);
  for (let channel = 0; channel < 2; channel += 1) {
    const data = buffer.getChannelData(channel);
    for (let i = 0; i < length; i += 1) {
      data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / length, decay);
    }
  }
  return buffer;
}

function ensureAudioGraph() {
  if (audioCtx || !window.AudioContext) return Boolean(audioCtx);
  try {
    audioCtx = new AudioContext();
    sourceNode = audioCtx.createMediaElementSource(audio);
    analyser = audioCtx.createAnalyser();
    analyser.fftSize = 128;
    dryGain = audioCtx.createGain();
    wetGain = audioCtx.createGain();
    convolver = audioCtx.createConvolver();
    convolver.buffer = makeImpulseResponse(audioCtx, 2.8, 2.4);
    sourceNode.connect(analyser);
    analyser.connect(dryGain);
    dryGain.connect(audioCtx.destination);
    analyser.connect(convolver);
    convolver.connect(wetGain);
    wetGain.connect(audioCtx.destination);
    return true;
  } catch {
    audioCtx = null;
    analyser = null;
    return false;
  }
}

function setPreservesPitch(value) {
  // Pitch should drop/rise with speed, like real slowed/sped-up versions.
  try { audio.preservesPitch = value; } catch { /* unsupported */ }
  try { audio.webkitPreservesPitch = value; } catch { /* unsupported */ }
  try { audio.mozPreservesPitch = value; } catch { /* unsupported */ }
}

function isFullTrack(track) {
  return Boolean(track && (track.kind === "upload" || track.kind === "audius"));
}

function applyLab() {
  const track = currentTrack();
  const isFull = isFullTrack(track);
  // Speed + reverb apply to full songs; previews always play normally.
  setPreservesPitch(false);
  audio.playbackRate = isFull ? labSettings.speed : 1;
  if (audioCtx && dryGain && wetGain) {
    const wet = isFull ? labSettings.reverb * 0.9 : 0;
    const dry = isFull ? 1 - labSettings.reverb * 0.35 : 1;
    const now = audioCtx.currentTime;
    dryGain.gain.setTargetAtTime(dry, now, 0.05);
    wetGain.gain.setTargetAtTime(wet, now, 0.05);
  }
  updateLabNote();
}

function updateLabNote() {
  if (!els.labNote) return;
  const track = currentTrack();
  if (track && track.kind === "catalog") {
    els.labNote.textContent =
      "A 30-second catalogue preview is playing, so Remix Lab is paused for it. " +
      "Remix Lab works on full songs — play one from Listen Now or your uploads to slow it down with reverb.";
  } else if (isFullTrack(track)) {
    els.labNote.textContent =
      "Now remixing “" + track.title + "” live at " +
      labSettings.speed.toFixed(2) + "× with " +
      Math.round(labSettings.reverb * 100) + "% reverb. Full song" +
      (track.kind === "upload" ? ", offline." : ".");
  } else {
    els.labNote.textContent =
      "Remix Lab turns full songs into slowed + reverb versions, live — " +
      "streamed full songs and your uploads. Play a full song, then shape it here.";
  }
}

function renderLab() {
  els.labSpeed.value = String(labSettings.speed);
  els.labReverb.value = String(labSettings.reverb);
  els.labSpeedValue.textContent = labSettings.speed.toFixed(2) + "×";
  els.labReverbValue.textContent = Math.round(labSettings.reverb * 100) + "%";
  $$(".lab-preset").forEach((btn) => {
    btn.classList.toggle("is-active", btn.dataset.preset === labSettings.preset);
    btn.setAttribute("aria-pressed", String(btn.dataset.preset === labSettings.preset));
  });
  updateLabNote();
}

function setLab(speed, reverb, preset) {
  labSettings = {
    speed: Math.min(1.1, Math.max(0.7, speed)),
    reverb: Math.min(1, Math.max(0, reverb)),
    preset: preset || "custom",
  };
  saveLabSettings();
  renderLab();
  const track = currentTrack();
  if (isFullTrack(track)) {
    ensureAudioGraph();
    if (audioCtx && audioCtx.state === "suspended") audioCtx.resume();
  }
  applyLab();
}

els.labSpeed.addEventListener("input", () => {
  setLab(Number(els.labSpeed.value), labSettings.reverb, "custom");
});
els.labReverb.addEventListener("input", () => {
  setLab(labSettings.speed, Number(els.labReverb.value), "custom");
});
$$(".lab-preset").forEach((btn) => {
  btn.addEventListener("click", () => {
    const preset = LAB_PRESETS[btn.dataset.preset];
    if (preset) setLab(preset.speed, preset.reverb, btn.dataset.preset);
  });
});
els.btnLab.addEventListener("click", () => {
  const open = els.labPanel.hidden;
  els.labPanel.hidden = !open;
  els.btnLab.setAttribute("aria-expanded", String(open));
  if (open) {
    els.queuePanel.hidden = true;
    els.btnQueue.setAttribute("aria-expanded", "false");
    renderLab();
  }
});

audio.addEventListener("play", () => {
  const track = currentTrack();
  if (isFullTrack(track)) {
    ensureAudioGraph();
    if (audioCtx && audioCtx.state === "suspended") audioCtx.resume();
  }
  applyLab();
});

/* ---------- Visualiser ----------
   Real analyser for same-origin/blob audio where the browser allows it;
   animated bars as a graceful fallback (e.g. cross-origin previews). */
(function visualiser() {
  const canvas = els.visualiser;
  const ctx = canvas.getContext("2d");
  // Uses the shared Remix Lab graph (analyser) for uploaded files;
  // catalogue previews get animated bars instead.

  const bars = 36;
  let phase = 0;
  function draw() {
    requestAnimationFrame(draw);
    const { width, height } = canvas;
    ctx.clearRect(0, 0, width, height);
    const playing = !audio.paused && !audio.ended;
    const grad = ctx.createLinearGradient(0, 0, width, 0);
    grad.addColorStop(0, "#00e5ff");
    grad.addColorStop(0.55, "#536dfe");
    grad.addColorStop(1, "#d500f9");
    ctx.fillStyle = grad;

    let values = null;
    const track = currentTrack();
    if (analyser && isFullTrack(track) && playing) {
      const data = new Uint8Array(analyser.frequencyBinCount);
      analyser.getByteFrequencyData(data);
      values = Array.from({ length: bars }, (_, i) =>
        data[Math.floor((i / bars) * data.length)] / 255);
    }
    phase += playing ? 0.12 : 0.015;
    const barW = width / bars;
    for (let i = 0; i < bars; i += 1) {
      const v = values
        ? values[i]
        : playing
          ? 0.25 + 0.65 * Math.abs(Math.sin(phase + i * 0.55) * Math.cos(phase * 0.7 + i * 0.23))
          : 0.12 + 0.05 * Math.sin(phase + i * 0.4);
      const h = Math.max(3, v * height);
      if (typeof ctx.roundRect === "function") {
        ctx.beginPath();
        ctx.roundRect(i * barW + 2, height - h, barW - 4, h, 3);
        ctx.fill();
      } else {
        ctx.fillRect(i * barW + 2, height - h, barW - 4, h);
      }
    }
  }
  draw();
})();

/* ---------- Navigation, search, genres, mixes ---------- */
function showView(name) {
  $$(".view").forEach((v) => v.classList.toggle("is-active", v.id === "view-" + name));
  $$(".nav-btn").forEach((b) => {
    const active = b.dataset.view === name ||
      (name === "downloads" && b.dataset.view === "library");
    b.classList.toggle("is-active", active);
    if (active) b.setAttribute("aria-current", "page");
    else b.removeAttribute("aria-current");
  });
  window.scrollTo({ top: 0, behavior: "smooth" });
}
$$(".nav-btn").forEach((b) => b.addEventListener("click", () => showView(b.dataset.view)));
$$("[data-goto]").forEach((b) =>
  b.addEventListener("click", () => showView(b.dataset.goto)));

function setSearchMode(mode) {
  searchMode = mode;
  const full = mode === "full";
  els.tabFull.classList.toggle("is-active", full);
  els.tabPreviews.classList.toggle("is-active", !full);
  els.tabFull.setAttribute("aria-pressed", String(full));
  els.tabPreviews.setAttribute("aria-pressed", String(!full));
}
els.tabFull.addEventListener("click", () => {
  setSearchMode("full");
  if (lastSearchTerm) runFullSearch(lastSearchTerm, "search");
});
els.tabPreviews.addEventListener("click", () => {
  setSearchMode("previews");
  if (lastSearchTerm) {
    els.searchStatus.textContent =
      "Catalogue Previews: 30-second Apple catalogue clips. Full songs are on the Full Songs tab.";
    runSearch(lastSearchTerm, "search");
  }
});

els.searchForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const term = els.searchInput.value.trim();
  if (!term) return;
  lastSearchTerm = term;
  showView("search");
  if (searchMode === "full") runFullSearch(term, "search");
  else runSearch(term, "search");
});

const genreTerms = {
  All: "afrobeats",
  Afrobeats: "afrobeats",
  Amapiano: "amapiano",
  Arbantone: "arbantone",
  "Bongo Flava": "bongo flava",
  "Kenyan Gospel": "gospel",
  "Hip Hop": "hip hop",
  "R&B": "rnb love songs",
  Reggae: "reggae",
  Dancehall: "dancehall",
  Phonk: "phonk",
  Funk: "funk remix",
  Drill: "drill remix",
  Pop: "pop",
  Rock: "rock",
  Jazz: "jazz",
  Classical: "classical piano",
  Country: "country",
  Latin: "latin",
  "K-Pop": "k-pop",
  EDM: "edm",
};
const genreFallbacks = {
  Arbantone: ["gengetone", "afrobeats"],
  "Bongo Flava": ["bongo", "afrobeats"],
  "Kenyan Gospel": ["gospel worship", "worship"],
  "K-Pop": ["kpop", "pop"],
  Classical: ["piano", "orchestra"],
};
$$(".chip").forEach((chip) => {
  chip.addEventListener("click", () => {
    $$(".chip").forEach((c) =>
      c.classList.toggle("is-active", c.dataset.genre === chip.dataset.genre));
    const term = genreTerms[chip.dataset.genre] || chip.dataset.genre;
    const fallbacks = genreFallbacks[chip.dataset.genre] || [];
    const inSearch = Boolean(chip.closest("#view-search"));
    if (inSearch && searchMode === "previews") {
      lastSearchTerm = term;
      runSearch(term, "search");
      return;
    }
    if (inSearch) {
      lastSearchTerm = term;
      runFullSearch(term, "search", fallbacks, chip.dataset.genre);
      return;
    }
    els.browseTitle.textContent = chip.dataset.genre === "All"
      ? "Trending Full Songs"
      : chip.dataset.genre + " — Full Songs";
    if (chip.dataset.genre === "All") loadTrending("browse");
    else runFullSearch(term, "browse", fallbacks, chip.dataset.genre);
  });
});

$$(".mix-card").forEach((card) => {
  card.addEventListener("click", () => {
    showView("radio");
    els.radioTitle.textContent = card.querySelector(".mix-title").textContent + " Radio";
    runFullSearch(card.dataset.mix, "radio", [], card.querySelector(".mix-title").textContent);
  });
});

$$(".mood-tile").forEach((card) => {
  card.addEventListener("click", async () => {
    const name = card.querySelector("span").textContent;
    els.radioTitle.textContent = name + " Radio";
    const results = await runFullSearch(card.dataset.mix, "radio",
      ["slowed reverb", "afrobeats"], name);
    if (results.length) {
      queue = results.slice();
      playAt(0);
    }
  });
});

/* ---------- Remix Collections & Daily Remix Pick ---------- */
const COLLECTIONS = {
  funk: {
    title: "Funk Remix — Full Songs",
    terms: ["funk remix", "brazilian funk", "phonk funk", "funk"],
  },
  drill: {
    title: "Drill Remix — Full Songs",
    terms: ["drill remix", "uk drill", "drill"],
  },
  "slowed-drill": {
    title: "Slowed Drill — Full Songs",
    terms: ["slowed reverb drill", "drill slowed reverb", "slowed drill", "drill remix"],
  },
  emotional: {
    title: "Emotional Slowed — Full Songs",
    terms: ["emotional slowed reverb", "sad slowed reverb", "slowed reverb emotional", "slowed reverb"],
  },
};

$$(".collection-card").forEach((card) => {
  card.addEventListener("click", async () => {
    const collection = COLLECTIONS[card.dataset.collection];
    if (!collection) return;
    showView("home");
    els.homeTitle.textContent = collection.title;
    els.homeNote.textContent = "Full songs";
    els.searchInput.value = collection.terms[0];
    const results = await runFullSearch(
      collection.terms[0], "home", collection.terms.slice(1),
      collection.title.replace(" — Full Songs", ""));
    if (results.length) {
      els.homeResults.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  });
});

const DAILY_PICKS = [
  { title: "Funk Remix Friday Energy", terms: ["funk remix", "brazilian funk"] },
  { title: "Slowed Drill Nights", terms: ["slowed reverb drill", "drill slowed"] },
  { title: "Emotional Slowed + Reverb", terms: ["sad slowed reverb", "slowed reverb"] },
  { title: "Drill Remix Heat", terms: ["drill remix", "uk drill"] },
  { title: "Phonk Funk Drive", terms: ["phonk funk", "phonk"] },
  { title: "Kenya Vibes Remix", terms: ["afrobeats remix", "amapiano"] },
  { title: "Dreamy Slowed Songs", terms: ["slowed reverb", "dreamy slowed"] },
];
function todaysPick() {
  const now = new Date();
  const dayNumber = Math.floor(
    Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) / 86400000);
  return DAILY_PICKS[dayNumber % DAILY_PICKS.length];
}
const dailyPick = todaysPick();
els.dailyPickTitle.textContent = dailyPick.title;
els.dailyPickSub.textContent = "Tap for today’s “" + dailyPick.terms[0] + "” full songs";
els.dailyPick.addEventListener("click", async () => {
  showView("home");
  els.homeTitle.textContent = dailyPick.title;
  els.homeNote.textContent = "Full songs";
  els.searchInput.value = dailyPick.terms[0];
  const results = await runFullSearch(
    dailyPick.terms[0], "home", dailyPick.terms.slice(1), dailyPick.title);
  if (results.length) {
    els.homeResults.scrollIntoView({ behavior: "smooth", block: "start" });
  }
});

$("#hero-play").addEventListener("click", async () => {
  if (catalogResults.length === 0) {
    await loadTrending("home");
  }
  if (catalogResults.length) {
    queue = catalogResults.slice();
    playAt(0);
  }
});

/* ---------- Init ---------- */
renderLab();
renderLibrary();
renderQueue();
renderRecentlyPlayed();
loadUploads();
loadTrending("home");
loadTrending("browse");

if ("serviceWorker" in navigator &&
    (location.protocol === "https:" || location.hostname === "localhost" ||
     location.hostname === "127.0.0.1")) {
  navigator.serviceWorker.register("sw.js").catch(() => {
    /* offline app-shell caching is optional */
  });
}
