# Hosting TinyASR Stack

For the local setup, follow the [quick start](../README.md#run-it). The Node app serves the recorder, API and
Scalar docs on one origin. It sends audio to a separate TinyASR Service process over HTTP.

## Run the prebuilt image

From a checkout, use the image override to pull the web app and gateway from GitHub Container Registry.
The speech engine and model cache stay the same.

```sh
docker compose -f compose.yaml -f compose.ghcr.yaml up --pull always --no-build --wait --wait-timeout 360
```

This uses `ghcr.io/escalay/tinyasr-stack:latest` for Linux AMD64 or ARM64. For repeatable deployments,
set `TINYASR_IMAGE` to `ghcr.io/escalay/tinyasr-stack@sha256:<index-digest>` from the
[image release summary](https://github.com/escalay/tinyasr-stack/actions/workflows/image-release.yml).
Pin `SPEECH_WORKER_IMAGE` to the worker digest from the same run. Its rolling tag is `worker-latest`.
Use the same two `-f` arguments for updates and shutdown.

If you renamed an existing checkout, keep the old Compose project name with `COMPOSE_PROJECT_NAME=tinyasr`
to reuse its containers and model cache. An existing custom project name also works.

## Configuration

Set these variables in the shell that runs Compose. Keep the same settings for each start or update.

| Variable | Default | Use |
| --- | --- | --- |
| `TINYASR_PORT` | `8080` | Host port on the loopback interface. The container always listens on 8080. |
| `ASR_CPU_THREADS` | `4` | Inference threads per model. Lower this on a small or busy host. |
| `AUTH_MODE` | `local` | Use `access` behind Cloudflare Access. |
| `PUBLIC_ORIGIN` | `http://localhost:<TINYASR_PORT>` | The site origin, without a path. Access mode requires HTTPS. |
| `ACCESS_TEAM` | unset | Team subdomain, such as `example` for `example.cloudflareaccess.com`. |
| `ACCESS_AUD` | unset | Application audience from the Access dashboard. |
| `TINYASR_API_KEY` | unset | Optional shared credential between app and engine. Compose passes it to both. Keep it out of browser code. |

For a separate deployment of the app image, set `TINYASR_URL` to the engine origin, without `/v1`.
Compose uses `http://engine:9000`. A Node process outside Docker defaults to `http://127.0.0.1:9000`
and listens on `127.0.0.1:8080`. The app image sets `LISTEN_HOST=0.0.0.0` inside the container.
Keep the published host port on loopback.

## Remote access with Cloudflare

1. Put a Cloudflare Access self-hosted application in front of the **entire hostname**. Restrict its policy to the people who may transcribe audio. Record the team name and application audience.
2. Configure a tunnel or reverse proxy to reach `http://127.0.0.1:8080` on the Docker host. Preserve the Access assertion and the browser's Origin header. Keep the engine port unpublished.
3. Start the stack with your actual hostname, team and audience. These values are examples.

```sh
export AUTH_MODE=access
export PUBLIC_ORIGIN=https://speech.example.org
export ACCESS_TEAM=example
export ACCESS_AUD=your-application-audience
docker compose up --build --wait --wait-timeout 360
```

4. In a private browser window, check that `/app/` and `/docs` require sign-in. Sign in, open the recorder and test a short clip. A direct, unsigned request to the app port for `/app/` should return 401.

The app verifies the [Access assertion](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/authorization-cookie/validating-json/)
against the team and audience. Access mode also checks the origin of uploads. The browser sends the session
automatically. The engine key authenticates the app to the engine only.

Remote audio travels through the configured proxy. Use HTTPS for the browser microphone. If you use a
reverse proxy, allow 8 MiB multipart requests and disable response buffering for server-sent events.

## Operations

Compose sets `SPEECH_WORKER_URL=http://worker:9010`. Keep that port internal. The worker shares the
optional API key, runs one job at a time and uses a separate 3 GiB memory limit. Its first use downloads
about 486 MB for Whisper Small or 31 MB for speaker detection, plus the required TinyASR pack for
TinyASR speaker mode. The `speech-cache` volume persists these files. If a proxy buffers responses,
disable buffering for streaming and allow enough time for model loading and CPU inference.

The services use read-only root filesystems. The engine caches language packs, language detection,
voice activity detection and paragraph models under `/root/.cache/tinyasr` in the `models` volume.
The default limits are 512 MiB for the app, 2 GiB for the engine and four simultaneous recognition requests.
The engine uses the English, Arabic and German packs. The UI and request validation expose those languages.

```sh
docker compose ps
docker compose logs --tail 60 engine worker app
curl -fsS http://localhost:8080/api/health
```

The HTTP health route checks the app. Compose checks both inference services independently. To exercise all three,
run the [smoke check](../CONTRIBUTING.md#test-the-stack). To update a checkout with no local edits,
run `git pull --ff-only` and repeat the Compose start command.

| Symptom | Check |
| --- | --- |
| The app waits for the engine | Follow `docker compose logs -f engine`. The initial model downloads require access to Hugging Face. |
| Port 8080 is busy | Set `TINYASR_PORT=9090` before starting and open `http://localhost:9090/app/`. |
| Microphone unavailable | Use localhost or HTTPS, then allow microphone access in browser and OS settings. |
| 401 or 403 | Check the sign-in, audience and exact public origin. Local mode accepts loopback hosts only. |
| 413 | Split or compress the file. The 8 MiB limit includes multipart overhead. |
| 503 | Check the engine health, the shared credential if configured, and the number of active uploads. |
