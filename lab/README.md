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
| ID and phone numbers heard exactly | 42 of 43 (97.7%, 92.3 to 100) | 40 of 43 (93.0%, 84.4 to 100) |
| Their digits heard in place (digit recall) | 455 of 464 (98.1%, 93.5 to 100) | 462 of 464 (99.6%, 98.6 to 100) |
| Digits added that were never said | 0 | 2 |
| Normalised word error rate (WER) | 13.9% (11.7 to 16.0) | 15.4% (13.4 to 17.4) |
| 1 minus WER | 86.1% (83.9 to 88.3) | 84.6% (82.6 to 86.6) |
| Aligned exact-match recall | 87.9% (86.1 to 89.6) | 87.4% (85.6 to 89.0) |

- **Numbers:** an ID or phone number is a run of ten or more digits in one line, said as digits or as words, one or two at a time. A start given up ("नौ आठ सात... नहीं, फिर से") is left out. A number said again, as when the enumerator reads it back, is not counted above: 5 of 6 read-backs were heard exactly on clean audio and 4 of 6 at home.
- **Exact:** a number is heard exactly when the digits heard where it was said are that number, every digit right and none added. The three missed at home are 11 digits heard for a 10-digit phone number (twice) and an Aadhaar number cut short.
- **The one missed on clean audio** is a phone number in h021. The app's own turn cutter ([`src/voiceprint.js`](../src/voiceprint.js)) kept only the first 0.35 seconds of a number said slowly in a silent room, so 9 digits were never sent to Sarvam. With room noise, the same line was cut whole and heard exactly.
- **1 minus WER can go below zero:** when more words are added than were said, as with the TV below.
- **Aligned exact-match recall:** the share of words said that the alignment pairs with the same word heard. Words added from elsewhere do not lower it.
- **By speech style (clean WER):** 5.7% for Hindi mixed with English (3 households), 7.7% for plain Hindi (3), 12 to 15% for other Hindi (7), and 16 to 24% for Bhojpuri, Haryanvi and Marwari (11). It is 19.5% for the two Punjabi households.
- **Why the dialect households score lower:** I checked 40 errors drawn at random from them by hand.
  - 11 were the same word in Latin letters ("aadhaar" for "आधार").
  - 10 were the same words written another way (spacing, abbreviations, "9वीं" for "नौवीं").
  - 7 were a dialect word written in standard Hindi ("और" for "अर").
  - 6 were in the wrong letters: Gurmukhi, Gujarati, even Bengali.
  - 6 were misheard.
- **Script (an estimate):** about a quarter of all word errors look like the same word in the other script: 26.3% on clean audio, 25.0% at home. "The same word" here means the same consonants after a rough romanisation, which can be fooled ("राम" and "rome"). In a hand check of 40 such pairs drawn at random, 39 were the same word.
- **Wrong letters:** 4.2% of words came back in letters other than Devanagari or Latin. Leaving out the two Punjabi households, where Gurmukhi is expected, it is 1.4%.

The home noise is 12 dB under the speech, as in the lab. It has no voices in it, and it is made on this machine with ffmpeg: a fan, traffic, a pressure cooker hissing and whistling, and a pan clattering. The lab's ElevenLabs noise was not kept.

**A TV talking in the room** is a harder case, run on two households (h017 and h008) with a Hindi news bulletin on the TV in place of that noise:

- At home level, all 3 ID and phone numbers were heard exactly and the aligned recall was 86.6%. Sarvam also wrote the TV down: WER 40.3%, so 1 minus WER was 59.7%.
- With the TV only 5 dB under the family and the phone across the room, none of the 3 numbers was heard exactly: 5 of 32 digits in place and 13 digits added. Recall was 62.9%, and WER 112.8%, so 1 minus WER was -12.8%.

### How it scores

Both sides are written the same way first:

- lower case, with no punctuation or dandas;
- nukta dropped, chandrabindu as anusvara, and a halant ending a word dropped;
- every number as its digits one by one, whether written as digits or said as words. Hindi words from 0 to 99 count (with "दू" for two), as do Punjabi digits and English numbers. So `98765 01234`, `नौ आठ सात...` and `बावन` for 52 compare equal.
- Not converted: hundreds ("उन्नीस सौ इकहत्तर" against "1971"), ordinals ("नौवीं" against "9वीं") and Punjabi numbers above nine. These count as errors.

The script and the transcript are lined up word by word with the fewest errors (swapped, dropped or added words). Where several line-ups have that fewest number, the one taken pairs the most words said with the same word heard. A tie still left is broken, tracing back from the end, by pairing two words before dropping one said, and dropping before adding one heard.

### Run it

```bash
node --env-file=.env lab/sarvam.js h001 h002              # clean and home
node --env-file=.env lab/sarvam.js --versions tv h017     # also: far, tv-far
node lab/sarvam.js summary                                # writes lab/runs/sarvam/summary.md, calls no API
node lab/sarvam.js rescore                                # scores the saved transcripts again, calls no API
```

It needs `SARVAM_API_KEY` and `ffmpeg`, and reads households from `lab/runs/households` (or `--from <folder>`). Results go to `lab/runs/sarvam/`. Voices and replies are kept, so a second run costs nothing.

**Spend guard:**
- Prices come from [Sarvam's pricing page](https://docs.sarvam.ai/api/getting-started/pricing): ₹2 per 1,000 characters of speech, and ₹0.49 a minute of audio heard, before GST.
- Each paid call's price, rounded up to the paisa, is written to `lab/runs/sarvam/ledger.jsonl` before the call is sent. No call is sent that would take the total past `SARVAM_BUDGET_INR` (₹50 unless set).
- Only a call Sarvam turns away with a 4xx answer is taken back out. A call whose outcome is unknown (a 5xx error, a timeout, no answer) stays charged.
- The guard is per process: two runs at once could each pass it, so run one at a time.

Everything above cost ₹142.69 at exact prices: ₹137.21 for the 26 households on clean and home (about ₹5.30 each), and ₹5.48 for the TV case, the noise bed and a first try. That run was recorded before prices were rounded up; rounded up call by call, as the guard now does, it comes to ₹157.05.
