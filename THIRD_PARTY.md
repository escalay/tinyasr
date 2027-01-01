# Third-party notices

## Code and assets

- [Escalay api-kit](https://github.com/escalay/api-kit) 1.51.1 supplies the copied parts in `src/kit/`. See the [MIT notice](licenses/api-kit.txt). This project customizes the core reference and authentication metadata.
- [Inter](https://github.com/rsms/inter) is bundled through Fontsource. See the [SIL Open Font License](licenses/inter.txt).
- [Heroicons](https://github.com/tailwindlabs/heroicons) supplies the interface icons. See the [MIT notice](licenses/heroicons.txt).
- [React and React DOM](https://github.com/facebook/react) render the recorder. See the [MIT notice](licenses/react.txt).
- [Scalar](https://github.com/scalar/scalar) renders the API reference. See the [MIT notice](licenses/scalar.txt) and [bundled notices](licenses/scalar-third-party.txt).

## Speech recognition

The worker runs [faster-whisper](https://github.com/SYSTRAN/faster-whisper) with
[Whisper Small](https://huggingface.co/Systran/faster-whisper-small). Speaker labels use
[tinyasr-speakers](https://pypi.org/project/tinyasr-speakers/), which uses sherpa-onnx,
pyannote segmentation and WeSpeaker CAM++. The worker retrieves the model files on demand.

Docker Compose pulls [TinyASR Service 0.1.0](https://github.com/ahmetoner/tinyasr-service/releases/tag/0.1.0)
as a separate image. The service and [tinyasr-kit](https://github.com/ahmetoner/tinyasr-kit) use the MIT license.
They use PyAV and FFmpeg for media decoding. See the [service documentation](https://github.com/ahmetoner/tinyasr-service#license)
for the image's dependencies.

The [TinyASR library](https://github.com/dkaraush/tinyasr) and [model packs](https://huggingface.co/TelegramMessenger/TinyASR)
are available under Apache-2.0. The engine downloads the weights on first use. Neither the engine binary nor the
weights are included in this repository.
