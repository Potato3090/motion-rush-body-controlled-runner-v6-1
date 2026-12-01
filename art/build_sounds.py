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
def write_coin_light():
    """A light, muted chime with a rounded onset and little high-frequency energy."""
    frames = []
    duration = .065
    for frame in range(round(duration*RATE)):
        t = frame/RATE
        attack = min(1,t/.008)
        attack = attack*attack*(3-2*attack)
        release = min(1,(duration-t)/.021)
        release = release*release*(3-2*release)
        phase = 2*pi*392*t
        tone = .88*sin(phase)*exp(-t*27)
        color = .09*sin(phase*2.013)*exp(-t*49) + .032*sin(phase*2.78)*exp(-t*66)
        sample = .30*attack*release*(tone+color)
        frames.append(struct.pack('<h', int(sample*32760)))
    with wave.open(str(ROOT/'public'/'assets'/'cue-coin-light.wav'), 'wb') as sound:
        sound.setparams((1,2,RATE,0,'NONE','not compressed'))
        sound.writeframes(b''.join(frames))


write_coin_light()
make('impact',.46,lambda t: min(1,t/.004)*(
     .66*sin(2*pi*(45*t+4.0*(1-exp(-t*8))))*exp(-t*9)+
     .24*(rng.random()*2-1)*exp(-t*34)+.14*sin(2*pi*184*t)*exp(-t*15)))

# A short ascending, rounded equipment cue, distinct from the coin streak.
def power_cue(t):
    return sum(.40 * bell(t - start, pitch, 19, mallet)
               for start, pitch in ((0, 330), (.06, 440), (.12, 587.33)) if t >= start)


make('power', .31, power_cue)

# Short composite snap and a low, soft impulse for the board shield.
make('board-break', .31, lambda t: min(1, t / .004) * (
     .42 * sin(2*pi*(63*t+2.2*(1-exp(-t*14)))) * exp(-t*17)
     + .22 * (rng.random()*2-1) * exp(-t*33)
     + .12 * bell(t, 318, 24, mallet)))
