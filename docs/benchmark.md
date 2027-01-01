# Speech benchmark

TinyASR was the fastest local engine on short single-language clips. Both local engines missed much
of the speech when the language changed. For a multilingual conversation, check the text against the
recording before using it. TinyASR Stack never routes recordings to an external provider automatically.

## Results

Each cell shows word errors divided by reference words, followed by median response time in milliseconds.
The [per-clip results](benchmark.json) contain counts and timings only.

| Engine | English | German | Arabic | Language changes |
| --- | --- | --- | --- | --- |
| TinyASR | 1/34, 160 ms | 1/33, 176 ms | 0/25, 264 ms | 67/92, 759 ms |
| Whisper Small INT8 | 1/34, 2,824 ms | 1/33, 2,668 ms | 2/25, 2,870 ms | 58/92, 6,005 ms |
| GPT Transcribe via OpenRouter | 0/34, 631 ms | 0/33, 645 ms | 1/25, 627 ms | 1/92, 874 ms |
| Scribe v2 via OpenRouter | 0/34, 746 ms | 0/33, 688 ms | 0/25, 733 ms | 0/92, 992 ms |

On the mixed clips TinyASR had 67 deletions and Whisper had 29. Neither hosted model had a deletion.
The transcripts of digits and spelled-out numbers count as different words. The scoring script ignores
case and punctuation, strips Arabic vowel marks and normalizes common alef forms.

## What was measured

On January 1, 2027, we generated three short sentences each in English, German and Arabic with macOS
speech synthesis. Three mixed clips concatenate those same voices in different orders with 300 ms
gaps. Total audio was 77.95 seconds. Each model saw each clip once, with the language specified for
single-language clips and automatic detection for mixed clips. The cloud calls cost $0.01114 in total.

Local calls used the evaluation worker on an Intel Core i7-6700T running Linux with a three-CPU limit.
The timing includes an SSH tunnel to the worker. We used tinyasr-kit with greedy decoding and
faster-whisper with beam size three. The first call for each German and Arabic TinyASR pack included
model loading. English and Whisper were warm. The worker peaked at 1.63 GiB, including warm-up and
a speaker-labeling check. These numbers describe this small synthetic test. They cannot establish
accuracy on real meetings, dialects, background noise or simultaneous speakers.

## Microphone and speaker checks

We replayed the same audio in Chromium against the previous and updated recorders on an Apple Silicon Mac.
Time from Start to the first nonempty draft fell from 1.47 to 1.16 seconds for a dialogue and from
1.85 to 1.17 seconds for continuous speech. Both versions kept the final words on both samples.
The final pass repaired a sentence break in the continuous sample. There were too few clips to measure
a reduction in clipped words.

Both local engines assigned the three turns in a separate two-voice recording to speakers 1, 2 and 1.
This verifies that a returning voice can keep its label within a recording. It is not a diarization
error rate or an identity check.

## Repeat the comparison

Start Compose. On macOS with Node.js 24, ffmpeg and the Samantha, Anna and Majed voices installed, use
a new directory for every run. Results already present are skipped.

```sh
samples=$(mktemp -d)
node scripts/fixtures.ts "$samples"
node scripts/benchmark.ts "$samples" tinyasr
node scripts/benchmark.ts "$samples" whisper-small
```

These commands measure the full local gateway, including the regular TinyASR service. Times can differ
from a direct worker request. To repeat the optional paid comparison, provide a capped
`OPENROUTER_API_KEY` in your environment. The following commands upload the synthetic WAVs.
Do not use a directory containing private recordings.

```sh
node scripts/benchmark.ts "$samples" openai/gpt-transcribe --allow-paid
node scripts/benchmark.ts "$samples" elevenlabs/scribe-v2 --allow-paid
```
