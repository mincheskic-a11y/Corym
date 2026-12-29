import { chunkAudio, decodeAudioFile, rms, toMono32k } from "./audio.js";
import { ensurePhotoModel, ensureSoundModels, runBirdnet, runGeomodel, runPhoto } from "./models.js";
import { loadCatalog, speciesByScientific } from "./species.js";

export const DEFAULT_PLACE = {
  name: "Fort Atkinson, Wisconsin",
  lat: 42.9289,
  lon: -88.8373,
};

export function currentBirdWeek(date = new Date()) {
  const weekInMonth = Math.min(3, Math.floor((date.getDate() - 1) / 7));
  return date.getMonth() * 4 + weekInMonth + 1;
}

export async function identifySound(fileOrBlob, place, onProgress) {
  const catalog = await loadCatalog();
  await ensureSoundModels(onProgress);
  onProgress?.("Listening through the recording…");
  const decoded = await decodeAudioFile(fileOrBlob);
  const pcm = await toMono32k(decoded);
  const chunks = chunkAudio(pcm);
  const geo = await runGeomodel(place.lat, place.lon, currentBirdWeek());
  const best = new Float32Array(catalog.labels.species.length);

  let voiced = 0;
  for (let i = 0; i < chunks.length; i += 1) {
    onProgress?.(`Checking clip ${i + 1} of ${chunks.length}…`);
    // Field recordings are often quiet. Skip only near-digital silence, which the
    // pruned BirdNET model can otherwise score as a false bird.
    if (rms(chunks[i]) < 0.00025) continue;
    voiced += 1;
    const scores = await runBirdnet(chunks[i]);
    for (let s = 0; s < best.length; s += 1) {
      if (scores[s] > best[s]) best[s] = scores[s];
    }
  }
  if (!voiced) {
    throw new Error("That clip was too quiet. Move closer to the bird, or try a clearer recording.");
  }

  const ranked = [];
  for (let i = 0; i < best.length; i += 1) {
    const row = catalog.labels.species[i];
    if (row[2] !== 0) continue; // birds only
    const acoustic = best[i];
    if (acoustic < 0.12) continue;
    const geoIndex = catalog.labels.geoIndex[i];
    const nearby = geoIndex >= 0 ? geo[geoIndex] : 0.35;
    ranked.push({
      scientific: row[0],
      common: row[1],
      soundScore: acoustic,
      photoScore: 0,
      nearby,
      score: acoustic * (0.35 + 0.65 * Math.max(nearby, 0.05)),
      source: "sound",
    });
  }
  ranked.sort((a, b) => b.score - a.score || b.soundScore - a.soundScore);
  return ranked.slice(0, 8).map((item) => attachCatalog(catalog, item));
}

export async function identifyPhoto(fileOrBlob, onProgress) {
  const catalog = await loadCatalog();
  await ensurePhotoModel(onProgress);
  onProgress?.("Looking at the photo…");
  const pixels = await imageToTensor(fileOrBlob);
  const scores = await runPhoto(pixels);
  const ranked = [];
  for (let i = 0; i < scores.length; i += 1) {
    if (i === catalog.backgroundIndex) continue;
    const scientific = catalog.photoLabels[i];
    if (!scientific || scientific === "background") continue;
    if (scores[i] < 0.02) continue;
    const known = speciesByScientific(catalog, scientific);
    ranked.push({
      scientific,
      common: known?.common || scientific,
      soundScore: 0,
      photoScore: scores[i],
      nearby: null,
      score: scores[i],
      source: "photo",
    });
  }
  ranked.sort((a, b) => b.photoScore - a.photoScore);
  if (!ranked.length || ranked[0].photoScore < 0.08) {
    throw new Error("Perch could not find a clear bird in that photo. Try a closer picture with the bird filling more of the frame.");
  }
  return ranked.slice(0, 8).map((item) => attachCatalog(catalog, item));
}

export function combineResults(soundResults, photoResults) {
  const map = new Map();
  for (const item of soundResults || []) {
    map.set(item.scientific.toLowerCase(), { ...item, source: "sound" });
  }
  for (const item of photoResults || []) {
    const key = item.scientific.toLowerCase();
    const prev = map.get(key);
    if (!prev) {
      map.set(key, { ...item, source: "photo" });
      continue;
    }
    const sound = prev.soundScore || 0;
    const photo = item.photoScore || 0;
    let score = 0.55 * sound + 0.45 * photo;
    if (sound >= 0.2 && photo >= 0.2) score = Math.min(0.99, score + 0.18);
    map.set(key, {
      ...prev,
      ...item,
      common: prev.common || item.common,
      soundScore: sound,
      photoScore: photo,
      nearby: prev.nearby,
      score,
      source: "both",
    });
  }
  return [...map.values()].sort((a, b) => b.score - a.score).slice(0, 8);
}

function attachCatalog(catalog, item) {
  const known = speciesByScientific(catalog, item.scientific);
  return {
    ...item,
    common: known?.common || item.common,
    scientific: known?.scientific || item.scientific,
    inatId: known?.inatId || null,
    group: known?.group ?? 0,
  };
}

async function imageToTensor(fileOrBlob) {
  const bitmap = await createImageBitmap(fileOrBlob);
  const side = Math.min(bitmap.width, bitmap.height);
  const sx = Math.floor((bitmap.width - side) / 2);
  const sy = Math.floor((bitmap.height - side) / 2);
  const canvas = document.createElement("canvas");
  canvas.width = 224;
  canvas.height = 224;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  ctx.drawImage(bitmap, sx, sy, side, side, 0, 0, 224, 224);
  bitmap.close?.();
  const { data } = ctx.getImageData(0, 0, 224, 224);
  const pixels = new Float32Array(224 * 224 * 3);
  for (let i = 0, p = 0; i < data.length; i += 4, p += 3) {
    pixels[p] = data[i] / 255;
    pixels[p + 1] = data[i + 1] / 255;
    pixels[p + 2] = data[i + 2] / 255;
  }
  return pixels;
}

export async function thumbnailFromBlob(blob) {
  if (!blob || !blob.type.startsWith("image/")) return "";
  const bitmap = await createImageBitmap(blob);
  const canvas = document.createElement("canvas");
  const size = 160;
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  const side = Math.min(bitmap.width, bitmap.height);
  ctx.drawImage(
    bitmap,
    (bitmap.width - side) / 2,
    (bitmap.height - side) / 2,
    side,
    side,
    0,
    0,
    size,
    size,
  );
  bitmap.close?.();
  return canvas.toDataURL("image/jpeg", 0.72);
}
