import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Loads apps/server/.env (Stripe, Twilio and other settings) before anything else reads process.env.
 * Values already set in the shell take precedence over the file.
 */
const envFile = resolve(dirname(fileURLToPath(import.meta.url)), '../.env');
if (existsSync(envFile)) {
  process.loadEnvFile(envFile);
}
