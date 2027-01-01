# TinyASR Stack

This repository contains the recorder and HTTP gateway. Compose runs the speech engine as a separate service.
Keep the product name in `brand/brand.ts`. The upstream model IDs remain `tinyasr` and `whisper-1`.

- `web/` holds the React UI, Web Audio capture, phrase boundaries and streaming client. Keep provisional results separate from committed text. Stop releases the microphone and drains the last phrase.
- `src/config.ts` reads deployment settings. Keep local mode on loopback. Access mode must fail closed on missing settings. The browser never receives an engine key.
- `src/app.ts` wires Hono, Scalar and the private browser assets. `src/features/speech/` owns the OpenAI-compatible requests and their schemas. Keep the 8 MiB limit and supported languages in sync with `web/` and `compose.yaml`.
- `src/kit/` is the copied Escalay api-kit. `pnpm exec kit doctor` tracks one deliberate edit in `core/api.ts` for the self-hosted Scalar bundle, cookie security scheme and upload metadata. Preserve it when upgrading.
- `worker/` runs faster-whisper and speaker labeling. Build its Dockerfile to exercise the Python tests. Keep `whisper-1` mapped to TinyASR. Pin both app and worker images from the same release.
- `pnpm gate` checks types, lint, formatting, builds, brand, kit and tests. Run `node scripts/smoke.ts` against local Compose after gateway or packaging changes. See [CONTRIBUTING.md](CONTRIBUTING.md).

Keep deployment hostnames, credentials, recordings and real transcripts out of this public repository.
