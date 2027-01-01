import { execFileSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const folder = process.argv[2]
if (!folder) throw Error('Provide an output directory outside this repository.')
mkdirSync(folder, { recursive: true })
const samples = {
  en: [
    'The bakery opens at seven and closes after lunch on Fridays.',
    'Please move our meeting to Thursday morning and send the new agenda.',
    'A yellow bicycle stood outside the library while the rain fell.',
  ],
  de: [
    'Der nächste Zug nach Berlin fährt heute von Gleis sieben ab.',
    'Bitte schicken Sie mir die Unterlagen vor unserer nächsten Besprechung.',
    'Am Sonntag gehen wir zusammen auf den Markt und kaufen frisches Brot.',
  ],
  ar: [
    'يصل القطار إلى المحطة في الساعة السابعة صباحا',
    'أرسل لي تفاصيل الاجتماع قبل نهاية هذا الأسبوع',
    'ذهب الأطفال إلى المكتبة لقراءة الكتب الجديدة بعد المدرسة',
  ],
}
const voices = { en: 'Samantha', de: 'Anna', ar: 'Majed' }
const clips: { name: string; language: string; text: string; seconds: number }[] = []
for (const language of ['en', 'de', 'ar'] as const) {
  for (const [i, text] of samples[language].entries()) {
    const name = language + i
    const path = join(folder, name)
    execFileSync('say', ['-v', voices[language], '-r', '155', '-o', path + '.aiff', text])
    const pcm = execFileSync('ffmpeg', [
      '-v',
      'error',
      '-i',
      path + '.aiff',
      '-ar',
      '16000',
      '-ac',
      '1',
      '-f',
      's16le',
      '-',
    ])
    writeFileSync(path + '.pcm', pcm)
    clips.push({ name, language, text, seconds: pcm.length / 32000 })
  }
}
for (const [i, order] of [
  ['en0', 'de0', 'ar0'],
  ['ar1', 'en1', 'de1'],
  ['de2', 'ar2', 'en2'],
].entries()) {
  const parts = order.map((name) => clips.find((c) => c.name === name)!)
  clips.push({
    name: 'mix' + i,
    language: 'mixed',
    text: parts.map((p) => p.text).join(' '),
    seconds: parts.reduce((s, p) => s + p.seconds, 0) + 0.6,
  })
  const inputs = order.flatMap((name) => ['-f', 's16le', '-ar', '16000', '-ac', '1', '-i', join(folder, name + '.pcm')])
  execFileSync('ffmpeg', [
    '-v',
    'error',
    ...inputs,
    '-filter_complex',
    '[0:a]apad=pad_dur=0.3[a];[1:a]apad=pad_dur=0.3[b];[a][b][2:a]concat=n=3:v=0:a=1',
    '-f',
    's16le',
    join(folder, 'mix' + i + '.pcm'),
  ])
}
for (const clip of clips) {
  const path = join(folder, clip.name)
  execFileSync('ffmpeg', ['-v', 'error', '-f', 's16le', '-ar', '16000', '-ac', '1', '-i', path + '.pcm', path + '.wav'])
}
writeFileSync(join(folder, 'cases.json'), JSON.stringify(clips))
console.log(clips.length, 'clips', clips.reduce((n, c) => n + c.seconds, 0).toFixed(2), 'seconds')
