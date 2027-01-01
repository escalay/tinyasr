import hmac
import json
import math
import os
from functools import lru_cache
from pathlib import Path
from queue import Empty, Queue
from threading import BoundedSemaphore, Thread

import av
import numpy as np
from fastapi import FastAPI, Form, Header, HTTPException, UploadFile
from fastapi.responses import PlainTextResponse, StreamingResponse
from faster_whisper import WhisperModel
from huggingface_hub import snapshot_download
from tinyasr_kit import Transcriber
from tinyasr_speakers import Diarizer
from turns import label_words

app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)
slots = BoundedSemaphore(1)
threads = int(os.getenv("ASR_CPU_THREADS", "3"))


@lru_cache(maxsize=1)
def whisper():
    revision = "536b0662742c02347bc0e980a01041f333bce120"
    names = ["config.json", "model.bin", "tokenizer.json", "vocabulary.txt"]
    folder = Path.home() / ".cache" / "whisper-small" / revision
    if not all((folder / name).is_file() for name in names):
        snapshot_download(
            "Systran/faster-whisper-small",
            revision=revision,
            local_dir=folder,
            allow_patterns=names,
        )
    return WhisperModel(
        str(folder), device="cpu", compute_type="int8", cpu_threads=threads
    )


@lru_cache(maxsize=1)
def diarizer():
    return Diarizer(threads=threads)


@lru_cache(maxsize=1)
def tiny():
    return Transcriber(["en", "ar", "de"], threads=threads)


@app.get("/health")
def health():
    return {"status": "ok"}


def recognize(audio, model, language, prompt):
    if model == "whisper-small":
        pieces, info = whisper().transcribe(
            audio,
            language=language,
            initial_prompt=prompt,
            beam_size=3,
            word_timestamps=True,
            vad_filter=True,
            condition_on_previous_text=False,
        )
        return info.language, ((s.text.strip(), s.words or []) for s in pieces)
    result = tiny().transcribe(audio, language=language, prompt=prompt)
    return result.language, [
        ("".join(w.text for w in s.words).strip(), s.words) for s in result.segments
    ]


def timestamp(value, separator):
    seconds, ms = divmod(round(value * 1000), 1000)
    minutes, seconds = divmod(seconds, 60)
    hours, minutes = divmod(minutes, 60)
    return f"{hours:02}:{minutes:02}:{seconds:02}{separator}{ms:03}"


def render(pieces, audio, language, labels, count, fmt, emit=None):
    words, segments = [], []
    for text, items in pieces:
        if not items:
            continue
        if emit and not labels:
            emit(
                {
                    "type": "transcript.text.delta",
                    "delta": (" " if segments else "") + text,
                }
            )
        segments.append(
            {
                "id": len(segments),
                "start": items[0].start,
                "end": items[-1].end,
                "text": text,
            }
        )
        for item in items:
            words.append(
                {
                    "word": (item.word if hasattr(item, "word") else item.text).strip(),
                    "start": float(item.start),
                    "end": float(item.end),
                }
            )
    if labels and words:
        segments = label_words(words, diarizer().diarize(audio, num_speakers=count))
    lines = [f"{s['speaker']}: {s['text']}" if labels else s["text"] for s in segments]
    joiner = "\n" if labels else " "
    text = joiner.join(lines)
    duration = len(audio) / 16000
    usage = {"type": "duration", "seconds": math.ceil(duration)}
    if emit:
        if labels:
            for index, line in enumerate(lines):
                emit(
                    {
                        "type": "transcript.text.delta",
                        "delta": ("\n" if index else "") + line,
                    }
                )
        emit({"type": "transcript.text.done", "text": text, "usage": usage})
        return
    if fmt == "text":
        return PlainTextResponse(text)
    if fmt in ("srt", "vtt"):
        sep = "," if fmt == "srt" else "."
        cues = [
            f"{i + 1}\n{timestamp(s['start'], sep)} --> {timestamp(s['end'], sep)}\n{lines[i]}\n"
            for i, s in enumerate(segments)
        ]
        return PlainTextResponse(
            ("WEBVTT\n\n" if fmt == "vtt" else "") + "\n".join(cues)
        )
    if fmt == "verbose_json" or labels:
        return {
            "text": text,
            "task": "transcribe",
            "duration": duration,
            "language": language or "unknown",
            "words": words,
            "segments": segments,
            "usage": usage,
        }
    return {"text": text, "usage": usage}


def stream_result(audio, model, language, prompt, labels, count):
    events = Queue()

    def produce():
        try:
            detected, pieces = recognize(audio, model, language, prompt)
            render(pieces, audio, detected, labels, count, "json", events.put)
        except (RuntimeError, ValueError, OSError):
            events.put({"type": "error", "message": "Recognition failed."})
        finally:
            slots.release()
            events.put(None)

    def consume():
        yield ": processing\n\n"
        while True:
            try:
                event = events.get(timeout=10)
            except Empty:
                yield ": processing\n\n"
                continue
            if event is None:
                return
            yield "data: " + json.dumps(event) + "\n\n"

    response = StreamingResponse(consume(), media_type="text/event-stream")
    Thread(target=produce, daemon=True).start()
    return response


def decode(source):
    resample = av.AudioResampler(format="s16", layout="mono", rate=16000)
    samples = bytearray()
    with av.open(source, mode="r", options={"protocol_whitelist": "pipe"}) as container:
        if not container.streams.audio:
            raise ValueError("Missing audio")
        for frame in container.decode(audio=0):
            for chunk in resample.resample(frame):
                samples.extend(chunk.to_ndarray().tobytes())
                if len(samples) > 600 * 32000:
                    raise HTTPException(400, "Recording exceeds ten minutes")
        for chunk in resample.resample(None):
            samples.extend(chunk.to_ndarray().tobytes())
    return np.frombuffer(samples, dtype="<i2").astype(np.float32) / 32768


@app.post("/v1/audio/transcriptions")
def transcribe(
    file: UploadFile,
    model: str = Form(),
    language: str | None = Form(None),
    authorization: str = Header(""),
    diarize: bool = Form(False),
    num_speakers: int | None = Form(None, ge=1, le=12),
    prompt: str | None = Form(None),
    response_format: str = Form("json"),
    stream: bool = Form(False),
):
    key = os.getenv("API_KEY")
    if key and not hmac.compare_digest(
        authorization.encode(), ("Bearer " + key).encode()
    ):
        raise HTTPException(401, "Authorization required")
    if model not in ("whisper-small", "tinyasr", "whisper-1") or language not in (
        None,
        "en",
        "de",
        "ar",
    ):
        raise HTTPException(400, "Unsupported model or language")
    if (file.size or 0) > 8 * 1024 * 1024:
        raise HTTPException(413, "File too large")
    if not slots.acquire(blocking=False):
        raise HTTPException(503, "Worker busy")
    streaming = False
    try:
        try:
            audio = decode(file.file)
        except (ValueError, av.FFmpegError) as exc:
            raise HTTPException(400, "Invalid recording") from exc
        if not len(audio) or len(audio) > 16000 * 600:
            raise HTTPException(400, "Expected up to ten minutes")
        if stream:
            response = stream_result(
                audio, model, language, prompt, diarize, num_speakers
            )
            streaming = True
            return response
        detected, pieces = recognize(audio, model, language, prompt)
        return render(pieces, audio, detected, diarize, num_speakers, response_format)
    finally:
        if not streaming:
            slots.release()
