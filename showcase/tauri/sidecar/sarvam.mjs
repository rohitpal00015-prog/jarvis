// Spoken replies through Sarvam AI's text-to-speech (Bulbul v4 Flash / v3, great for Hindi, Hinglish & Indic languages).
// Like GeminiVoice, each sentence is its own streaming request started as soon as it's said, and audio is handed
// on strictly in the order spoken as raw 16-bit mono PCM at 24 kHz (linear16). Same shape as FishVoice & GeminiVoice.
import { SarvamAIClient } from 'sarvamai';
import { CUE } from './speech.mjs';

export const SARVAM_API = 'https://api.sarvam.ai';
export const SARVAM_MODELS = ['bulbul:v4-flash', 'bulbul:v3'];
export const SARVAM_MODEL = 'bulbul:v4-flash';
export const SARVAM_CHOICES = [
  { id: 'bulbul:v4-flash', name: 'Bulbul v4 Flash' },
  { id: 'bulbul:v3', name: 'Bulbul v3' },
];
export const SARVAM_RATE = 24000;
export const SARVAM_DEFAULT_LANGUAGE = 'hi-IN';
export const SARVAM_LANGUAGES = [
  ['hi-IN', 'Hindi / Hinglish'],
  ['en-IN', 'English (India)'],
  ['bn-IN', 'Bengali'],
  ['gu-IN', 'Gujarati'],
  ['kn-IN', 'Kannada'],
  ['ml-IN', 'Malayalam'],
  ['mr-IN', 'Marathi'],
  ['od-IN', 'Odia'],
  ['pa-IN', 'Punjabi'],
  ['ta-IN', 'Tamil'],
  ['te-IN', 'Telugu'],
].map(([id, name]) => ({ id, name }));

export const SARVAM_DEFAULT_VOICE = 'shubh_enhi_companion';
export const SARVAM_LOOK_VOICES = {
  jarvis: 'shubh_enhi_companion',
  glayos: 'aparna_en_companion',
  ultren: 'dev_en_conversational',
  sarah: 'simran_enhi_companion',
  adrian: 'aayan_hi_conversational',
  rita: 'shalini_enhi_companion',
};

const V3_SPEAKERS = new Set([
  'aditya', 'ritu', 'priya', 'neha', 'rahul', 'pooja', 'rohan', 'simran', 'kavya', 'amit',
  'dev', 'ishita', 'shreya', 'ratan', 'varun', 'manan', 'sumit', 'roopa', 'kabir', 'aayan',
  'shubh', 'ashutosh', 'advait', 'anand', 'tanya', 'tarun', 'sunny', 'mani', 'gokul', 'vijay',
  'shruti', 'suhani', 'mohit', 'kavitha', 'rehan', 'soham', 'rupali',
]);

// Verified Hinglish, Hindi & Indian English speakers (bulbul:v4-flash personas with bulbul:v3 fallbacks).
export const SARVAM_VOICES = [
  ['shubh_enhi_companion', 'Warm, bilingual (Hinglish)', 'shubh'],
  ['shubh_enhi_ads', 'Crisp, upbeat (Hinglish)', 'shubh'],
  ['ishita_enhi_companion', 'Friendly female (Hinglish)', 'ishita'],
  ['simran_enhi_companion', 'Expressive female (Hinglish)', 'simran'],
  ['shalini_enhi_companion', 'Poised female (Hinglish)', 'shruti'],
  ['sanchita_enhi_companion', 'Gentle female (Hinglish)', 'priya'],
  ['aayan_hi_conversational', 'Casual male (Hindi)', 'aayan'],
  ['kabir_hi_conversational', 'Grounded male (Hindi)', 'kabir'],
  ['amit_hi_conversational', 'Natural male (Hindi)', 'amit'],
  ['kavya_hi_conversational', 'Clear female (Hindi)', 'kavya'],
  ['ratan_hi_latenight_warm', 'Deep, warm (Hindi)', 'ratan'],
  ['roopa_hi_companion', 'Soft, reassuring (Hindi)', 'roopa'],
  ['dev_en_conversational', 'Conversational (Indian EN)', 'dev'],
  ['aparna_en_companion', 'Calm companion (Indian EN)', 'neha'],
  ['aditya', 'Classic male (v3)', 'aditya'],
  ['priya', 'Warm female (v3)', 'priya'],
  ['neha', 'Bright female (v3)', 'neha'],
  ['rahul', 'Steady male (v3)', 'rahul'],
].map(([id, style, v3]) => ({ id, style, v3 }));

