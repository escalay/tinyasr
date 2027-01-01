<p align="center">
  <img src="brand/icon.svg" width="72" height="72" alt="">
</p>

<h1 align="center">TinyASR Stack</h1>

<p align="center">
  Live microphone transcripts and file uploads on your own CPU.<br>
  English, العربية and Deutsch.
</p>

<p align="center">
  <a href="https://github.com/escalay/tinyasr-stack/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/escalay/tinyasr-stack/actions/workflows/ci.yml/badge.svg?branch=main"></a>
  <a href="LICENSE"><img alt="MIT license" src="https://img.shields.io/badge/license-MIT-087762"></a>
</p>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/tinyasr-stack-dark.png">
  <img src="docs/tinyasr-stack-light.png" alt="TinyASR Stack showing a finished transcript with recording, upload, copy and download controls" width="100%">
</picture>

Start recording, watch the current phrase take shape, then copy the transcript or download it as a text file.
For an existing recording, drop it on the page. Developers can use the same server to generate subtitles,
word timings or a stream of text updates.

This project pairs a React recorder and a Hono API with [TinyASR Service](https://github.com/ahmetoner/tinyasr-service),
which runs the [TinyASR speech engine](https://github.com/dkaraush/tinyasr). The default setup needs Docker Compose,
an internet connection for the first download and a browser. It runs without a GPU or a paid transcription account.

## Run it

```sh
git clone https://github.com/escalay/tinyasr-stack.git
cd tinyasr-stack
docker compose up --build --wait --wait-timeout 360
```

Open **[the recorder](http://localhost:8080/app/)** or **[the interactive API reference](http://localhost:8080/docs)**.
The first start downloads about 103 MB of language and speech detection models in addition to the container images.
Compose waits for the engine to finish loading them. Later starts reuse the `models` volume.

To skip the local build, see [Run the prebuilt image](docs/hosting.md#run-the-prebuilt-image).
The [app image](https://github.com/escalay/tinyasr-stack/pkgs/container/tinyasr-stack) includes the recorder,
API and docs. Compose supplies the speech engine separately.

| Task | Command |
| --- | --- |
| Check all three services | `docker compose ps` |
| Follow startup | `docker compose logs -f engine worker app` |
| Stop the stack and keep the models | `docker compose down` |
| Use a different port | `TINYASR_PORT=9090 docker compose up --build --wait` |

### Record or upload

1. Choose **Auto-detect** or select English, Arabic or German. Picking the language helps with short clips.
2. Click **Start recording** and allow microphone access, or choose **Upload file**. MP3, WAV, M4A, Ogg and WebM are supported.
3. Click **Stop recording** to finish the last phrase. **Record more** appends to the transcript. Copy or download it before leaving the tab.

Choose **TinyASR** for quick results or **Whisper Small** for a second local engine. Enable **Label speakers**
to group the final text by voice. Speaker numbers apply to one recording. Simultaneous speech and brief
turns can confuse the labels. See the [benchmark and limitations](docs/benchmark.md).

TinyASR drafts live with either setting. The first request goes out after about one second of captured audio.
It sends a longer clip as you continue speaking, so earlier words can change. A pause commits the phrase.
During uninterrupted speech the recorder chooses a quiet boundary every 10–12 seconds.

File uploads use the same endpoint. The server receives the entire file first, then streams recognized segments.
The **8 MiB request limit** includes the multipart form. Split larger files at pauses. Each request uses one spoken
language. For mixed speech, record each language separately when possible.

After Stop the app rechecks the full recording for up to four minutes to repair phrase boundaries.
Longer plain TinyASR sessions keep their per-phrase results. Whisper and speaker mode stop automatically
just before four minutes and accept files up to ten minutes. Speaker labels arrive after analysis finishes.
The first request can take longer while the worker downloads models. Translation is unsupported.

## Call the API

With the stack running, replace `meeting.mp3` with a local recording.

```sh
curl -fsS http://localhost:8080/v1/audio/transcriptions \
  -F file=@meeting.mp3 \
  -F model=tinyasr \
  -F language=en
```

```json
{
  "text": "Good morning, everyone.",
  "usage": { "type": "duration", "seconds": 2 }
}
```

To receive server-sent events, use `curl -N` and set `stream=true`.

```sh
curl -fsSN http://localhost:8080/v1/audio/transcriptions \
  -F file=@meeting.mp3 \
  -F model=tinyasr \
  -F stream=true
```

Append each `transcript.text.delta` to the current draft. Replace it with the complete `text` in
`transcript.text.done` when the recording finishes.

| Option | What to send |
| --- | --- |
| Language | `language=en`, `ar` or `de`. Omit for automatic detection. |
| Subtitles | `response_format=srt` or `response_format=vtt` |
| Word timings | `response_format=verbose_json` and `timestamp_granularities[]=word` |
| Final engine | `model=whisper-small` runs faster-whisper on CPU. The default UI choice is `tinyasr`. |
| Speaker labels | `diarize=true` with either engine. Add `num_speakers=2` if known (1–12). Use `verbose_json` for word and segment speaker IDs. |
| Vocabulary | `prompt` with either engine. Only plain TinyASR supports `keywords[]` and `languages[]`. |

The OpenAI-compatible routes are `POST /v1/audio/transcriptions`, `GET /v1/models` and
`GET /v1/models/{model_id}`. Both `tinyasr` and `whisper-1` select the same TinyASR engine.
See [Scalar](http://localhost:8080/docs) for every field or download [OpenAPI](http://localhost:8080/openapi.json).

## Where the audio goes

```text
Browser or curl  ──→  app:8080  ──→  engine:9000  TinyASR
                         └────────→  worker:9010  Whisper and speaker labels
```

Compose publishes the app on `127.0.0.1` only. The engine is reachable on the Compose network.
The default local setup has **no login**. Other processes on your computer can use it.
The app keeps the transcript in the current tab and has no recording database. The engine's temporary
upload space is memory-backed. A downloaded transcript is yours to keep.

For remote use, configure HTTPS and authentication first. See [hosting, configuration and troubleshooting](docs/hosting.md)
for Cloudflare Access, model caching and service settings.

## Development

[Contributing](CONTRIBUTING.md) covers local development, tests and the Docker smoke check.
The browser lives in [web/](web/), the HTTP routes in [src/features/speech/](src/features/speech/) and the
deployment in [compose.yaml](compose.yaml).

## Credits and license

The web app and gateway are [MIT licensed](LICENSE). They use [Escalay api-kit](https://github.com/escalay/api-kit),
[Hono](https://hono.dev), [Scalar](https://scalar.com), [React](https://react.dev) and [Vite](https://vite.dev).
TinyASR Service, the speech engine and the models are separate upstream projects. See [third-party notices](THIRD_PARTY.md).
