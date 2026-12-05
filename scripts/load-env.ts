// Loads .env.local (then .env) for the CLI scripts with Node's built-in loader (no dotenv dependency).
// Must be the first import so src/config/env.ts sees the values.
for (const f of [".env.local", ".env"]) {
  try { process.loadEnvFile(f); } catch { /* file missing: fine */ }
}
