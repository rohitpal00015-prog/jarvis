import assert from 'node:assert/strict';
import {
  SARVAM_API, SARVAM_CHOICES, SARVAM_DEFAULT_LANGUAGE, SARVAM_DEFAULT_VOICE,
  SARVAM_LANGUAGES, SARVAM_LOOK_VOICES, SARVAM_MODEL, SARVAM_MODELS, SARVAM_RATE,
  SARVAM_VOICES, SarvamVoice, plain, resolveSpeaker, sarvamAccount, speechRequest,
} from '../sarvam.mjs';

const tick = (ms = 5) => new Promise((r) => setTimeout(r, ms));

const makeStreamResponse = (status = 200, headers = { 'content-type': 'audio/pcm' }) => {
  let controller = null;
  const body = new ReadableStream({ start(c) { controller = c; } });
  const push = (bytes) => controller.enqueue(bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes));
  const close = () => controller.close();
  return { response: new Response(body, { status, headers }), push, close };
};

const run = (opts = {}, handler = null) => {
  const got = { audio: [], ended: 0, errors: [] };
  const calls = [];
  const fetchImpl = async (url, init) => {
    const sent = init?.body ? JSON.parse(typeof init.body === 'string' ? init.body : Buffer.from(init.body).toString()) : null;
    const stream = makeStreamResponse();
    const call = { url: String(url), init, sent, push: stream.push, close: stream.close };
    calls.push(call);
    return handler?.(call) ?? stream.response;
  };
  const v = new SarvamVoice({
    key: 'sk_test_0000',
    voice: SARVAM_DEFAULT_VOICE,
    fetchImpl,
    onAudio: (a) => got.audio.push([...a]),
    onEnd: () => got.ended++,
    onError: (e) => got.errors.push(e),
    ...opts,
  });
  return { v, got, calls };
};

// Voices, languages, and models are unique and consistent.
assert.ok(SARVAM_VOICES.length >= 10);
assert.equal(new Set(SARVAM_VOICES.map((v) => v.id)).size, SARVAM_VOICES.length);
assert.ok(SARVAM_VOICES.some((v) => v.id === SARVAM_DEFAULT_VOICE));
for (const look of Object.values(SARVAM_LOOK_VOICES)) assert.ok(SARVAM_VOICES.some((v) => v.id === look));
assert.ok(SARVAM_LANGUAGES.some((l) => l.id === SARVAM_DEFAULT_LANGUAGE));
assert.deepEqual(SARVAM_CHOICES.map((c) => c.id), SARVAM_MODELS);

// Speaker mapping keeps picks working across bulbul:v4-flash and bulbul:v3.
assert.equal(resolveSpeaker('shubh_enhi_companion', 'bulbul:v4-flash'), 'shubh_enhi_companion');
assert.equal(resolveSpeaker('shubh_enhi_companion', 'bulbul:v3'), 'shubh');
assert.equal(resolveSpeaker('shalini_enhi_companion', 'bulbul:v3'), 'shruti');
assert.equal(resolveSpeaker('priya', 'bulbul:v3'), 'priya');
assert.equal(resolveSpeaker('priya', 'bulbul:v4-flash'), 'sanchita_enhi_companion');

// Inline cues are stripped while real brackets stay.
assert.equal(plain('[warm] Namaste dost.'), 'Namaste dost.');
assert.equal(plain('[chuckling] Haan, [emphasis] bilkul.'), 'Haan, bilkul.');
assert.equal(plain('Dear [Manager Name], hello.'), 'Dear [Manager Name], hello.');
assert.equal(plain('[warm]'), '');

// Request shape uses linear16 24kHz + enable_preprocessing.
assert.deepEqual(speechRequest('Namaste.', { voice: 'simran_enhi_companion', model: 'bulbul:v4-flash', language: 'hi-IN' }), {
  text: 'Namaste.',
  language_code: 'hi-IN',
  model: 'bulbul:v4-flash',
  speaker: 'simran_enhi_companion',
  speech_sample_rate: SARVAM_RATE,
  output_audio_codec: 'linear16',
  enable_preprocessing: true,
});

// Account check handles 400 (valid key), 403/401 (bad key), 500/throw (network), and empty keys.
assert.deepEqual(await sarvamAccount(''), { ok: false, reason: 'key' });
assert.deepEqual(await sarvamAccount('k', { fetchImpl: async () => new Response('{"error":{}}', { status: 400 }) }), { ok: true, credit: null });
assert.deepEqual(await sarvamAccount('k', { fetchImpl: async () => new Response('{"error":{}}', { status: 403 }) }), { ok: false, reason: 'key' });
assert.deepEqual(await sarvamAccount('k', { fetchImpl: async () => new Response('err', { status: 502 }) }), { ok: false, reason: 'network' });
assert.deepEqual(await sarvamAccount('k', { fetchImpl: async () => { throw new Error('offline'); } }), { ok: false, reason: 'network' });

{ // Ordered streaming across concurrent sentence calls + odd-byte alignment.
  const { v, got, calls } = run();
  v.open();
  v.say('[warm] Pehli line.');
  v.say('Doosri line.');
  await tick();
  assert.equal(calls.length, 2);
  assert.equal(calls[0].url, `${SARVAM_API}/text-to-speech/stream`);
  assert.equal(calls[0].sent.text, 'Pehli line.');
  assert.equal(calls[0].sent.language_code, 'hi-IN');
  assert.equal(calls[1].sent.text, 'Doosri line.');

  // Sentence 2 arrives first, buffered until Sentence 1 finishes.
  calls[1].push([7, 8, 9, 10, 11]);
  await tick();
  assert.deepEqual(got.audio, [], 'second sentence waits behind first');

  calls[0].push([1, 2, 3, 4, 5]);
  await tick();
  assert.deepEqual(got.audio, [[1, 2, 3, 4]], 'odd trailing byte held for next chunk');
  calls[0].push([6]);
  calls[0].close();
  await tick();
  assert.deepEqual(got.audio, [[1, 2, 3, 4], [5, 6], [7, 8, 9, 10]], 'drains sentence 2 queued even bytes immediately after sentence 1 ends');

  v.end();
  await tick();
  assert.equal(got.ended, 0);
  calls[1].push([12]);
  calls[1].close();
  await tick();
  assert.deepEqual(got.audio, [[1, 2, 3, 4], [5, 6], [7, 8, 9, 10], [11, 12]]);
  assert.equal(got.ended, 1);
  assert.equal(got.errors.length, 0);
}

{ // Strips 44-byte RIFF header if a stream ever sends WAV encapsulation.
  const { v, got, calls } = run();
  v.say('Test wav strip.');
  await tick();
  const wav = Buffer.alloc(48);
  wav.write('RIFF', 0, 'ascii');
  wav[44] = 11; wav[45] = 22; wav[46] = 33; wav[47] = 44;
  calls[0].push(wav);
  calls[0].close();
  v.end();
  await tick();
  assert.deepEqual(got.audio, [[11, 22, 33, 44]]);
  assert.equal(got.ended, 1);
}

{ // Error propagation preserves status and heard=false before audio arrives.
  const { v, got } = run({}, () => new Response(JSON.stringify({ error: { message: 'Invalid subscription key' } }), { status: 403, headers: { 'content-type': 'application/json' } }));
  v.say('Hi.');
  v.end();
  await tick(20);
  assert.equal(got.ended, 0);
  assert.equal(got.errors.length, 1);
  assert.equal(got.errors[0].status, 403);
  assert.equal(got.errors[0].heard, false);
  assert.match(got.errors[0].message, /Sarvam AI/);
}

console.log('sarvam tests: passed');
