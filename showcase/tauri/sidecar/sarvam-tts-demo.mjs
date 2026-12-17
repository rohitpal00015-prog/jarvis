import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SarvamAIClient, audio } from 'sarvamai';

const dir = path.dirname(fileURLToPath(import.meta.url));
const envPath = path.resolve(dir, '../../../.env');
if (!process.env.SARVAM_API_KEY && fs.existsSync(envPath)) {
  process.loadEnvFile(envPath);
}
if (!process.env.SARVAM_API_KEY) {
  throw new Error('SARVAM_API_KEY is missing from environment or .env');
}

const client = new SarvamAIClient({
  apiSubscriptionKey: process.env.SARVAM_API_KEY,
});

const response = await client.textToSpeech.convert({
  text: 'Namaste! Main Jarvis hoon, ab Sarvam AI ke saath Hindi aur Hinglish mein bolne ke liye ready hoon.',
  language_code: 'hi-IN',
  model: 'bulbul:v4-flash',
  speaker: 'shubh_enhi_ads',
  enable_preprocessing: true,
});

const outFile = path.join(dir, 'sarvam-welcome.wav');
await audio.save(response, outFile);
const stats = fs.statSync(outFile);
console.log(JSON.stringify({
  ok: true,
  model: 'bulbul:v4-flash',
  speaker: 'shubh_enhi_ads',
  request_id: response.request_id ?? null,
  chunks: response.audios?.length ?? 0,
  saved: outFile,
  bytes: stats.size,
}, null, 2));
