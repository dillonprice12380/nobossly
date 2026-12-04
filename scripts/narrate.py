"""Narrate a blog post with Kokoro, an open-weights neural voice, running locally.

    node scripts/narration.js <slug> > /tmp/script.json
    python3 scripts/narrate.py <slug> /tmp/script.json [voice]

Needs `pip install kokoro-onnx soundfile` and the model files kokoro-v1.0.onnx and
voices-v1.0.bin (github.com/thewh1teagle/kokoro-onnx releases) in $KOKORO_DIR.
Writes public/audio/blog/<slug>.mp3 and <slug>.json (length and section start times).
"""
import json, os, re, subprocess, sys
import numpy as np, soundfile as sf
from kokoro_onnx import Kokoro

slug, script = sys.argv[1], sys.argv[2]
voice = sys.argv[3] if len(sys.argv) > 3 else 'af_heart'
d = os.environ.get('KOKORO_DIR', '/tmp/tts')
k = Kokoro(os.path.join(d, 'kokoro.onnx'), os.path.join(d, 'voices.bin'))
SR = 24000
gap = lambda s: np.zeros(int(SR * s), dtype=np.float32)

def sentences(p):
    out = re.split(r'(?<=[.!?:"”])\s+(?=[A-Z0-9"“])', p)
    return [s for s in out if s.strip()]

parts, chapters, t = [], [], 0.0
sections = json.load(open(script))
for si, sec in enumerate(sections):
    chapters.append({'id': sec['id'], 'title': sec['title'], 't': round(t, 2)})
    for pi, para in enumerate(sec['paras']):
        for s in sentences(para):
            audio, sr = k.create(s, voice=voice, speed=0.97, lang='en-us')
            parts.append(audio.astype(np.float32)); t += len(audio) / SR
            parts.append(gap(0.16)); t += 0.16
        g = 0.55 if pi == 0 and si > 0 else 0.42
        parts.append(gap(g)); t += g
    parts.append(gap(0.5)); t += 0.5
    print(sec['id'], round(t, 1), flush=True)

wav = np.concatenate(parts)
out = os.path.join('public', 'audio', 'blog')
os.makedirs(out, exist_ok=True)
sf.write('/tmp/narration.wav', wav, SR)
subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-i', '/tmp/narration.wav', '-af', 'loudnorm=I=-17:TP=-1.5:LRA=9', '-ar', '24000', '-ac', '1', '-c:a', 'libmp3lame', '-b:a', '56k', os.path.join(out, slug + '.mp3')], check=True)
json.dump({'duration': round(len(wav) / SR, 2), 'voice': 'Kokoro ' + voice, 'version': 1,
           'chapters': [c for c in chapters if c['id'] not in ('top', 'end')]}, open(os.path.join(out, slug + '.json'), 'w'), indent=1)
print('done', round(len(wav) / SR, 1), 'seconds')