const V4_BY_V3 = new Map(SARVAM_VOICES.filter((v) => v.id.includes('_')).map((v) => [v.v3, v.id]));
const MAX_IN_FLIGHT = 3;
const MAX_STREAM_CHARS = 3400;

// Fish/Gemini inline mood cues ("[warm] Hello") are stripped before speaking so Sarvam doesn't read them aloud.
const LEAD = /^\s*\[([a-z]+(?:[ ,-]+[a-z]+){0,3})\]\s*/;
export function plain(text) {
  let s = String(text ?? '');
  const lead = s.match(LEAD);
  if (lead) s = s.slice(lead[0].length);
  return s.replace(CUE, '').replace(/\s{2,}/g, ' ').trim();
}

// Bulbul v3 and Bulbul v4 Flash use separate speaker ID namespaces; keep user picks working across model switches.
export function resolveSpeaker(voice = SARVAM_DEFAULT_VOICE, model = SARVAM_MODEL) {
  const pick = voice || SARVAM_DEFAULT_VOICE;
  if (model === 'bulbul:v3') {
    if (V3_SPEAKERS.has(pick)) return pick;
    const listed = SARVAM_VOICES.find((v) => v.id === pick)?.v3;
    if (listed && V3_SPEAKERS.has(listed)) return listed;
    const stem = pick.split('_')[0];
    return V3_SPEAKERS.has(stem) ? stem : 'shubh';
  }
  if (pick.includes('_')) return pick;
  return V4_BY_V3.get(pick) ?? SARVAM_DEFAULT_VOICE;
}

export function speechRequest(text, { voice = SARVAM_DEFAULT_VOICE, model = SARVAM_MODEL, language = SARVAM_DEFAULT_LANGUAGE } = {}) {
  return {
    text,
    language_code: SARVAM_LANGUAGES.some((l) => l.id === language) ? language : SARVAM_DEFAULT_LANGUAGE,
    model: SARVAM_MODELS.includes(model) ? model : SARVAM_MODEL,
    speaker: resolveSpeaker(voice, model),
    speech_sample_rate: SARVAM_RATE,
    output_audio_codec: 'linear16',
    enable_preprocessing: true,
  };
}

/** Is the Sarvam subscription key valid? Rejects invalid keys with 403 at zero TTS character cost. Never throws. */
export async function sarvamAccount(key, { fetchImpl = fetch, timeout = 6000, api = SARVAM_API } = {}) {
  if (!key) return { ok: false, reason: 'key' };
  try {
    const r = await fetchImpl(`${api}/text-to-speech`, {
      method: 'POST',
      headers: { 'api-subscription-key': key, 'content-type': 'application/json' },
      body: JSON.stringify({ text: '' }),
      signal: AbortSignal.timeout(timeout),
    });
    if (r.status === 401 || r.status === 403) return { ok: false, reason: 'key' };
    if (r.status === 400 || r.status === 422 || r.ok) return { ok: true, credit: null };
    return { ok: false, reason: 'network' };
  } catch {
    return { ok: false, reason: 'network' };
  }
}

export class SarvamVoice {
  constructor({
    key,
    voice = SARVAM_DEFAULT_VOICE,
    model = SARVAM_MODEL,
    language = SARVAM_DEFAULT_LANGUAGE,
    fetchImpl = fetch,
    api = SARVAM_API,
    client = null,
    onAudio,
    onEnd,
    onError,
    audioTimeout = 8000,
    maxInFlight = MAX_IN_FLIGHT,
  }) {
    Object.assign(this, { key, voice, model, language, fetchImpl, api, onAudio, onEnd, onError, audioTimeout, maxInFlight });
    this.client = client ?? new SarvamAIClient({ apiSubscriptionKey: key, fetch: fetchImpl, baseUrl: api, maxRetries: 0 });
    this.jobs = [];
    this.head = 0;
    this.state = 'open'; // open → ending → done
    this.heard = false;
    this.stopper = new AbortController();
  }

  open() { return this; }

  say(text) {
    if (this.state !== 'open') return;
    const cleaned = plain(text);
    if (!/[\p{L}\p{N}]/u.test(cleaned)) return;
    // Stay safely within convertStream's 3,500-character limit if a long reply wasn't split upstream.
    for (let i = 0; i < cleaned.length; i += MAX_STREAM_CHARS) {
      this.jobs.push({ text: cleaned.slice(i, i + MAX_STREAM_CHARS), chunks: [], state: 'waiting', odd: null, wavLeft: 0, headerBuf: null, started: false, timer: null });
    }
    this.pump();
  }

