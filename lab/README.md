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

## Score a real visit

To score a visit you did by voice, export the spreadsheet from the app, write the true answers in a key file like [`example/real-key.example.json`](example/real-key.example.json), and run:

```bash
node lab/realscore.js ginti-ghar-households.csv key.json
```

To try it on a made-up visit: `node lab/realscore.js lab/example/real-visit.example.csv lab/example/real-key.example.json`.

It calls no API. Fields are named by their keys in `FIELDS` in [`public/schema.js`](../public/schema.js). People are matched by name, and answers by their text, both ignoring case and extra spaces. Nothing else counts as the same answer, so give every spelling you accept as a list. An Aadhaar number is compared by its last four digits, the only ones in the export, so the key needs only those. Export before checking the red answers: checking clears the marks, and every wrong answer left would then count as a silent error.

## How well Sarvam hears a household

The results above used ElevenLabs voices and ElevenLabs Scribe, but the app hears through Sarvam. [`sarvam.js`](sarvam.js) checks Sarvam itself. It voices the same 26 made-up households again with Sarvam's computer voices: Bulbul v4 Flash, a voice of the right sex and age for each person, each line in the language of its letters. It lays the lines out as `synth.js` does, then hears them the way the app does. The audio is cut into clips at pauses, each clip into turns by voice, and each turn is sent to Sarvam with the app's settings (`saaras:v4`, `codemix`). What comes back is compared with the true script.

These are Sarvam computer voices reading made-up households, not real people. The scores are for words and digits: how well Sarvam writes down what was said, not how well the app fills the sheet from it.

Results for the 26 households. The brackets are 95% intervals from resampling whole households.

| | Clean | Home noise |
|---|---|---|
| ID and phone digits heard right | 488 of 497 (98.2%, 93.8 to 100) | 495 of 497 (99.6%, 98.7 to 100) |
| Words heard right (1 minus word error rate) | 85.8% (83.7 to 88.0) | 84.3% (82.3 to 86.3) |
| Words said that were heard as said | 87.5% (85.6 to 89.6) | 87.0% (85.1 to 88.9) |
| Word errors that are only script | 25.7% (19.2 to 33.5) | 24.5% (19.6 to 30.2) |

- **By speech style:** plain Hindi scores about 92% words right, and Hindi mixed with English about 94%. Bhojpuri, Haryanvi, Marwari and Punjabi households score 76% to 84%, mostly because Sarvam writes a dialect word in standard Hindi ("और" for "अर").
- **Script:** a quarter of the errors are the same word in the other script, such as "ankit" for "अंकित" or "school" for "स्कूल". Sarvam writes names and English words in Latin letters.
- **Wrong letters:** about 1.4% of words in the Hindi households came back in Gurmukhi or Gujarati letters, when Sarvam took a dialect line for Punjabi or Gujarati.
- **The 9 digits missed on clean audio:** they are all one phone number in h021. The app's own turn cutter ([`src/voiceprint.js`](../src/voiceprint.js)) kept only the first 0.35 seconds of a number said slowly in a silent room, so 9 digits were never sent to Sarvam. With room noise, the same line was cut whole and heard exactly.

The home noise is 12 dB under the speech, as in the lab. It has no voices in it, and it is made on this machine with ffmpeg: a fan, traffic, a pressure cooker hissing and whistling, and a pan clattering. The lab's ElevenLabs noise was not kept.

**A TV talking in the room** is a harder case, run on two households (h017 and h008) with a Hindi news bulletin on the TV in place of that noise:

- At home level, Sarvam heard 86.6% of the words said and all 32 ID digits. It also wrote the TV down, so only 59.7% of words were right.
- With the TV only 5 dB under the family and the phone across the room, it heard 62.0% of the words said and 5 of 32 ID digits.

### How it scores

Both sides are written the same way first:

- lower case, with no punctuation or dandas;
- nukta dropped, chandrabindu as anusvara, and a halant ending a word dropped;
- every number as its digits one by one, whether written in digits or said as Hindi or English words from 0 to 99. So `98765 01234`, `नौ आठ सात...` and `बावन` for 52 compare equal.

ID and phone digits are numbers given four or more digits in a row. A word error is "only script" when it is the same word in Latin and Devanagari, judged by its consonants after a rough romanisation. Punjabi number words are not converted, so the two Punjabi households score a little low.

### Run it

```bash
node --env-file=.env lab/sarvam.js h001 h002              # clean and home
node --env-file=.env lab/sarvam.js --versions tv h017     # also: far, tv-far
node lab/sarvam.js summary                                # writes lab/runs/sarvam/summary.md, calls no API
```

It needs `SARVAM_API_KEY` and `ffmpeg`, and reads households from `lab/runs/households` (or `--from <folder>`). Results go to `lab/runs/sarvam/`. Every paid call is written to `lab/runs/sarvam/ledger.jsonl` with its price from [Sarvam's pricing page](https://docs.sarvam.ai/api/getting-started/pricing): ₹2 per 1,000 characters of speech, and ₹0.49 a minute of audio heard, before GST. No call is sent that would take the total past `SARVAM_BUDGET_INR` (₹50 unless set). Voices and replies are kept, so a second run costs nothing. Everything above cost ₹142.69: ₹137.21 for the 26 households on clean and home (about ₹5.30 each), and ₹5.48 for the TV case, the noise bed and a first try.
