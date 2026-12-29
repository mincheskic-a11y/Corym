import * as ort from "onnxruntime-web";

ort.env.wasm.numThreads = 1;
ort.env.wasm.simd = true;
ort.env.wasm.wasmPaths = "https://cdn.jsdelivr.net/npm/onnxruntime-web@1.31.1/dist/";

const LOCAL = {
  birdnet: "/__cursor/assets/models/birdnet-v3.onnx",
  geo: "/__cursor/assets/models/geomodel.onnx",
  photo: "/__cursor/assets/models/bird-photo.onnx",
};

const REMOTE = {
  birdnet: "https://birdnet.cornell.edu/models/v3/BirdNET+_V3.0_Global_12K_FP16_pruned.onnx",
  geo: "https://github.com/birdnet-team/geomodel/releases/download/v4.0/BirdNET+_Geomodel_V4.0_Global_17K_INT8.onnx",
  photo: "https://huggingface.co/Dominevo/dominevo-models/resolve/main/animalClassification/bird-classifier/onnx/bird-classifier.onnx",
};

const sessions = {};

async function modelUrl(kind) {
  try {
    const head = await fetch(LOCAL[kind], { method: "HEAD" });
    if (head.ok) return LOCAL[kind];
  } catch {
    // Fall through to the public model host.
  }
  return REMOTE[kind];
}

async function loadSession(kind, onProgress) {
  if (sessions[kind]) return sessions[kind];
  onProgress?.(`Loading the ${kind === "photo" ? "photo" : kind === "geo" ? "nearby-bird" : "birdsong"} model…`);
  const url = await modelUrl(kind);
  sessions[kind] = await ort.InferenceSession.create(url, {
    executionProviders: ["wasm"],
    graphOptimizationLevel: "all",
  });
  return sessions[kind];
}

export async function ensureSoundModels(onProgress) {
  await loadSession("birdnet", onProgress);
  await loadSession("geo", onProgress);
}

export async function ensurePhotoModel(onProgress) {
  await loadSession("photo", onProgress);
}

export async function runBirdnet(chunk) {
  const session = await loadSession("birdnet");
  const input = new ort.Tensor("float32", chunk, [1, chunk.length]);
  const output = await session.run({ [session.inputNames[0]]: input });
  return output.predictions.data;
}

export async function runGeomodel(lat, lon, week) {
  const session = await loadSession("geo");
  const input = new ort.Tensor("float32", Float32Array.of(lat, lon, week), [1, 3]);
  const output = await session.run({ [session.inputNames[0]]: input });
  return output.probabilities.data;
}

export async function runPhoto(pixels) {
  const session = await loadSession("photo");
  const input = new ort.Tensor("float32", pixels, [1, 224, 224, 3]);
  const output = await session.run({ [session.inputNames[0]]: input });
  return output.logits.data;
}