  end() {
    if (this.state !== 'open') return;
    this.state = 'ending';
    this.drain();
  }

  abort() { this.close(); }

  pump() {
    let running = this.jobs.filter((j) => j.state === 'running').length;
    for (const j of this.jobs) {
      if (running >= this.maxInFlight) break;
      if (j.state === 'waiting') { running++; this.run(j); }
    }
  }

  stripWavHeader(job, raw) {
    let b = raw;
    if (!job.started) {
      b = job.headerBuf ? Buffer.concat([job.headerBuf, b]) : b;
      job.headerBuf = null;
      if (b.length < 4) { job.headerBuf = b; return Buffer.alloc(0); }
      job.started = true;
      if (b.subarray(0, 4).toString('ascii') === 'RIFF') job.wavLeft = 44;
    }
    if (job.wavLeft > 0) {
      if (b.length <= job.wavLeft) { job.wavLeft -= b.length; return Buffer.alloc(0); }
      b = b.subarray(job.wavLeft);
      job.wavLeft = 0;
    }
    return b;
  }

  async run(job) {
    job.state = 'running';
    const arm = () => { clearTimeout(job.timer); job.timer = setTimeout(() => this.fail(new Error('Sarvam AI stopped sending audio')), this.audioTimeout); };
    arm();
    try {
      const req = speechRequest(job.text, { voice: this.voice, model: this.model, language: this.language });
      const res = await this.client.textToSpeech.convertStream(req, { abortSignal: this.stopper.signal, maxRetries: 0 });
      const stream = res?.stream?.();
      if (!stream) throw new Error('Sarvam AI returned no audio stream');
      const reader = stream.getReader();
      let got = false;
      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done || this.state === 'done') break;
          if (!value?.byteLength) continue;
          const stripped = this.stripWavHeader(job, Buffer.from(value.buffer, value.byteOffset, value.byteLength));
          if (!stripped.length) continue;
          const pcm = this.whole(job, stripped);
          if (!pcm.length) continue;
          got = true; arm();
          job.chunks.push(pcm);
          this.drain();
        }
      } finally {
        reader.releaseLock?.();
      }
      if (this.state === 'done') return;
      if (job.headerBuf?.length && !got) {
        const pcm = this.whole(job, job.headerBuf);
        job.headerBuf = null;
        if (pcm.length) { got = true; job.chunks.push(pcm); this.drain(); }
      }
      if (!got) throw new Error('Sarvam AI sent no audio');
    } catch (e) {
      return this.fail(formatSarvamError(e));
    }
    if (this.state === 'done') return;
    clearTimeout(job.timer);
    job.state = 'done';
    this.pump();
    this.drain();
  }

  drain() {
    while (this.state !== 'done' && this.head < this.jobs.length) {
      const j = this.jobs[this.head];
      for (const pcm of j.chunks.splice(0)) { this.heard = true; this.onAudio?.(pcm); }
      if (j.state !== 'done') return;
      this.head++;
    }
    if (this.state === 'ending') { this.close(); this.onEnd?.(); }
  }

  // PCM samples are 2 bytes; a chunk can split mid-sample, so carry the trailing odd byte into the next chunk.
  whole(job, b) {
    if (job.odd != null) { b = Buffer.concat([Buffer.from([job.odd]), b]); job.odd = null; }
    if (b.length % 2) { job.odd = b[b.length - 1]; b = b.subarray(0, b.length - 1); }
    return b;
  }

  close() {
    if (this.state === 'done') return;
    this.state = 'done';
    for (const j of this.jobs) clearTimeout(j.timer);
    this.stopper.abort();
  }

  fail(err) {
    if (this.state === 'done') return;
    this.close();
    err.heard = this.heard;
    this.onError?.(err);
  }
}

function formatSarvamError(err) {
  const status = err?.statusCode ?? err?.status ?? null;
  if (status === 429) return Object.assign(new Error('Sarvam AI is rate limiting right now'), { status });
  const bodyMsg = err?.body?.error?.message ?? err?.body?.message;
  const raw = String(bodyMsg ?? err?.message ?? 'unknown error');
  const msg = raw.startsWith('Sarvam AI') ? raw : `Sarvam AI: ${raw.split('\n')[0].trim()}`;
  return Object.assign(new Error(msg), { status });
}
