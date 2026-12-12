# Ginti घर

[![tests](https://github.com/RohanSrivastavaa/ginti-ghar/actions/workflows/test.yml/badge.svg)](https://github.com/RohanSrivastavaa/ginti-ghar/actions/workflows/test.yml)

Talk with the family, and the Census sheet fills itself.

![Ginti घर playing its demo visit](docs/demo-visit.jpg)

**[Try it live](https://gintighar.starksi.dev)** · **[Watch the video](https://youtu.be/Gw0pV6BMl3Y)**

Built for India Runs on Voice (Scaler × Wispr Flow). This is the finale build, which continues the Round 2 prototype.

## Results

- **142 test households, every answer scored.** 99.0% of the answers the app filled were right. From audio with home noise it was 98.5%, and with the phone across the room 98.0%.
- **Wrong with no red flag: 0.76%.** That is 59 of the 7,734 answers the app showed as sure.
- **Speaker attribution accuracy: 100%.** In a six-voice conversation played into the microphone, all 22 lines were attributed to the right speaker.
- **Home trial.** Family members used it at home, and the results were consistent with the tests.

The 142 households are simulated: scripted families with answer keys, 26 of them spoken by computer voices. The lab that writes, voices, runs and scores them is in [`lab/`](lab/).

## New in the finale build

- **Consent first.** The family says yes before the microphone starts. If they say no, the enumerator types.
- **The exact words behind every answer.** Each answer carries the family's own words, and our code checks that they were really said. Tap an answer to see them and who said them.
- **Answers checked against each other.** 18 rules, like the edit checks in census software: age at marriage above the age, a parent less than 12 years older than their child, two heads of household, one Aadhaar number on two people. A failed rule turns the answer red and says why.
- **Long numbers hidden.** ID numbers said as digits are swapped for markers before the conversation reaches the language model, and put back afterwards.
- **Show the working.** "How this answer was made" shows what the model was given and a tick or a cross for each check our code ran.
- **Approve, then finish.** The enumerator approves each member, red answers first, and exports the sheet.
- **A bad network is handled.** A slow connection is said on screen, and a stalled request is given up and sent again.

## Try it in two minutes

1. Open [gintighar.starksi.dev](https://gintighar.starksi.dev) and tap **Try it**.
2. The enumerator's side is automated: the phone asks the questions aloud.
3. Answer normally, as a member of the family, in Hindi, English or a mix. The census sheet fills as you speak. If no microphone is available, the answers can be typed instead.

## The problem

India's next Census is its first digital one: 31 lakh enumerators and supervisors, and 40 questions for every member of every household, typed on a phone while the family talks. At the doorstep, the enumerator has to type and listen at the same time.

## What it does

- Listens to the enumerator and the family talk normally, in Hindi, English or a mix.
- Fills all 40 census questions for every member as they speak, and tells voices apart.
- Lists only what is still missing, ready to read out.
- Marks unsure answers in red, says why when answers do not agree, and never repairs an ID number.
- Works offline: it records during the visit and fills the sheet once the phone is back online.

## Run it

```bash
docker compose up --build
```

Open http://localhost:8080. It starts with no keys and plays a demo visit.

## Keys (optional)

Copy `.env.example` to `.env`.

- `ANTHROPIC_API_KEY`: fills the sheet from live speech.
- `SARVAM_API_KEY`: speech to text for mixed Indian languages. Without it, an open model on the server handles Hindi.

## Before a demo

```bash
node scripts/preflight.mjs                                  # the copy on this laptop, http://localhost:8080
node scripts/preflight.mjs https://gintighar.starksi.dev    # the public copy
node scripts/preflight.mjs --live                           # also one real Claude call and one speech clip
```

Each check gets a tick or a cross, and each cross says what to do. It checks:

- the server answers, and the page, the demo files and the sample household (`/?showcase=1`) load as the right kind of file;
- the keys and voiceprints, as the server reports them;
- the models folder (on this laptop only);
- the time to the server.

A `!` is a warning: a round trip above 500 ms, Claude slower than 8 seconds, or this laptop failing to reach Claude's or Sarvam's API. It exits 0 only when nothing has a cross, and it stops within 20 seconds (80 with `--live`). Without `--live`, a key marked set has not been tried. A cross for the sample household on the public copy means it runs an older build: deploy the latest main.

`--live` sends one made-up sentence to Claude and one recorded demo line to Sarvam through the server, and times the trip to both APIs. It costs money. A Claude call can cost up to about $0.20 on a cold cache in fast mode, and more if it is retried. The speech clip counts as 30 seconds against the copy's speech budget.

It never reads `.env`, and it never prints what a server or a provider sends back.

## How it works

1. The phone records short clips, cut at pauses.
2. Each clip becomes text, through Sarvam or an open Hindi model on our server.
3. Open models on our server tell the voices apart.
4. Our code hides long numbers.
5. Claude suggests answers, each with the family's exact words.
6. Our code checks every answer: the words were said, the digits were heard and are the right length, the Aadhaar check digit adds up, and the answers agree with each other.
7. The sheet shows green or red. Our code decides what is still missing and who each question applies to, and the enumerator asks, then approves.

Steps 2 and 5 use outside services. The other five are our own code, and open models we run ourselves.

Further reading: [the 40 questions](QUESTIONS.md) · [what we measured](RESEARCH.md)

## Privacy

- Try it with made-up households and made-up ID numbers.
- The server stores nothing that is said. Households stay on the phone.
- With keys set, audio goes to the speech service and the text of the conversation to the language model. ID numbers said as digits are hidden from the language model.
- Bank numbers, PINs and OTPs are never recorded.

## Tests

```bash
npm test
```

61 tests, with no keys needed.

Wispr Flow was used for dictation while building Ginti घर.

---

© 2026 Team Sriyaape. All rights reserved.
