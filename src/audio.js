const TARGET_RATE = 32000;
const MAX_SECONDS = 30;

export async function decodeAudioFile(fileOrBlob) {
  const buffer = await fileOrBlob.arrayBuffer();
  const ctx = new AudioContext();
  try {
    const decoded = await ctx.decodeAudioData(buffer.slice(0));
    return decoded;
  } finally {
    await ctx.close();
  }
}

export async function toMono32k(audioBuffer) {
  const duration = Math.min(audioBuffer.duration, MAX_SECONDS);
  const frames = Math.max(1, Math.ceil(duration * audioBuffer.sampleRate));
  const sliced = new AudioBuffer({
    length: frames,
    numberOfChannels: audioBuffer.numberOfChannels,
    sampleRate: audioBuffer.sampleRate,
  });
  for (let c = 0; c < audioBuffer.numberOfChannels; c += 1) {
    sliced.copyToChannel(audioBuffer.getChannelData(c).subarray(0, frames), c);
  }
  const offline = new OfflineAudioContext(1, Math.ceil(duration * TARGET_RATE), TARGET_RATE);
  const source = offline.createBufferSource();
  source.buffer = sliced;
  source.connect(offline.destination);
  source.start(0);
  const rendered = await offline.startRendering();
  return rendered.getChannelData(0).slice();
}

export function chunkAudio(pcm, chunkSec = 3, overlapSec = 1.5) {
  const len = Math.round(chunkSec * TARGET_RATE);
  const step = Math.max(1, len - Math.round(overlapSec * TARGET_RATE));
  const chunks = [];
  if (pcm.length === 0) return chunks;
  for (let start = 0; start < pcm.length; start += step) {
    const audio = new Float32Array(len);
    const end = Math.min(pcm.length, start + len);
    audio.set(pcm.subarray(start, end), 0);
    chunks.push(audio);
    if (end >= pcm.length) break;
  }
  return chunks;
}

export function rms(chunk) {
  let sum = 0;
  for (let i = 0; i < chunk.length; i += 1) sum += chunk[i] * chunk[i];
  return Math.sqrt(sum / chunk.length);
}

export function micErrorMessage(error) {
  const name = error?.name || "";
  if (name === "NotAllowedError" || name === "PermissionDeniedError") {
    return "Microphone access is blocked. On iPhone, open Settings → Safari → Microphone, or tap aA in the address bar and allow the microphone, then try again.";
  }
  if (name === "NotFoundError") {
    return "No microphone was found on this device. You can still upload a recording.";
  }
  if (name === "NotReadableError") {
    return "The microphone is busy in another app. Close that app and try again.";
  }
  return "Perch could not start the microphone. You can upload a recording instead.";
}

export async function startRecorder(onLevel) {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new Error("This browser cannot record audio. Upload a clip instead.");
  }
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
    });
  } catch (error) {
    if (error?.name === "OverconstrainedError" || error?.name === "NotFoundError") {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } else {
      throw error;
    }
  }

  const mime = MediaRecorder.isTypeSupported("audio/mp4")
    ? "audio/mp4"
    : MediaRecorder.isTypeSupported("audio/webm")
      ? "audio/webm"
      : "";
  const recorder = mime ? new MediaRecorder(stream, { mimeType: mime }) : new MediaRecorder(stream);
  const chunks = [];
  recorder.ondataavailable = (event) => {
    if (event.data?.size) chunks.push(event.data);
  };

  const audioCtx = new AudioContext();
  const source = audioCtx.createMediaStreamSource(stream);
  const analyser = audioCtx.createAnalyser();
  analyser.fftSize = 512;
  source.connect(analyser);
  const data = new Uint8Array(analyser.fftSize);
  let raf = 0;
  const tick = () => {
    analyser.getByteTimeDomainData(data);
    let sum = 0;
    for (let i = 0; i < data.length; i += 1) {
      const v = (data[i] - 128) / 128;
      sum += v * v;
    }
    onLevel?.(Math.min(1, Math.sqrt(sum / data.length) * 4));
    raf = requestAnimationFrame(tick);
  };
  tick();

  recorder.start(250);

  return {
    async stop() {
      const blob = await new Promise((resolve, reject) => {
        recorder.onstop = () => resolve(new Blob(chunks, { type: recorder.mimeType || "audio/mp4" }));
        recorder.onerror = () => reject(new Error("Recording failed."));
        if (recorder.state !== "inactive") recorder.stop();
      });
      cancelAnimationFrame(raf);
      stream.getTracks().forEach((track) => track.stop());
      await audioCtx.close();
      return blob;
    },
  };
}
