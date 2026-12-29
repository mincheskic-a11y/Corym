import { createHash } from "node:crypto";
import { createWriteStream, existsSync, mkdirSync, readFileSync, renameSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { pipeline } from "node:stream/promises";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const MODEL_DIR = join(ROOT, "public/__cursor/assets/models");

const FILES = [
  {
    name: "birdnet-v3.onnx",
    url: "https://birdnet.cornell.edu/models/v3/BirdNET+_V3.0_Global_12K_FP16_pruned.onnx",
    sha256: "feadeccc84feb021aeb9c51ec5288f6f5bd7065fe3773e2d48a69ea8a26b412a",
    minBytes: 60_000_000,
  },
  {
    name: "geomodel.onnx",
    url: "https://github.com/birdnet-team/geomodel/releases/download/v4.0/BirdNET+_Geomodel_V4.0_Global_17K_INT8.onnx",
    minBytes: 8_000_000,
  },
  {
    name: "bird-photo.onnx",
    url: "https://huggingface.co/Dominevo/dominevo-models/resolve/main/animalClassification/bird-classifier/onnx/bird-classifier.onnx",
    minBytes: 10_000_000,
  },
];

function sha256File(path) {
  return createHash("sha256").update(readFileSync(path)).digest("hex");
}

async function download(url, dest) {
  const tmp = dest + ".part";
  const res = await fetch(url, { redirect: "follow" });
  if (!res.ok) throw new Error(`Download failed ${res.status} for ${url}`);
  await pipeline(res.body, createWriteStream(tmp));
  renameSync(tmp, dest);
}

mkdirSync(MODEL_DIR, { recursive: true });

for (const file of FILES) {
  const dest = join(MODEL_DIR, file.name);
  const present = existsSync(dest) && statSync(dest).size >= file.minBytes;
  const hashOk = !file.sha256 || (present && sha256File(dest) === file.sha256);
  if (present && hashOk) {
    console.log(`ready  ${file.name}`);
    continue;
  }
  console.log(`fetch  ${file.name}`);
  await download(file.url, dest);
  if (statSync(dest).size < file.minBytes) {
    throw new Error(`${file.name} is smaller than expected`);
  }
  if (file.sha256 && sha256File(dest) !== file.sha256) {
    throw new Error(`${file.name} failed the SHA-256 check`);
  }
  console.log(`saved  ${file.name}`);
}
