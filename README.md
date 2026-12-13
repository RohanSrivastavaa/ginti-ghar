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

**Time saved, an estimate only.** Simulations suggest Ginti could shorten a household visit by about 3.6 minutes (range −0.5 to 8.7 minutes, −4% to 54%); the real saving still has to be measured in a timed visit. This is a model estimate from simulated households, not a field measurement. [How it was worked out](docs/timing.md)

## New in the finale build

- **Consent first.** The family says yes before the microphone starts. If they say no, the enumerator types.
- **The exact words behind every answer.** Each answer carries the family's own words, and our code checks that they were really said. Tap an answer to see them and who said them.
- **Answers checked against each other.** 18 rules, like the edit checks in census software: age at marriage above the age, a parent less than 12 years older than their child, two heads of household, one Aadhaar number on two people. A failed rule turns the answer red and says why.
- **Long numbers hidden.** ID numbers said as digits, in Hindi pairs, in Punjabi digit words or digit by digit in Kannada are swapped for markers before the conversation reaches the language model, and put back afterwards.
- **Show the working.** "How this answer was made" shows what the model was given and a tick or a cross for each check our code ran.
- **Approve, then finish.** The enumerator approves each member, red answers first, and exports the sheet.
- **A bad network is handled.** A slow connection is said on screen, and a stalled request is given up and sent again.
- **Answers as Claude writes them.** Each answer reaches the sheet, already checked, as soon as Claude has written it. It has a dashed border until the whole reply comes, and only the whole reply is saved.
- **Instant answers on the phone.** Easy answers, such as a name, an age or a relation, are filled on the phone the moment they are heard, with no network and at no cost. They are only shown, never saved, and Claude's reply replaces them. With no connection they say "Heard offline". [More](docs/quick.md)
- **A second look at green answers.** A small model, learned from the lab's scored answers, gives each green answer heard in the visit a risk that it is wrong. A risky answer turns red and says why. It only ever adds a red mark. The data is simulated. Over all 413 lab runs, tested on households it never saw, with its settings chosen without them, the model would cut silent errors from 145 to 83. Most of the gain is one pattern, which a rule written by hand also catches. [More](docs/risk.md)
- **Quicker to the sheet.** Most clips go up once instead of twice. The server gets Claude and Sarvam ready as the mic starts, and keeps their connections open. Claude writes a leaner reply, with the answers first. [More](docs/speed.md)
- **A printed census schedule.** The 40 items of the gazette in order, one A4 page per person, with questions that do not apply in grey and answers to check in red. Every page says it is a practice copy.
- **A sample household.** `/?showcase=1` opens a filled sheet that shows each check once, with no keys and no connection.
- **Kannada.** With the screen in Kannada, the demo button plays a Kannada visit. The instant answers understand Kannada too.
- **Safe offline.** Every module the app loads, and the Hindi and Punjabi text, is kept on the phone, so the app opens again with no connection. A clip waiting on the phone is kept until Claude has read it.
- **Live words, opt-in.** With `?stt=live`, the microphone streams to Sarvam as it records, and words show in grey while people talk. [More](docs/live.md)
- **Easier to read and tap at arm's length.** Red and green answers differ in shape as well as colour. An approved member's answers open read only.
- **A check before a demo.** One command says, check by check, whether a copy is ready (below).

## Try it in two minutes

