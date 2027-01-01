import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import {
  ArrowDownTrayIcon,
  ArrowUpTrayIcon,
  CheckIcon,
  ChevronDownIcon,
  ClipboardDocumentIcon,
  LanguageIcon,
  LockClosedIcon,
  MicrophoneIcon,
  StopIcon,
  TrashIcon,
  XMarkIcon,
} from '@heroicons/react/16/solid'
import brand from '../brand/brand.js'
import type { Language } from './transcription.js'
import { useTranscription } from './useTranscription.js'
import { Waveform } from './Waveform.js'
import './style.css'

const clock = (seconds: number) => {
  const hh = Math.floor(seconds / 3600)
  return [...(hh ? [hh] : []), Math.floor(seconds / 60) % 60, seconds % 60]
    .map((part) => String(part).padStart(2, '0'))
    .join(':')
}

const status = {
  ready: 'Ready to record',
  requesting: 'Waiting for microphone',
  recording: 'Listening',
  uploading: 'Transcribing file',
  finishing: 'Finishing transcript',
  complete: 'Complete',
}

const App = () => {
  const {
    mode,
    seconds,
    fileName,
    levels,
    text,
    draft,
    transcript,
    error,
    language,
    setLanguage,
    model,
    setModel,
    speakers,
    setSpeakers,
    advanced,
    start,
    stop,
    clear,
    busy,
  } = useTranscription()
  const file = useRef<HTMLInputElement>(null)
  const scroll = useRef<HTMLElement>(null)
  const follow = useRef(true)
  const confirm = useRef<HTMLDialogElement>(null)
  const [copyResult, setCopyResult] = useState<{ value: string; ok: boolean } | null>(null)
  const copied = copyResult?.value === transcript && copyResult.ok
  const copyError = copyResult?.value === transcript && !copyResult.ok
  const [dragging, setDragging] = useState(false)
  const count = transcript
    .replace(/^(Speaker \d+|Unknown): /gm, '')
    .trim()
    .split(/\s+/)
    .filter(Boolean).length
  const recording = mode === 'recording'
  const upload = useEffectEvent((recording: File) => {
    if (!busy) void start(recording)
  })

  useEffect(() => {
    const over = (event: DragEvent) => {
      if (!event.dataTransfer?.types.includes('Files')) return
      event.preventDefault()
      setDragging(!busy)
    }
    const leave = (event: DragEvent) => {
      if (!event.relatedTarget) setDragging(false)
    }
    const drop = (event: DragEvent) => {
      event.preventDefault()
      setDragging(false)
      const selected = event.dataTransfer?.files[0]
      if (selected) upload(selected)
    }
    window.addEventListener('dragover', over)
    window.addEventListener('dragleave', leave)
    window.addEventListener('drop', drop)
    return () => {
      window.removeEventListener('dragover', over)
      window.removeEventListener('dragleave', leave)
      window.removeEventListener('drop', drop)
    }
  }, [busy])

  useEffect(() => {
    const box = scroll.current!
    if (follow.current || !transcript) box.scrollTop = box.scrollHeight
  }, [transcript])
  useEffect(() => {
    if (!copyResult) return
    const timer = window.setTimeout(() => setCopyResult(null), copyResult.ok ? 1800 : 5000)
    return () => clearTimeout(timer)
  }, [copyResult])

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(transcript)
      setCopyResult({ value: transcript, ok: true })
    } catch {
      setCopyResult({ value: transcript, ok: false })
    }
  }
  const download = () => {
    const link = document.createElement('a')
    link.href = URL.createObjectURL(new Blob([transcript + '\n'], { type: 'text/plain;charset=utf-8' }))
    link.download = brand.name + '-' + new Date().toISOString().slice(0, 19).replaceAll(':', '-') + '.txt'
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 1000)
  }

  return (
    <>
      <header className="masthead">
        <div className="frame flex items-center justify-between">
          <a href="/" aria-label="Homepage" className="flex items-center gap-2.5">
            <span className="mark" aria-hidden="true" />
            <span>{brand.title}</span>
          </a>
          <a href="/docs" className="docs-link" target="_blank" rel="noopener">
            API docs
          </a>
        </div>
      </header>
      <main className="frame">
        <div className="title-row flex flex-wrap items-center justify-between gap-3">
          <h1>Live transcription</h1>
          <div className="languages">
            <LanguageIcon />
            <select
              aria-label="Spoken language"
              name="language"
              disabled={busy}
              value={language}
              onChange={(event) => setLanguage(event.target.value as Language)}
            >
              <option value="auto">Auto-detect</option>
              <option value="en" lang="en">
                English
              </option>
              <option value="ar" lang="ar">
                العربية
              </option>
              <option value="de" lang="de">
                Deutsch
              </option>
            </select>
            <ChevronDownIcon />
          </div>
        </div>

        <div className="options">
          <div className="flex items-center gap-2">
            <label htmlFor="engine">Final transcript</label>
            <div className="languages">
              <select
                id="engine"
                name="engine"
                disabled={busy}
                value={model}
                onChange={(event) => setModel(event.target.value === 'whisper-small' ? 'whisper-small' : 'tinyasr')}
              >
                <option value="tinyasr">TinyASR</option>
                <option value="whisper-small">Whisper Small</option>
              </select>
              <ChevronDownIcon />
            </div>
          </div>
          <label className="flex items-center gap-2">
            <input
              name="speakers"
              type="checkbox"
              checked={speakers}
              disabled={busy}
              onChange={(event) => setSpeakers(event.target.checked)}
            />
            Label speakers
          </label>
        </div>
        <p className="hint">
          {advanced
            ? 'TinyASR drafts live. The final pass runs after Stop. Recording stops at four minutes. Files can be up to ten minutes.'
            : 'Fast drafts while you speak. Short recordings get a final pass when you stop.'}
        </p>
        <section className="recorder" aria-label="Recording controls" data-busy={busy} data-drag={dragging}>
          <div className="flex items-center justify-between gap-3">
            <output className="state flex min-w-0 items-center gap-2.5">
              <span className="dot shrink-0" />
              <span className="truncate">
                {dragging ? 'Drop to transcribe' : status[mode]}
                {fileName && !dragging ? ' — ' + fileName : ''}
              </span>
            </output>
            <time className="timer shrink-0" aria-label="Duration">
              {clock(seconds)}
            </time>
          </div>
          <Waveform levels={levels} listening={recording || mode === 'finishing'} />
          <div className="controls flex items-center justify-center gap-4">
            {!busy ? (
              <>
                <button type="button" className="primary" onClick={() => void start()}>
                  <MicrophoneIcon />
                  {transcript ? 'Record more' : 'Start recording'}
                </button>
                <button type="button" className="upload" onClick={() => file.current?.click()}>
                  <ArrowUpTrayIcon />
                  Upload file
                </button>
              </>
            ) : (
              <button type="button" className="primary" onClick={() => void stop()}>
                {recording ? (
                  <>
                    <StopIcon />
                    Stop recording
                  </>
                ) : (
                  <>
                    <XMarkIcon />
                    Cancel
                  </>
                )}
              </button>
            )}
            <input
              type="file"
              name="recording"
              aria-label="Select a recording"
              hidden
              ref={file}
              accept="audio/*,video/*,.mp3,.m4a,.mp4,.ogg,.wav,.webm,.flac,.opus"
              onChange={(event) => {
                const selected = event.target.files?.[0]
                event.target.value = ''
                if (selected) void start(selected)
              }}
            />
          </div>
        </section>

        {(error || copyError) && (
          <p className="alert" role="alert">
            {copyError ? 'Copy failed. Select the text or download a copy.' : error}
          </p>
        )}
        <section aria-labelledby="transcript-title" className="paper">
          <div className="toolbar flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-3">
              <h2 id="transcript-title">Transcript</h2>
              <span className="word-count">
                {count} {count === 1 ? 'word' : 'words'}
              </span>
            </div>
            <div className="actions flex items-center gap-1">
              <button
                type="button"
                disabled={!transcript}
                onClick={copy}
                aria-label={copied ? 'Copied' : 'Copy'}
                title="Copy transcript"
              >
                {copied ? <CheckIcon /> : <ClipboardDocumentIcon />}
                <span>{copied ? 'Copied' : 'Copy'}</span>
              </button>
              <button
                type="button"
                disabled={!transcript}
                onClick={download}
                aria-label="Download"
                title="Download text file"
              >
                <ArrowDownTrayIcon />
                <span>Download</span>
              </button>
              <button
                type="button"
                disabled={!transcript || busy}
                className="clear"
                aria-label="Clear transcript"
                title="Clear transcript"
                onClick={() => confirm.current?.showModal()}
              >
                <TrashIcon />
              </button>
            </div>
          </div>
          <section
            className="transcript"
            ref={scroll}
            aria-label="Transcript text"
            onScroll={(event) => {
              const box = event.currentTarget
              follow.current = box.scrollHeight - box.clientHeight - box.scrollTop < 44
            }}
          >
            {!transcript ? (
              <div className="empty">
                <div className="lines" aria-hidden="true">
                  <i />
                  <i />
                  <i />
                </div>
                <p>
                  {busy
                    ? recording
                      ? 'Listening for speech…'
                      : status[mode] + '…'
                    : 'Your transcript will appear here.'}
                </p>
                {!busy && <p>Speak into your microphone or drop an audio file up to 8 MB.</p>}
              </div>
            ) : (
              <div className="words" dir="auto">
                <div aria-live="polite" aria-relevant="additions text">
                  {text}
                </div>
                {draft && (
                  <div dir="auto" className="draft">
                    {draft}
                  </div>
                )}
              </div>
            )}
          </section>
        </section>
        <p className="privacy flex items-start justify-center gap-2">
          <LockClosedIcon />
          Transcripts stay in this tab. Download a copy before closing it.
        </p>
      </main>
      <dialog ref={confirm} aria-labelledby="clear-title">
        <h2 id="clear-title">Clear this transcript?</h2>
        <p>This removes the text from this tab. Download a copy first if you need it.</p>
        <div className="flex items-center justify-end gap-4">
          <button type="button" onClick={() => confirm.current?.close()}>
            Cancel
          </button>
          <button
            type="button"
            className="primary"
            onClick={() => {
              confirm.current?.close()
              follow.current = true
              clear()
            }}
          >
            Clear transcript
          </button>
        </div>
      </dialog>
    </>
  )
}

createRoot(document.getElementById('root')!).render(<App />)
