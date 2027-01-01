import { useEffect, useRef, useState } from 'react'
import { startMicrophone } from './audio/microphone.js'
import { maxFileBytes, transcribe, type Language, type Recognition } from './transcription.js'

type Mode = 'ready' | 'requesting' | 'recording' | 'finishing' | 'uploading' | 'complete'
type Session = {
  controller: AbortController
  stop?: () => Promise<Blob | undefined>
  heard: boolean
  previous: string
  finishing: boolean
}

const messageOf = (error: unknown) => {
  if (error instanceof DOMException) {
    if (error.name === 'NotAllowedError') return 'Allow microphone access in your browser, or upload a file.'
    if (error.name === 'NotFoundError') return 'No microphone found. Connect a microphone or upload a file.'
    if (error.name === 'NotReadableError') return 'The microphone is busy. Close other recording apps and try again.'
    if (error.name === 'TimeoutError') return 'TinyASR took too long to respond. Try again with a shorter recording.'
  }
  if (error instanceof TypeError) return 'Cannot reach TinyASR. Check your connection and try again.'
  return error instanceof Error ? error.message : 'Transcription stopped. Please try again.'
}

export const useTranscription = () => {
  const [language, setLanguage] = useState<Language>('auto')
  const [mode, setMode] = useState<Mode>('ready')
  const [model, setModel] = useState<Recognition['model']>('tinyasr')
  const [speakers, setSpeakers] = useState(false)
  const advanced = model === 'whisper-small' || speakers
  const [error, setError] = useState('')
  const [seconds, setSeconds] = useState(0)
  const [fileName, setFileName] = useState('')
  const [text, setText] = useState('')
  const [draft, setDraft] = useState('')
  const transcript = [text, draft].filter(Boolean).join('\n')
  const session = useRef<Session | null>(null)
  const levels = useRef<number[]>([])

  useEffect(() => {
    const release = () => {
      session.current?.controller.abort()
      session.current = null
    }
    const hide = () => {
      release()
      setMode('ready')
    }
    window.addEventListener('pagehide', hide)
    return () => {
      window.removeEventListener('pagehide', hide)
      release()
    }
  }, [])

  const end = (active: Session, reason?: unknown) => {
    if (active !== session.current) return
    session.current = null
    active.controller.abort()
    setMode(active.heard ? 'complete' : 'ready')
    if (reason) setError(messageOf(reason))
    else if (!active.heard) setError('No speech detected. Check the language or move closer to the microphone.')
  }

  const start = async (file?: File) => {
    if (session.current) return
    if (file && file.size > maxFileBytes) return setError('Select a recording smaller than 8 MB.')
    if (file && !file.size) return setError('The selected file is empty.')
    const active: Session = { controller: new AbortController(), heard: false, previous: transcript, finishing: false }
    session.current = active
    const signal = active.controller.signal
    const preview = (value: string) => {
      if (!signal.aborted) setDraft(value)
    }
    const commit = (value: string) => {
      if (signal.aborted) return
      setDraft('')
      if (!value) return
      active.heard = true
      setText((previous) => (previous ? previous + '\n' + value : value))
    }
    setError('')
    setSeconds(0)
    setFileName(file?.name ?? '')
    levels.current = []
    if (draft) {
      setText((current) => [current, draft].filter(Boolean).join('\n'))
      setDraft('')
    }
    try {
      if (file) {
        setMode('uploading')
        const result = await transcribe(file, language, signal, preview, { model, speakers })
        if (signal.aborted) return
        setSeconds(result.seconds)
        commit(result.text)
        end(active)
      } else {
        setMode('requesting')
        active.stop = await startMicrophone({
          language,
          signal,
          draft: preview,
          commit,
          failed: (reason) => end(active, reason),
          reading: (level, time) => {
            levels.current.push(level)
            if (levels.current.length > 200) levels.current.shift()
            setSeconds(Math.floor(time))
            if (advanced && time >= 239 && active.stop && !active.finishing) void finish(active)
          },
        })
        if (!signal.aborted) setMode('recording')
      }
    } catch (reason) {
      end(active, reason)
    }
  }

  const finish = async (active: Session) => {
    if (active.finishing || !active.stop) return
    active.finishing = true
    setMode('finishing')
    const signal = active.controller.signal
    try {
      const audio = await active.stop()
      if (audio && !signal.aborted && (active.heard || advanced)) {
        const result = await transcribe(audio, language, signal, () => {}, { model, speakers })
        if (signal.aborted) return
        if (result.text) {
          active.heard = true
          setDraft('')
          setText([active.previous, result.text].filter(Boolean).join('\n'))
        } else if (active.heard) throw Error('The final pass returned no speech. The draft is still available.')
      }
      end(active)
    } catch (reason) {
      end(active, reason)
    }
  }

  const stop = async () => {
    const active = session.current
    if (!active) return
    if (mode === 'recording' && active.stop) {
      await finish(active)
    } else {
      session.current = null
      active.controller.abort()
      setMode('ready')
      setDraft('')
      setSeconds(0)
      setFileName('')
    }
  }
  const clear = () => {
    if (session.current) return
    setText('')
    setDraft('')
    setSeconds(0)
    setFileName('')
    setError('')
    setMode('ready')
  }

  return {
    mode,
    seconds,
    fileName,
    levels,
    text,
    draft,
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
    busy: mode !== 'ready' && mode !== 'complete',
    transcript,
  }
}
