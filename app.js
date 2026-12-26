"use strict";

/* ALMEER — dependency-free music app.
   Catalogue: public iTunes Search API previews (labelled, not downloadable).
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
};

/* ---------- State ---------- */
let catalogResults = [];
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

async function runSearch(term, target) {
  const isHome = target === "home";
  const statusEl = isHome ? els.homeStatus : els.searchStatus;
  const listEl = isHome ? els.homeResults : els.searchResults;
  statusEl.textContent = "Searching for “" + term + "”…";
  listEl.innerHTML = "";
  try {
    const results = await searchCatalogue(term);
    if (isHome) catalogResults = results;
    if (results.length === 0) {
      statusEl.textContent = "No previews found for “" + term + "”. Try another song or artist.";
      return results;
    }
    statusEl.textContent = results.length + " preview" + (results.length === 1 ? "" : "s") +
      " for “" + term + "”. Tap ▶ to listen.";
    renderTracks(listEl, results);
    return results;
  } catch (error) {
    statusEl.textContent = "Search could not reach the music catalogue. Check your connection and try again. Your offline uploads still work in Downloads.";
    return [];
  }
}

/* ---------- Rendering ---------- */
function trackRow(track, context) {
  const li = document.createElement("li");
  li.className = "track";
  const cur = currentTrack();
  if (cur && trackKey(cur) === trackKey(track)) li.classList.add("is-current");

  const isUpload = track.kind === "upload";
  const badge = isUpload
    ? '<span class="badge offline">Offline • Full song</span>'
    : '<span class="badge">Preview</span>';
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

  if (!isUpload && track.appleUrl) {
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
  tracks.forEach((track) => listEl.appendChild(trackRow(track, context || {})));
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
  if (track.kind === "upload") source = uploads;
  else if (catalogResults.some((t) => trackKey(t) === trackKey(track))) source = catalogResults;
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
  } else {
    src = track.previewUrl;
  }
  audio.src = src;
  updatePlayerMeta();
  renderQueue();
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
    (track.kind === "catalog" ? " • Preview" : " • Offline");
  els.playerArt.src = track.artwork || "icon.svg";
  els.playerArt.alt = track.album ? track.album + " artwork" : "";
  els.btnFavourite.textContent = isFavourite(track) ? "♥" : "♡";
  els.btnFavourite.setAttribute("aria-pressed", String(isFavourite(track)));
  document.title = "▶ " + track.title + " — ALMEER";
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

/* ---------- Visualiser ----------
   Real analyser for same-origin/blob audio where the browser allows it;
   animated bars as a graceful fallback (e.g. cross-origin previews). */
(function visualiser() {
  const canvas = els.visualiser;
  const ctx = canvas.getContext("2d");
  let analyser = null;
  let audioCtx = null;
  let sourceNode = null;

  function ensureAnalyser() {
    if (analyser || !window.AudioContext) return;
    try {
      audioCtx = new AudioContext();
      sourceNode = audioCtx.createMediaElementSource(audio);
      analyser = audioCtx.createAnalyser();
      analyser.fftSize = 128;
      sourceNode.connect(analyser);
      analyser.connect(audioCtx.destination);
    } catch {
      analyser = null; // fall back to animated bars
    }
  }
  audio.addEventListener("play", () => {
    // Only route through Web Audio for uploaded (blob) files; routing
    // cross-origin previews can silence them in some browsers.
    const track = currentTrack();
    if (track && track.kind === "upload") {
      ensureAnalyser();
      if (audioCtx && audioCtx.state === "suspended") audioCtx.resume();
    }
  });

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
    if (analyser && track && track.kind === "upload" && playing) {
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
    const active = b.dataset.view === name;
    b.classList.toggle("is-active", active);
    if (active) b.setAttribute("aria-current", "page");
    else b.removeAttribute("aria-current");
  });
  window.scrollTo({ top: 0, behavior: "smooth" });
}
$$(".nav-btn").forEach((b) => b.addEventListener("click", () => showView(b.dataset.view)));

els.searchForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const term = els.searchInput.value.trim();
  if (!term) return;
  showView("search");
  runSearch(term, "search");
});

const genreTerms = {
  All: "Kenya hits",
  Afrobeats: "Afrobeats",
  Amapiano: "Amapiano",
  "Bongo Flava": "Bongo Flava",
  "Kenyan Gospel": "Kenyan gospel",
  Arbantone: "Arbantone",
  "R&B": "R&B",
  "Hip Hop": "Hip Hop",
  Reggae: "Reggae",
};
$$(".chip").forEach((chip) => {
  chip.addEventListener("click", () => {
    $$(".chip").forEach((c) =>
      c.classList.toggle("is-active", c.dataset.genre === chip.dataset.genre));
    const term = genreTerms[chip.dataset.genre] || chip.dataset.genre;
    els.homeTitle.textContent = chip.dataset.genre === "All"
      ? "Trending previews"
      : chip.dataset.genre + " previews";
    runSearch(term, "home");
  });
});

$$(".mix-card").forEach((card) => {
  card.addEventListener("click", () => {
    showView("search");
    els.searchInput.value = card.dataset.mix;
    runSearch(card.dataset.mix, "search");
  });
});

$("#hero-play").addEventListener("click", async () => {
  if (catalogResults.length === 0) {
    await runSearch("Kenya hits", "home");
  }
  if (catalogResults.length) {
    queue = catalogResults.slice();
    playAt(0);
  }
});

/* ---------- Init ---------- */
renderLibrary();
renderQueue();
loadUploads();
runSearch("Kenya hits", "home");

if ("serviceWorker" in navigator &&
    (location.protocol === "https:" || location.hostname === "localhost" ||
     location.hostname === "127.0.0.1")) {
  navigator.serviceWorker.register("sw.js").catch(() => {
    /* offline app-shell caching is optional */
  });
}
