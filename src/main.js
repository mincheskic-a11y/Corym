import "./styles.css";
import { micErrorMessage, startRecorder } from "./audio.js";
import { clearHistory, loadHistory, saveHistory } from "./history.js";
import {
  DEFAULT_PLACE,
  combineResults,
  identifyPhoto,
  identifySound,
  thumbnailFromBlob,
} from "./identify.js";
import { enrichSpecies, placeholderArt } from "./species.js";

const state = {
  view: "home",
  mode: "sound",
  place: { ...DEFAULT_PLACE },
  busy: false,
  status: "",
  error: "",
  level: 0,
  recording: false,
  recorder: null,
  recordTimer: null,
  recordSeconds: 0,
  soundFile: null,
  photoFile: null,
  photoPreview: "",
  results: [],
  history: loadHistory(),
};

const app = document.querySelector("#app");

function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, (ch) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  }[ch]));
}

function pct(score) {
  return `${Math.round(Math.max(0, Math.min(1, score || 0)) * 100)}%`;
}

function setStatus(status) {
  state.status = status;
  const node = document.querySelector("[data-status]");
  if (node) node.textContent = status;
}

function render() {
  app.innerHTML = `
    <header class="topbar">
      <div class="brand">
        <img src="/favicon.svg" alt="" />
        <div>
          <h1>Perch</h1>
          <p>Birds by song and sight</p>
        </div>
      </div>
      <button class="place" data-action="locate" title="Use your location">${esc(shortPlace(state.place.name))}</button>
    </header>
    ${state.view === "home" ? homeView() : ""}
    ${state.view === "listen" ? listenView() : ""}
    ${state.view === "look" ? lookView() : ""}
    ${state.view === "both" ? bothView() : ""}
    ${state.view === "results" ? resultsView() : ""}
    ${state.view === "history" ? historyView() : ""}
    <nav class="nav">
      <button class="${state.view !== "history" ? "active" : ""}" data-action="home">Identify</button>
      <button class="${state.view === "history" ? "active" : ""}" data-action="history">History</button>
    </nav>
  `;
}

function shortPlace(name) {
  return name.length > 22 ? `${name.slice(0, 20)}…` : name;
}

function homeView() {
  return `
    <section class="hero">
      <h2>Who is that bird?</h2>
      <p>Record a song, snap a photo, or use both. Perch names the species and keeps a private history on this phone.</p>
    </section>
    <div class="actions">
      <button class="action" data-action="listen">
        <div class="icon">♪</div>
        <div><strong>Listen</strong><span>Record or upload a chirp</span></div>
      </button>
      <button class="action secondary" data-action="look">
        <div class="icon">◉</div>
        <div><strong>Look</strong><span>Take or upload a photo</span></div>
      </button>
      <button class="action gold" data-action="both">
        <div class="icon">＋</div>
        <div><strong>Song + photo</strong><span>Combine both for a steadier ID</span></div>
      </button>
    </div>
    <p class="footer-note">Sound uses BirdNET. Photos use an open bird classifier. Nearby birds around ${esc(state.place.name)} are ranked a little higher, and other species still appear.</p>
  `;
}

function listenView() {
  return `
    <button class="back" data-action="home">← Back</button>
    <section class="panel">
      <h2>Listen</h2>
      <p class="lead">Hold the phone toward the bird. A clear 5–15 second clip works best.</p>
      <button class="big-btn ${state.recording ? "recording" : ""}" data-action="record" ${state.busy ? "disabled" : ""}>
        ${state.recording ? `Stop · ${state.recordSeconds}s` : "Record a song"}
      </button>
      <div class="meter" aria-hidden="true"><i style="width:${Math.round(state.level * 100)}%"></i></div>
      <label class="file-btn">Upload a recording
        <input type="file" accept="audio/*,.m4a,.mp3,.wav,.ogg,.aac" data-input="audio" />
      </label>
      <div class="samples">
        <button class="chip" data-sample-audio="/samples/chickadee-yard.mp3">Try a chickadee</button>
        <button class="chip" data-sample-audio="/samples/blue-jay-yard.mp3">Try a blue jay</button>
      </div>
      ${statusBlock()}
    </section>
  `;
}

