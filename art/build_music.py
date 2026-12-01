"""Write the original laid-back instrumental loop for the North Quay stage."""
from array import array
from math import exp, pi, sin, sqrt, tanh
from pathlib import Path
from random import Random
from tempfile import TemporaryDirectory
import subprocess
import wave

ROOT = Path(__file__).resolve().parents[1]
RATE = 24000
BEAT = RATE * 60 / 89
BARS = 16
FRAMES = round(BARS*4*BEAT)
left, right = array('f',[0])*FRAMES, array('f',[0])*FRAMES
rng = Random(26012026)


def place(start_beat, seconds, gain, pan, signal):
    start = round(start_beat*BEAT)
    pan_l,pan_r = sqrt(.5-pan*.5)*gain,sqrt(.5+pan*.5)*gain
    for frame in range(round(seconds*RATE)):
        t = frame / RATE
        value = signal(t)*min(1,(seconds-t)/.048)
        slot = (start+frame)%FRAMES
        left[slot] += value*pan_l
        right[slot] += value*pan_r


def frequency(midi):
    return 440 * 2**((midi-69)/12)


def felt(note):
    f = frequency(note)
    def signal(t):
        theta = 2*pi*f*t
        body = sin(theta+.075*sin(theta*2.013)*exp(-t*9))
        return min(1,t/.024)*(body*exp(-t*1.7)+.095*sin(theta*2.008)*exp(-t*4.6))
    return signal


def bass(note):
    f = frequency(note)
    def signal(t):
        theta = 2*pi*f*t
        return min(1,t/.021)*exp(-t*2.4)*(.91*sin(theta)+.12*sin(theta*2))
    return signal


def soft_brush(decay):
    previous = 0
    def signal(t):
        nonlocal previous
        previous = .76*previous + .24*(rng.random()*2-1)
        return previous*min(1,t/.013)*exp(-t*decay)
    return signal


chords = [
    (41,(53,57,60,64,67)), (40,(52,55,59,62,67)), (38,(53,57,60,64,69)),
    (43,(53,57,59,62,67)), (36,(52,55,59,62,67)), (45,(55,59,60,64,67)),
    (38,(53,57,60,64,69)), (43,(53,57,59,62,69)),
]
melody = [(0.92,76),(3.10,72),(6.56,71),(8.62,69),(11.09,67),(13.17,69),
          (17.18,67),(19.08,72),(22.58,76),(25.12,74),(29.15,71),
          (33.09,72),(36.62,76),(39.11,79),(42.59,76),(45.06,72),
          (48.65,74),(51.12,71),(54.57,69),(57.00,67),(61.10,69)]
for bar in range(BARS):
    beat = bar*4
    root, voicing = chords[bar%len(chords)]
    for i, note in enumerate(voicing):
        place(beat+.06+i*.038,2.44,.032 if i < 3 else .020,(i-2)*.24,felt(note))
        if i >= 2 and bar%2==0:
            place(beat+2.68+i*.028,.69,.018,(2-i)*.21,felt(note))
    place(beat+.006,1.08,.138,0,bass(root-12))
    place(beat+1.68,.73,.081,0,bass(root-5))
    place(beat+2.68,.73,.108,0,bass(root-12))
    for step in (0,2.67):
        place(beat+step,.24,.082,0,
              lambda t: min(1,t/.007)*exp(-t*22)*sin(2*pi*(45*t+3.1*(1-exp(-t*10)))))
    for step in (1,3):
        place(beat+step+.021,.135,.041,.09,soft_brush(21))
    for step in (.66,1.66,2.66,3.66):
        place(beat+step,.14,.026,.26,soft_brush(15))

for step,note in melody:
    place(step,.83,.052,-.15,felt(note))
    place(step+.33,.63,.016,.43,felt(note))

with TemporaryDirectory() as work:
    source=Path(work)/'north-quay-loop.wav'
    pcm=array('h')
    for l,r in zip(left,right):
        pcm.extend((round(tanh(l*1.32)*32760),round(tanh(r*1.32)*32760)))
    with wave.open(str(source),'wb') as f:
        f.setparams((2,2,RATE,0,'NONE','not compressed'))
        f.writeframes(pcm.tobytes())
    subprocess.run(['ffmpeg','-loglevel','error','-y','-i',str(source),
                    '-c:a','libmp3lame','-b:a','80k',
                    str(ROOT/'public'/'assets'/'north-quay-loop.mp3')],check=True)
