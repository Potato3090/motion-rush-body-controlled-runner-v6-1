"""Render Motion Rush's original short audio cues as compact local MP3 assets."""
from math import exp, pi, sin, tanh
from pathlib import Path
from random import Random
from tempfile import TemporaryDirectory
import struct
import subprocess
import wave

ROOT = Path(__file__).resolve().parents[1]
RATE = 24000


def bell(t, frequency, decay, ratios):
    attack = min(1, t / .006)
    partials = sum(weight*sin(2*pi*frequency*ratio*t)*exp(-t*decay*ratio**.55)
                   for ratio, weight in ratios)
    return attack*partials


def make(name, duration, signal):
    with TemporaryDirectory() as working:
        pcm = Path(working)/'cue.wav'
        with wave.open(str(pcm), 'wb') as file:
            file.setparams((1, 2, RATE, 0, 'NONE', 'not compressed'))
            frames = []
            for frame in range(round(duration*RATE)):
                t = frame/RATE
                tail = max(0, min(1, (duration-t)/.032))
                frames.append(struct.pack('<h', int(tanh(signal(t))*tail*32760)))
            file.writeframes(b''.join(frames))
        subprocess.run(
            ['ffmpeg','-loglevel','error','-y','-i',str(pcm),'-c:a','libmp3lame',
             '-b:a','48k',str(ROOT/'public'/'assets'/f'cue-{name}.mp3')],
            check=True,
        )


mallet = [(1,.76),(2.01,.18),(3.97,.055)]
rng = Random(26012026)
for note, frequency in [('three',392),('two',493.88),('one',587.33)]:
    make(note,.22,lambda t: .63*bell(t,frequency,16,mallet))
make('go',.39,lambda t: .44*(bell(t,783.99,13,mallet)+bell(t,1174.66,11,mallet)*.45))
# Felt mallet with almost all energy below 1 kHz.
coin_mallet = [(1,.95),(2.01,.058)]
make('coin',.34,lambda t: .47 * (bell(t,349.23,11,coin_mallet)
     + (.53*bell(t-.053,466.16,12,coin_mallet) if t>.053 else 0)))
make('impact',.46,lambda t: min(1,t/.004)*(
     .66*sin(2*pi*(45*t+4.0*(1-exp(-t*8))))*exp(-t*9)+
     .24*(rng.random()*2-1)*exp(-t*34)+.14*sin(2*pi*184*t)*exp(-t*15)))