function lookView() {
  return `
    <button class="back" data-action="home">← Back</button>
    <section class="panel">
      <h2>Look</h2>
      <p class="lead">Fill the frame with one bird. Daylight and a sharp photo help.</p>
      ${state.photoPreview ? `<img class="preview" src="${state.photoPreview}" alt="Selected bird photo" />` : ""}
      <label class="file-btn">Take a photo
        <input type="file" accept="image/*" capture="environment" data-input="photo" />
      </label>
      <label class="file-btn">Upload a photo
        <input type="file" accept="image/*" data-input="photo" />
      </label>
      <div class="samples">
        <button class="chip" data-sample-photo="/samples/northern-cardinal.jpg">Try a cardinal</button>
        <button class="chip" data-sample-photo="/samples/blue-jay.jpg">Try a blue jay</button>
        <button class="chip" data-sample-photo="/samples/american-robin.jpg">Try a robin</button>
      </div>
      ${statusBlock()}
    </section>
  `;
}

function bothView() {
  return `
    <button class="back" data-action="home">← Back</button>
    <section class="panel">
      <h2>Song + photo</h2>
      <p class="lead">Add a recording and a picture of the same bird. Perch raises species that match both.</p>
      ${state.photoPreview ? `<img class="preview" src="${state.photoPreview}" alt="Selected bird photo" />` : ""}
      <button class="big-btn ${state.recording ? "recording" : ""}" data-action="record" ${state.busy ? "disabled" : ""}>
        ${state.recording ? `Stop · ${state.recordSeconds}s` : state.soundFile ? "Record again" : "Record a song"}
      </button>
      <div class="meter" aria-hidden="true"><i style="width:${Math.round(state.level * 100)}%"></i></div>
      <label class="file-btn">Upload a recording
        <input type="file" accept="audio/*,.m4a,.mp3,.wav,.ogg,.aac" data-input="audio-keep" />
      </label>
      <label class="file-btn">Take or upload a photo
        <input type="file" accept="image/*" data-input="photo-keep" />
      </label>
      <button class="ghost-btn" data-action="run-both" ${state.busy || !state.soundFile || !state.photoFile ? "disabled" : ""}>Identify with both</button>
      <div class="samples">
        <button class="chip" data-action="sample-both">Try jay song + jay photo</button>
      </div>
      ${state.soundFile ? `<p class="progress">Song ready.</p>` : ""}
      ${state.photoFile ? `<p class="progress">Photo ready.</p>` : ""}
      ${statusBlock()}
    </section>
  `;
}

function resultsView() {
  const top = state.results[0];
  if (!top) {
    return `<button class="back" data-action="home">← Back</button><p class="empty">No identification yet.</p>`;
  }
  const rest = state.results.slice(1);
  return `
    <button class="back" data-action="home">← New identification</button>
    <article class="result">
      <img class="photo" src="${esc(top.photoUrl || placeholderArt(top.common))}" alt="${esc(top.common)}" />
      <div class="body">
        <div class="kicker">${esc(sourceLabel(top))}</div>
        <h3>${esc(top.common)}</h3>
        <p class="sci">${esc(top.scientific)}</p>
        <div class="score-row"><div class="bar"><i style="width:${pct(top.displayScore)}"></i></div><strong>${pct(top.displayScore)}</strong></div>
        <p class="desc">${esc(shortText(top.description || "Looking up a short description…"))}</p>
        ${top.photoCredit ? `<p class="credit">${esc(top.photoCredit)}</p>` : ""}
      </div>
    </article>
    ${rest.length ? `<div class="others">${rest.map(otherCard).join("")}</div>` : ""}
    <p class="footer-note">The percentage is the model’s score for this clip or photo. It is a confidence hint, not a guarantee. Listen again or compare the picture before you rely on a rare bird.</p>
  `;
}

function otherCard(item) {
  return `
    <div class="other">
      <img src="${esc(item.photoUrl || placeholderArt(item.common))}" alt="" />
      <div><strong>${esc(item.common)}</strong><span>${esc(item.scientific)}</span></div>
      <strong>${pct(item.displayScore)}</strong>
    </div>
  `;
}

