# Ginti घर

[![tests](https://github.com/RohanSrivastavaa/ginti-ghar/actions/workflows/test.yml/badge.svg)](https://github.com/RohanSrivastavaa/ginti-ghar/actions/workflows/test.yml)

Talk with the family, and the Census sheet fills itself.

![Ginti घर playing its demo visit](docs/demo-visit.jpg)

**[Try it live](https://gintighar.starksi.dev)** · **[Watch the video](https://youtu.be/Gw0pV6BMl3Y)**

Built for India Runs on Voice (Scaler × Wispr Flow), Round 2.

## Results

- **Field-level accuracy: 97.2%.** On a scripted five-person household (17 stretches of Hindi and Bhojpuri conversation), 173 of 178 census fields were filled correctly, identically across two runs. Of the 175 fields it filled, 173 were correct (98.9%); the other 3 were left for the enumerator to ask.
- **Speaker attribution accuracy: 100%.** In a six-voice conversation played into the microphone, all 22 lines were attributed to the right speaker.
- **Home trial.** Family members used it at home, and the results were consistent with the scripted test.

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
- Marks unsure answers in red and never repairs an ID number.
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

## How it works

1. The phone records short clips and turns each into text.
2. Open models on our server tell the voices apart.
3. Claude fills only what a family member said, and marks how sure it is.
4. Our own code decides what is missing and who each question applies to.

Further reading: [the 40 questions](QUESTIONS.md) · [what we measured](RESEARCH.md)

## Privacy

- Try it with made-up households and made-up ID numbers.
- The server stores nothing that is said. Households stay on the phone.
- Bank numbers, PINs and OTPs are never recorded.

## Tests

```bash
npm test
```

Wispr Flow was used for dictation while building Ginti घर.

---

© 2026 Team Sriyaape. All rights reserved.
