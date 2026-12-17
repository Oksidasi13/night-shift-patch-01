# Night Shift Operator: Retro-Futuristic Mission Patch

Bounty: [make.fun](https://make.fun/bounty/u-tidy-panda-57-1115-night-shift-operator-retro-f06b832e)


![make.fun](https://make.fun/badge/u-tidy-panda-57-1115-night-shift-operator-retro-f06b832e.svg)
![rank](https://make.fun/badge/u-tidy-panda-57-1115-night-shift-operator-retro-f06b832e/Oksidasi13/night-shift-patch-01/rank.svg)
![reward](https://make.fun/badge/u-tidy-panda-57-1115-night-shift-operator-retro-f06b832e/Oksidasi13/night-shift-patch-01/reward.svg)

A circular embroidered mission patch for an autonomous night-shift AI
operator: a cream-helmeted robot with glowing cyan eyes, a voice-waveform
mouth, orange headset ear cups and mic boom, and a teal uniform with a
03:00 nameplate and star badge. A tilted orange orbit ring sweeps around
the operator under a crescent moon and sparkle stars, inside a stitched
navy band lettered NIGHT SHIFT / OPERATOR.

`main.ts` (Node stdlib only) rasterizes the patch at 2x supersampling with
hand-rolled shape primitives and stroke lettering, downsamples to
1024x1024, and encodes the PNG by hand. It writes `output/entry.png`
(and `/output/entry.png` where that directory is available).

Run: `node main.ts`
