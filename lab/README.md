# The test lab

One lucky demo proves little, so the app is tested on many households, each with an answer key, and every answer is scored.

## What it does

1. **Writes a household.** Claude writes a doorstep conversation from a short brief (region, family size, hard cases such as a corrected age), and in a separate call writes the answer key. [`scenario.js`](scenario.js)
2. **Voices it.** Each person gets a voice, and the visit is built with pauses, people talking over each other, home noise, and a phone across the room. [`synth.js`](synth.js), [`audio.js`](audio.js)
3. **Hears it several ways.** The true script, speech to text on the clean, noisy and far audio, and the open Hindi model on our own server. [`transcripts.js`](transcripts.js)
4. **Runs the app.** The app's own extraction code, unchanged, fills a sheet from each version, a few turns at a time as in a real visit. [`replay.js`](replay.js)
5. **Scores every answer.** Right and green, right but red, wrong and red (caught), wrong and green (a silent error, the one that matters most), or left empty. [`score.js`](score.js)
6. **Reports.** Headline numbers with 95% intervals from resampling whole households. [`report.js`](report.js)

A spending limit is checked before every call. [`ledger.js`](ledger.js)

## Results

142 simulated households, 26 of them voiced.

- From the script: 99.0% of filled answers right, and 59 of 7,734 answers shown as sure were wrong (0.76%).
- From audio with home noise: 98.5% right.
- From audio with the phone across the room: 98.0% right.

## One household

[`example/household.json`](example/household.json) is one of the 142: the brief, the people, the conversation and the answer key.

## Run it

```bash
node --env-file=.env lab/run.js 40 3
```

It needs `ANTHROPIC_API_KEY` and `ELEVENLABS_API_KEY`, and `ffmpeg` for the audio. Results are written to `lab/runs/`.
