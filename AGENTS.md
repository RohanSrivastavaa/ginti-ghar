# Ginti घर: notes for coding agents

Ginti घर is a voice helper for census enumerators in India.
The enumerator talks with a family the way people normally talk, and the phone fills the census sheet for every member.
Anything the app is unsure of turns red, and a person checks it before it is saved.

## Layout

- `server.js`: a small Express server. It serves `public/` and three stateless endpoints: `/api/voiceprint`, `/api/transcribe`, `/api/extract`. It stores and logs nothing that is said.
- `src/`: server-side code.
  - `extract.js`: the Claude call that turns a stretch of conversation into changes on the sheet, and the checks run on its reply.
  - `speech.js`: speech to text on this server with an open Hindi model.
  - `voiceprint.js`, `voices.js`: telling voices apart.
  - `limits.js`: daily and per-visitor budgets for a public copy.
- `public/`: the app, in plain browser JavaScript with no build step.
  - `schema.js`: the census sheet. The 40 questions, who each applies to, the number checks, the consistency rules, and how updates are applied. Shared by the browser and the server.
  - `app.js`: the screens and the visit.
  - `i18n.js` and `lang/`: every line of text on screen, in English and 22 Indian languages.
  - `demo.js`, `demo-audio/`, `ask-audio/`: the recorded demo visit and the recorded questions.
- `test/`: the tests, one `*.test.js` file per area.
- `lab/`: the test lab that writes, voices, runs and scores made-up households. See `lab/README.md`.
- `scripts/`: `fetch-models.mjs` downloads the open models, `translate.mjs` machine-translates the screen text.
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