function historyView() {
  if (!state.history.length) {
    return `<section class="panel"><h2>History</h2><p class="empty">Identifications you make on this phone will show up here.</p></section>`;
  }
  return `
    <section class="panel">
      <h2>History</h2>
      <p class="lead">Saved on this device only.</p>
      <div class="history-list">
        ${state.history.map((item) => `
          <button class="history-item" data-history="${esc(item.id)}">
            <img src="${esc(item.thumb || item.photoUrl || placeholderArt(item.common))}" alt="" />
            <div>
              <strong>${esc(item.common)}</strong>
              <span>${esc(item.scientific)} · ${esc(item.when)} · ${pct(item.score)}</span>
            </div>
          </button>
        `).join("")}
      </div>
      <button class="ghost-btn" data-action="clear-history">Clear history</button>
    </section>
  `;
}

function statusBlock() {
  return `
    ${state.error ? `<div class="notice error">${esc(state.error)}</div>` : ""}
    ${state.status ? `<p class="progress" data-status>${esc(state.status)}</p>` : `<p class="progress" data-status></p>`}
  `;
}

function shortText(text, max = 280) {
  const clean = String(text || "").replace(/\s+/g, " ").trim();
  if (clean.length <= max) return clean;
  const cut = clean.slice(0, max);
  const stop = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf(" "));
  return `${cut.slice(0, stop > 140 ? stop : max).trim()}…`;
}

function sourceLabel(item) {
  if (item.source === "both") return "Song and photo";
  if (item.source === "photo") return "From the photo";
  return item.nearby >= 0.1 ? "From the song · likely nearby" : "From the song";
}

async function runSound(file) {
  await withBusy(async () => {
    const results = await identifySound(file, state.place, setStatus);
    await showResults(results, "sound");
  });
}

async function runPhoto(file) {
  state.photoFile = file;
  state.photoPreview = URL.createObjectURL(file);
  render();
  await withBusy(async () => {
    const results = await identifyPhoto(file, setStatus);
    await showResults(results, "photo", file);
  });
}

async function runBoth() {
  await withBusy(async () => {
    setStatus("Listening…");
    const sound = await identifySound(state.soundFile, state.place, setStatus);
    setStatus("Looking…");
    const photo = await identifyPhoto(state.photoFile, setStatus);
    await showResults(combineResults(sound, photo), "both", state.photoFile);
  });
}

async function showResults(results, mode, photoFile) {
  setStatus("Looking up names and pictures…");
  const enriched = [];
  for (const item of results) {
    const extra = await enrichSpecies(item);
    enriched.push({
      ...item,
      ...extra,
      displayScore: mode === "sound" ? item.soundScore : mode === "photo" ? item.photoScore : item.score,
    });
  }
  state.results = enriched;
  state.view = "results";
  state.error = "";
  state.status = "";
  const top = enriched[0];
  const thumb = photoFile ? await thumbnailFromBlob(photoFile) : "";
  state.history = saveHistory({
    id: `${Date.now()}`,
    common: top.common,
    scientific: top.scientific,
    score: top.displayScore,
    photoUrl: top.photoUrl,
    thumb,
    mode,
    when: new Date().toLocaleString(),
    results: enriched.map((item) => ({
      common: item.common,
      scientific: item.scientific,
      displayScore: item.displayScore,
      description: item.description,
      photoUrl: item.photoUrl,
      photoCredit: item.photoCredit,
      source: item.source,
      nearby: item.nearby,
    })),
  });
  render();
}

async function withBusy(work) {
  state.busy = true;
  state.error = "";
  render();
  try {
    await work();
  } catch (error) {
    state.error = error?.message || "Something went wrong. Please try again.";
    state.status = "";
    render();
  } finally {
    state.busy = false;
    state.recording = false;
  }
}

