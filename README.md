# Ginti घर

[![tests](https://github.com/RohanSrivastavaa/ginti-ghar/actions/workflows/test.yml/badge.svg)](https://github.com/RohanSrivastavaa/ginti-ghar/actions/workflows/test.yml)

Talk with the family, and the Census sheet fills itself.

**[Try it live](https://gintighar.starksi.dev)** · **[Watch the video](https://youtu.be/Gw0pV6BMl3Y)**

India's digital Census asks enumerators to listen to a family and fill a form on a phone at the same time. Ginti fills the 40-question sheet for each household member from the conversation. It flags answers in red for the enumerator to check, keeps track of what's missing, and lets the enumerator approve each person before exporting the sheet.

Built for the India Runs on Voice finale (Scaler × Wispr Flow).

![Ginti घर playing its demo visit](docs/demo-visit.jpg)

## Try it in two minutes

1. Open the live app and tap **Try it**. The phone plays the enumerator's part and asks the questions out loud.
2. Give consent to turn on the mic. Answer as a member of a made-up family in Hindi, English, Kannada or a mix. You can type if you prefer.
3. Watch the sheet fill. Tap an answer to see the words behind it, who said them, and which checks it passed. Open a red answer to see what needs checking.

You can also play a recorded visit, including a Kannada demo when the screen is set to Kannada. Open [the sample household](https://gintighar.starksi.dev/?showcase=1) to see the checks on a filled sheet.

## Who it is for

The census is the first door. The same doorstep form happens every month.

- **31 lakh** census enumerators and supervisors.
- **10.4 lakh** ASHA health workers.
- **13.3 lakh** anganwadi workers.
- **17.4 lakh** Bank Mitras (business correspondents).

Sources: PIB, 25 April 2026 (31 lakh). Government factsheets of August and September 2026, as reported (10.40 lakh ASHAs, 13.31 lakh anganwadi workers). Finance Ministry in Parliament, as reported on 3 August 2026 (17.36 lakh business correspondents on 17 July 2026).

## Results

Tested with real voices in Hindi, Hinglish and Kannada.

**Lab (142 simulated households).** On scripts, **99.0%** of filled answers were right. Of the 7,734 answers shown as sure, 59 were wrong (**0.76%**). In the audio runs, **98.5%** of filled answers were right with home noise and **98.0%** with the phone across the room. The lab used computer voices for the audio runs. [Lab results](lab/README.md#results)

**Voice matching.** All **22 lines** in a six-voice conversation played into the app's microphone went to the right speaker. [Voice tests](RESEARCH.md#telling-speakers-apart-with-open-tools-measured)

**Time and cost.** A simulation estimates **3.6 minutes saved** per household in its central scenario. Claude costs an estimated **$0.80 per household** on average in fast mode with caching, or **$0.40** at standard speed. [Time estimate](docs/timing.md) · [Cost breakdown](docs/cost.md)

## What we built

Sarvam turns speech into text across 22 Indian languages, including conversations that mix in English. Claude proposes answers with quotes from the conversation. Our code decides what to show, what to flag, and which questions still need asking.

- **Voice matching.** Open models on our server split recordings into turns and give each turn a voiceprint. The phone keeps track of voices across clips so a family can talk naturally without picking a speaker each time.
- **Checks and review.** Our code finds each quote in the transcript, checks fixed choices, and checks ID digits, length and the Aadhaar check digit. Another 18 rules catch conflicts, such as a marriage age above someone's current age or two people listed as head of household. The sheet explains the flag so the enumerator can check it with the family.
- **Risk model.** We trained a small model on scored lab answers to flag risky answers that passed the other checks. For example, a child's current class can get mistaken for the last class they passed. On simulated households held out for testing, the model cut wrong answers without a red flag from 145 to 83 and added 210 answers to review. [Risk model](docs/risk.md)
- **Offline queue and instant answers.** The app can reopen offline after it's been loaded. The phone keeps recorded clips and sends them when the connection returns. While Claude works, the phone can show simple answers such as names, ages and relationships from words it has heard. These previews are replaced by checked answers. [Instant answers](docs/quick.md)
- **Local Hindi speech.** An open Hindi speech model runs on our server as a fallback when Sarvam isn't configured.
- **Faster updates.** The server opens connections when the mic starts, and most clips upload once. Checked answers appear as Claude writes them, and the app saves the complete reply. The opt-in live mode shows words while people talk and falls back to clips if streaming fails. [Speed](docs/speed.md) · [Live words](docs/live.md)

The screens come in English and 22 Indian languages. The printed schedule follows the census question order. It puts one member on each A4 page and marks it as a practice copy. Questions that don't apply are grey, and answers to check are red. [The 40 census questions](QUESTIONS.md)

## Privacy

The mic starts after the family gives consent. If they decline, the enumerator can type. The server stores nothing that is said, and household records stay on the phone.

With service keys set, audio goes to the speech service and conversation text goes to Claude. Our code hides long ID numbers from Claude and restores them after the reply. Aadhaar appears with just its last four digits on the sheet and in exports. Practice with made-up households and ID numbers.

## Run it

```bash
docker compose up --build
```

Open <http://localhost:8080>. The app starts without keys and plays a recorded demo. For a live visit, copy `.env.example` to `.env` and set these optional keys.

- `ANTHROPIC_API_KEY` lets Claude fill the sheet from the conversation.
- `SARVAM_API_KEY` enables Sarvam speech to text.

Run `node scripts/preflight.mjs` to check a local copy before a demo. Pass the app's URL to check a hosted copy.

## Tests

```bash
npm test
```

485 tests, with no keys needed.

Wispr Flow was used for dictation while building Ginti घर.

---

© 2026 Team Sriyaape. All rights reserved.