1. Open [gintighar.starksi.dev](https://gintighar.starksi.dev) and tap **Try it**.
2. The enumerator's side is automated: the phone asks the questions aloud.
3. Answer normally, as a member of the family, in Hindi, English, Kannada or a mix. The census sheet fills as you speak. If no microphone is available, the answers can be typed instead.

## The problem

India's next Census is its first digital one: 31 lakh enumerators and supervisors, and 40 questions for every member of every household, typed on a phone while the family talks. At the doorstep, the enumerator has to type and listen at the same time.

## What it does

- Listens to the enumerator and the family talk normally. It is built for 22 Indian languages, with English mixed into the same sentence.
- Fills all 40 census questions for every member as they speak, and tells voices apart.
- Lists only what is still missing, ready to read out.
- Marks unsure answers in red, says why when answers do not agree, and never repairs an ID number.
- Works offline: it records during the visit and fills the sheet once the phone is back online.

## Languages

- **Built for 22 Indian languages.** Sarvam's speech to text covers all 22, with English mixed in, and Claude reads what it writes.
- **The screens come in English and 22 Indian languages.** Hindi and Punjabi were written by hand. The other 20 are machine translations.
- **Tried so far:** Hindi, English and Kannada in the app, and Punjabi, Bhojpuri, Haryanvi and Marwari in the test lab.
- **Numbers said as words** are hidden in Hindi, Punjabi, Kannada and English. The server's own backup speech model is Hindi only.

## Who it is for

The census is the first door. The same visit, a worker filling a form at someone's door, happens every month.

- **31 lakh** census enumerators and supervisors.
- **10.4 lakh** ASHA health workers, who keep registers about the people in each home.
- **13.3 lakh** anganwadi workers, who record mothers and children, home by home.
- **17.4 lakh** Bank Mitras (business correspondents), who open accounts at the doorstep.

Each one is a new form on the same listener. The census form is the one built today.

Sources: PIB, 25 April 2026 (31 lakh). Government factsheets of August and September 2026, as reported (10.40 lakh ASHAs, 13.31 lakh anganwadi workers). Finance Ministry in Parliament, as reported on 3 August 2026 (17.36 lakh business correspondents on 17 July 2026).

## Run it

```bash
docker compose up --build
```

Open http://localhost:8080. It starts with no keys and plays a demo visit.

## Keys (optional)

Copy `.env.example` to `.env`.

- `ANTHROPIC_API_KEY`: fills the sheet from live speech.
- `SARVAM_API_KEY`: speech to text for 22 Indian languages, with English mixed in. Without it, an open model on the server handles Hindi.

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

### Switches on the address

Add these to the app's address, as in `http://localhost:8080/?stt=live`.

- `?vad=room`: the phone learns how loud the room is to find pauses, and keeps soft talk, instead of using fixed levels. This phone remembers it. `?vad=fixed` goes back to the fixed levels, which are the default.
- `?stt=live`: live words. Where the copy has Sarvam, the microphone streams to Sarvam's real-time speech to text, and words show in grey while people talk. Without it, the app records clips as before. If live words fail, the clips carry the words and nothing said is lost. Sarvam is paid for the whole time the mic is open, silence included: about ₹7.35 for 15 minutes. It has not been tried on a phone. [More](docs/live.md)

### Going back to the earlier reply format

The server asks Claude for the lean reply format, which puts the answers first. To go back to the earlier format:

```bash
EXTRACT_FORMAT=current npm start
# or with Docker Compose, after stopping the running app:
docker compose run --rm --service-ports -e EXTRACT_FORMAT=current app
```

## How it works

1. The phone records short clips, cut at pauses.
2. Open models on our server cut each clip into turns and tell the voices apart.
3. Each turn becomes text, through Sarvam or an open Hindi model on our server. Where it can, the server fetches the words in the same trip, so most clips go up once.
4. The phone fills the easy answers at once, on its own. They are only shown until Claude answers.
5. Our code hides long numbers.
6. Claude suggests answers, each with the family's exact words. Each answer comes as soon as it is written, and only the whole reply is saved.
7. Our code checks every answer: the words were said, the digits were heard and are the right length, the Aadhaar check digit adds up, and the answers agree with each other. A small model learned in our test lab can turn a green answer red too.
8. The sheet shows green or red. Our code decides what is still missing and who each question applies to, and the enumerator asks, then approves.

Steps 3 and 6 use outside services. The other six are our own code, and open models we run ourselves.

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

461 tests, with no keys needed.

Wispr Flow was used for dictation while building Ginti घर.

---

© 2026 Team Sriyaape. All rights reserved.
