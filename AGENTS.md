# Ginti घर: notes for coding agents

Ginti घर is a voice helper for census enumerators in India.
The enumerator talks with a family the way people normally talk, and the phone fills the census sheet for every member.
Anything the app is unsure of turns red, and a person checks it before it is saved.

## Layout

- `server.js`: a small Express server. It serves `public/` and the endpoints below. It stores and logs nothing that is said.
  - `/api/config`: what this copy can do, by its keys, budgets and models.
  - `/api/voiceprint`: a clip's turns, each with a voiceprint. With `?words=1`, a clip that is one turn of 3 seconds or more also comes back with its words, so it goes up once.
  - `/api/transcribe`: a clip's words.
  - `/api/extract`: the changes to the sheet. With `?stream=1`, each answer is sent as soon as Claude has written it.
  - `/api/warm`: sent once as the mic starts, to open the connections to Claude and Sarvam and ready Claude's cache.
  - `/api/live`: a WebSocket to Sarvam's real-time speech to text, for the app opened with `?stt=live`.
- `src/`: server-side code.
  - `extract.js`: the Claude call that turns a stretch of conversation into changes on the sheet, and the checks run on its reply.
  - `speech.js`: speech to text on this server with an open Hindi model.
  - `sarvam.js`: Sarvam's speech to text, for a whole clip and for each turn.
  - `connections.js`: keeps the connections to Claude and Sarvam open between requests.
  - `voiceprint.js`, `voices.js`: telling voices apart.
  - `limits.js`: daily and per-visitor budgets for a public copy.
- `public/`: the app, in plain browser JavaScript with no build step.
  - `schema.js`: the census sheet. The 40 questions, who each applies to, the number checks, the consistency rules, and how updates are applied. Shared by the browser and the server.
  - `app.js`: the screens and the visit.
  - `quick.js`: instant answers, worked out on the phone from each heard line, and shown until Claude answers.
  - `risk.js`, `risk-weights.json`: the learned risk score that can turn a green answer red. See `docs/risk.md`.
  - `live.js`: live words while people talk, behind `?stt=live`. See `docs/live.md`.
  - `schedule.js`: the printed census schedule, one A4 page per person.
  - `showcase.js`: the sample household that shows each check, opened with `?showcase=1`.
  - `sw.js`: keeps the app on the phone for use with no connection. Every module `app.js` loads must be in its `SHELL` list (`test/sw.test.js` checks this).
  - `i18n.js` and `lang/`: every line of text on screen, in English and 22 Indian languages.
  - `demo.js`, `demo-audio/`, `ask-audio/`: the recorded demo visit and the recorded questions.
  - `demo-kn.js`, `demo-audio-kn/`: the Kannada demo visit.
- `test/`: the tests, one `*.test.js` file per area.
- `lab/`: the test lab that writes, voices, runs and scores made-up households. See `lab/README.md`.
- `scripts/`: `fetch-models.mjs` downloads the open models, `translate.mjs` machine-translates the screen text, `preflight.mjs` checks a copy is ready for a demo (its `--live` calls paid APIs), and `voice-demo-kn.mjs` voices the Kannada demo with Sarvam (a paid API).
- `docs/`: notes on speed, cost, live words, instant answers, the risk model and time saved.
- `QUESTIONS.md`, `RESEARCH.md`: the census questions and what was measured.

## Run and test

```bash
npm install       # once
npm run models    # once: downloads the open models into models/ (about 220 MB)
npm start         # the app on http://localhost:8080
npm test          # all tests, no keys needed
```

- The app must start and show its main screen with no keys at all. `docker compose up --build` is checked on every push.
- Keys are optional and come from `.env` (see `.env.example`). With no keys the app plays its recorded demo visit.
- In an Orca worktree, `.env` and `models/` are copied in for you, and `npm install` has already run.

## Conventions

- Node 24, ES modules, no TypeScript, no framework, no bundler. Two-space indents, single quotes, semicolons.
- Small pure functions. Logic that can be tested lives in `public/schema.js` or `src/`, not in `public/app.js`.
- Comments say why, in plain words, above the code they explain. Match the comments already in the file.
- Tests use `node:test` and `node:assert/strict`. A test's name is a full sentence that states the behaviour.
- Answers are stored as short plain English values. A question with fixed options takes only those options (`ENUMS` in `schema.js`).
- The model never has the last word. Code checks every answer, and a failed check turns the answer red. Code never repairs or guesses a value.
- Every line of screen text goes in `public/i18n.js` (English) and in `public/lang/hi.json` and `public/lang/pa.json`, which must stay complete. Other languages may fall back to English.
- Names, households and ID numbers in tests, examples and screenshots are always made up.
- Commit messages are one plain sentence saying what changed, such as "Check answers against each other, and say why one is red".

## Rules

1. `npm test` passes before any commit.
2. Never commit `.env`, or anything under `models/`, `lab/runs/` or `lab/agent/`.
3. Never read, print or edit `.env`.
4. Never run a script that calls a paid API unless the task says so. That covers the scripts under `lab/` and `scripts/translate.mjs`.
5. Keep your changes inside the files the task names. If the task needs another file, stop and ask.
6. Do not add a dependency unless the task says so.
7. Do not weaken a check, a red mark or a privacy rule to make something pass.
