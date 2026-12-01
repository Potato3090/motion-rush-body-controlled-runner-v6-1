"""Render the original North Quay Rush brass-and-breakbeat game loop."""
from array import array
from math import exp, pi, sin, sqrt, tanh
from pathlib import Path
from random import Random
from tempfile import TemporaryDirectory
import subprocess
import wave

ROOT = Path(__file__).resolve().parents[1]
RATE = 32000
BEAT = RATE * 60 / 128
BARS = 16
FRAMES = round(BARS*4*BEAT)
left, right = array('f',[0])*FRAMES, array('f',[0])*FRAMES
rng = Random(26012026)


def place(start_beat, seconds, gain, pan, signal):
    start = round(start_beat*BEAT)
    pan_l,pan_r = sqrt(.5-pan*.5)*gain,sqrt(.5+pan*.5)*gain
    for frame in range(round(seconds*RATE)):
        t = frame / RATE
        value = signal(t)*min(1,(seconds-t)/.018)
        slot = (start+frame)%FRAMES
        left[slot] += value*pan_l
        right[slot] += value*pan_r


def freq(midi):
    return 440 * 2**((midi-69)/12)


def brass(note, color=1):
    f = freq(note)
    def signal(t):
        theta = 2*pi*f * (t + .0007*sin(2*pi*4.4*t))
        attack = min(1,t/.024)
        body = sin(theta) + color*(.49*sin(2*theta+.22)+.27*sin(3*theta-.21)+.16*sin(theta*4))
        breath = sin(theta*1.003-.1) * .24
        return attack * (body+breath) * (.54*exp(-t*3.1)+.46*exp(-t*10))
    return signal


def bass(note):
    f = freq(note)
    def signal(t):
        theta = 2*pi*(f*t+1.4*(1-exp(-t*18)))
        return min(1,t/.014)*exp(-t*3.7)*(.85*sin(theta)+.19*sin(2*theta)+.11*sin(3*theta))
    return signal


def filtered_noise(slow, fast, decay):
    low, high = 0, 0
    def signal(t):
        nonlocal low, high
        noise = rng.random()*2-1
        low = slow*low+(1-slow)*noise
        high = fast*high+(1-fast)*noise
        return (high-low)*min(1,t/.004)*exp(-t*decay)
    return signal


def kick(t):
    phase = 2*pi*(45*t+4.4*(1-exp(-t*12)))
    return min(1,t/.005)*exp(-t*14)*(.86*sin(phase)+.12*sin(2*phase))


def rim(t):
    return min(1,t/.005)*(exp(-t*21)*sin(2*pi*181*t)*.49+
                           exp(-t*43)*sin(2*pi*353*t)*.19)


def lead(note):
    f = freq(note)
    def signal(t):
        theta = 2*pi*f*t
        return min(1,t/.019)*exp(-t*4)*(.75*sin(theta)+.17*sin(theta*2)+
                                      .13*sin(theta+.2*sin(theta*3)))
    return signal


# Tonal center D, with a bright major lift at the end of each phrase.
progression = [
    (38,(53,57,60,64)),(34,(53,58,62,65)),(41,(53,57,60,65)),(36,(52,55,60,62)),
    (38,(53,57,60,65)),(43,(53,58,62,67)),(34,(53,57,58,62)),(36,(52,55,60,64)),
]
hooks = [
    (0.50,74),(0.76,77),(1.54,81),(2.77,79),(3.10,77),(4.62,74),(5.13,77),
    (6.51,84),(7.30,81),(8.50,72),(8.77,77),(9.53,79),(10.32,81),(11.61,77),
    (12.52,76),(13.24,79),(14.79,72),(15.27,74),(16.50,74),(16.76,77),(17.53,81),
    (18.33,86),(19.08,81),(20.51,79),(21.31,77),(22.55,74),(23.09,79),
    (24.07,77),(24.83,74),(26.53,82),(27.08,81),(28.52,79),(29.20,76),(31.21,74),
    (32.53,74),(33.01,77),(33.79,81),(35.04,79),(36.53,74),(37.01,77),(38.53,84),
    (39.30,81),(40.53,72),(41.02,77),(41.80,79),(42.55,81),(44.53,76),(45.22,79),
    (46.70,74),(48.05,86),(48.81,81),(49.55,79),(50.84,77),(52.51,79),(53.23,82),
    (54.52,77),(56.55,74),(57.08,77),(58.28,82),(59.11,81),(60.53,79),(61.24,76),(63.19,74),
]
for bar in range(BARS):
    beat=bar*4
    root, chord=progression[bar%8]
    bassline=[(0,root,.31,.255),(.56,root,.19,.175),(1.49,root+12,.17,.168),
              (2,root,.36,.225),(2.79,root+7,.20,.153),(3.54,root+10,.19,.157)]
    for offset,note,length,gain in bassline:
        place(beat+offset,length,gain,0,bass(note))
    for offset in (0,1.52,2,2.77):
        place(beat+offset,.23,.27,0,kick)
    if bar%4==3:
        place(beat+3.74,.19,.19,0,kick)
    for offset in (1,3):
        place(beat+offset,.19,.19,.03,rim)
        place(beat+offset+.006,.14,.25,-.13,filtered_noise(.962,.48,29))
    for offset in (.52,1.09,1.54,2.54,3.54,3.78):
        place(beat+offset,.091,.077 if offset==2.54 else .045,.28,filtered_noise(.78,.28,34))
    for offset,length in [(0,.255),(1.68,.17),(2.47,.29),(3.37,.19)]:
        if bar%4==3 and offset>2.9:
            continue
        for part,note in enumerate(chord):
            pan=(part-1.6)*.27
            place(beat+offset+part*.012,length,.052 if part==3 else .047,pan,brass(note))
    if bar%4==3:
        for i in range(3):
            place(beat+3.0+i*.25,.105,.115,.16*(i-1),rim)

for step,note in hooks:
    place(step,.25,.109,.13,lead(note))
    place(step+.039,.17,.038,-.32,brass(note-12,.68))
    place(step+.36,.17,.020,.41,lead(note))

with TemporaryDirectory() as work:
    source=Path(work)/'north-quay-rush.wav'
    pcm=array('h')
    for l,r in zip(left,right):
        pcm.extend((round(tanh(l*1.36)*32760),round(tanh(r*1.36)*32760)))
    with wave.open(str(source),'wb') as f:
        f.setparams((2,2,RATE,0,'NONE','not compressed'))
        f.writeframes(pcm.tobytes())
    subprocess.run(['ffmpeg','-loglevel','error','-y','-i',str(source),
                    '-c:a','libmp3lame','-b:a','112k',
                    str(ROOT/'public'/'assets'/'north-quay-rush.mp3')],check=True)