async function toggleRecord() {
  if (state.recording && state.recorder) {
    clearInterval(state.recordTimer);
    const blob = await state.recorder.stop();
    state.recorder = null;
    state.recording = false;
    state.level = 0;
    if (state.mode === "both") {
      state.soundFile = blob;
      render();
      return;
    }
    await runSound(blob);
    return;
  }
  try {
    state.error = "";
    state.recorder = await startRecorder((level) => {
      state.level = level;
      const bar = document.querySelector(".meter > i");
      if (bar) bar.style.width = `${Math.round(level * 100)}%`;
    });
    state.recording = true;
    state.recordSeconds = 0;
    render();
    state.recordTimer = setInterval(() => {
      state.recordSeconds += 1;
      const btn = document.querySelector("[data-action='record']");
      if (btn) btn.textContent = `Stop · ${state.recordSeconds}s`;
      if (state.recordSeconds >= 15) toggleRecord();
    }, 1000);
  } catch (error) {
    state.error = error?.message?.includes("browser") ? error.message : micErrorMessage(error);
    render();
  }
}

async function loadSample(url, kind) {
  const res = await fetch(url);
  const blob = await res.blob();
  const file = new File([blob], url.split("/").pop(), { type: blob.type });
  if (kind === "audio") await runSound(file);
  else await runPhoto(file);
}

app.addEventListener("click", async (event) => {
  const button = event.target.closest("button");
  if (!button) return;
  const action = button.dataset.action;
  if (action === "home") {
    state.view = "home";
    state.error = "";
    state.status = "";
    render();
  } else if (action === "history") {
    state.view = "history";
    state.history = loadHistory();
    render();
  } else if (action === "listen") {
    state.mode = "sound";
    state.view = "listen";
    state.error = "";
    render();
  } else if (action === "look") {
    state.mode = "photo";
    state.view = "look";
    state.error = "";
    render();
  } else if (action === "both") {
    state.mode = "both";
    state.view = "both";
    state.error = "";
    render();
  } else if (action === "record") {
    await toggleRecord();
  } else if (action === "run-both") {
    await runBoth();
  } else if (action === "sample-both") {
    const [audio, photo] = await Promise.all([
      fetch("/samples/blue-jay-yard.mp3").then((r) => r.blob()),
      fetch("/samples/blue-jay.jpg").then((r) => r.blob()),
    ]);
    state.soundFile = new File([audio], "blue-jay-yard.mp3", { type: "audio/mpeg" });
    state.photoFile = new File([photo], "blue-jay.jpg", { type: "image/jpeg" });
    state.photoPreview = "/samples/blue-jay.jpg";
    await runBoth();
  } else if (action === "locate") {
    locate();
  } else if (action === "clear-history") {
    clearHistory();
    state.history = [];
    render();
  } else if (button.dataset.sampleAudio) {
    await loadSample(button.dataset.sampleAudio, "audio");
  } else if (button.dataset.samplePhoto) {
    await loadSample(button.dataset.samplePhoto, "photo");
  } else if (button.dataset.history) {
    const item = state.history.find((entry) => entry.id === button.dataset.history);
    if (!item) return;
    state.results = item.results || [];
    state.view = "results";
    render();
  }
});

app.addEventListener("change", async (event) => {
  const input = event.target;
  const file = input.files?.[0];
  if (!file) return;
  if (input.dataset.input === "audio") await runSound(file);
  if (input.dataset.input === "photo") await runPhoto(file);
  if (input.dataset.input === "audio-keep") {
    state.soundFile = file;
    render();
  }
  if (input.dataset.input === "photo-keep") {
    state.photoFile = file;
    state.photoPreview = URL.createObjectURL(file);
    render();
  }
  input.value = "";
});

function locate() {
  if (!navigator.geolocation) {
    state.place = { ...DEFAULT_PLACE };
    render();
    return;
  }
  navigator.geolocation.getCurrentPosition(
    (pos) => {
      state.place = {
        name: "Near you",
        lat: pos.coords.latitude,
        lon: pos.coords.longitude,
      };
      render();
    },
    () => {
      state.error = "Location permission was not granted. Perch will keep using Fort Atkinson, Wisconsin for nearby birds.";
      state.place = { ...DEFAULT_PLACE };
      render();
    },
    { enableHighAccuracy: false, timeout: 8000 },
  );
}

render();
