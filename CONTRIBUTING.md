# Contributing

Use Node.js 24 and the pnpm version pinned in `package.json`. Install from the lockfile and run the same checks as CI.

```sh
corepack enable
pnpm install --frozen-lockfile --ignore-scripts
pnpm gate
```

## Run the app from source

Start just the engine in one terminal. The development command publishes its API only on localhost.

```sh
docker compose run --rm -p 127.0.0.1:9000:9000 engine
```

In another terminal run `pnpm dev`, then open [the recorder](http://localhost:8080/app/).
The command builds the browser bundle and starts Node. Restart it after editing the UI.
For a different engine set `TINYASR_URL` to the HTTP or HTTPS origin and supply `TINYASR_API_KEY` if required.

## Test the stack

```sh
docker compose up --build --wait --wait-timeout 360
node scripts/smoke.ts
docker compose down
```

The smoke check tests local mode with one second of generated silence. To verify speech and incremental
text, pass a short English recording, for example `node scripts/smoke.ts ./voice.wav`.
It checks the stream without printing the transcript. Keep real recordings out of Git.

## Change the code

- Add tests for the behavior you change. Use `pnpm test` while iterating and `pnpm gate` before pushing.
- Run `pnpm format` to format source. After editing the brand run `pnpm exec kit brand`.
- For a kit upgrade, read `pnpm exec kit upgrading` and `pnpm exec kit diff --patch` before updating the copy.
- Check recording, Stop, uploads, copy and download on desktop and a narrow screen after UI changes.

Use a focused pull request with a Conventional Commit title. Include the checks you ran and screenshots for UI changes.
