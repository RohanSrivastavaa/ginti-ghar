# How fast the sheet fills

When someone in the family answers, how long until the answer is on the sheet, where that time goes, and what was changed to shorten it.

**Measured** numbers were timed on 12 December 2026, on a Mac with the app's own code, its own models and the live services. The server the app runs on may be slower or faster. Each live figure is one or two calls, so treat it as a range, not an average.
**Estimates** are worked out from the app's code (`public/app.js`), with the network speeds named.

## In short

- Claude used to send the whole reply at once, so nothing reached the sheet until the last answer was written: **2.2 to 4.5 seconds** after the stretch was sent (measured).
- `/api/extract?stream=1` now sends each answer, already checked, as soon as Claude has written it. The first answers arrive at **1.9 to 2.7 seconds** (measured). On a long answer with 20 entries, the first answers came at 2.25 and 2.66 seconds instead of 4.40 and 4.46. On a short reply the gain is 0.2 to 0.6 seconds.
- The phone does not use it yet. That is the next change, in `public/app.js` (below).
- From the end of a sentence to its first answer on the sheet: about **4.5 seconds** for a short answer and **7 seconds** for a long one before, about **4 and 5.3 seconds** with streaming (estimates, good network).
- What is left is mostly Claude's start-up (1.6 to 2.1 seconds, about 1 second of it for the answer format), speech to text (0.4 to 2 seconds), the clip going up twice, and the half-second pause that ends a clip. None of these could be cut without changing what Claude is asked or how the phone records, so each is listed under "Not done" for a decision.

## The clips and stretches

- Clips: three lines of the demo visit (`public/demo-audio/`, a made-up family): **short** is line 4 (3.9 seconds, an age correction), **long** is line 9 (10.8 seconds, Pooja introducing herself), **number** is line 20 (12.6 seconds, a mobile and an Aadhaar number). Also lines 19 and 20 joined (16.9 seconds, two voices). Each was turned into the 16 kHz WAV the phone sends.
- Stretches for Claude: the words of the same three lines, with the sheet and the last 700 characters of talk as the demo had them just before each line. English screen, voice labels for the stretch only.

## Stage by stage

| Stage | How known | Short | Long | Number | Two voices |
| --- | --- | --- | --- | --- | --- |
| Pause that ends a clip | Estimate (code) | 0.5 to 0.6 s | same | same | same |
| Clip stopped, read back and made into WAV on the phone | Estimate | 0.05 to 0.2 s | same | same | same |
| WAV going up to `/api/voiceprint` | Estimate | 125 KB: 0.13 s at 8 Mbit/s, 1 s at 1 Mbit/s | 345 KB: 0.35 s, 2.8 s | 405 KB: 0.4 s, 3.2 s | 540 KB: 0.55 s, 4.3 s |
| Cutting into turns, with voiceprints | Measured | 0.03 s | 0.12 to 0.14 s | 0.21 to 0.23 s | 0.42 to 0.46 s |
| The same audio going up again to `/api/transcribe` | Estimate | as above | as above | as above | as above, the turns at once |
| Sarvam speech to text | Measured | 0.38 and 1.68 s | 1.00 and 1.48 s | 0.63 and 0.80 s | 0.94 and 2.05 s whole; 0.76 and 1.72 s for the turns at once |
| The server's own speech model, instead of Sarvam | Measured | 0.28 to 0.31 s | 0.70 to 0.72 s | 0.89 to 0.93 s | 1.22 to 1.28 s |
| Waiting for Claude to finish the stretch before | Estimate (code) | 0 to one whole call | same | same | same |
| Claude, whole reply (before) | Measured | 2.49 and 2.55 s | 4.40 and 4.46 s | 2.18 and 2.49 s | |
| Claude, first answer streamed (after) | Measured | 1.87 and 2.05 s | 2.66 and 2.25 s | 1.99 and 2.27 s | |
| Claude, last answer streamed | Measured | the same | 4.23 and 4.36 s | 2.07 and 2.47 s | |
| The checks on Claude's reply | Measured | under 0.001 s | 0.001 s | under 0.001 s | |

Notes on the table:

- **The pause.** A clip is cut once the phone has heard 500 ms of quiet (`PAUSE_MS`), checked every 100 ms, and never before it is 2.5 seconds long. The first clip of a visit waits for a full second of quiet, so it holds just the introduction.
- **The clip goes up twice.** With voiceprints on, the phone sends the clip to `/api/voiceprint`, waits for the turns, then sends the same audio again, turn by turn, to `/api/transcribe`. The two cannot run side by side on the phone, because it needs the turns to know what to send. WAV is 32 KB a second of speech. The upload speeds are examples, not measurements.
- **Sarvam** varied the most: the same 3.9-second clip took 1.68 seconds on a new connection and 0.38 seconds on the next try.
- **The own model**: the first clip after the server starts also loads the model, 1.15 seconds.
- **Claude** was timed with the prompt cache warm: every call read 7,762 cached tokens and wrote none. The second run left 6 seconds between calls, as in a visit, so each call opened a new connection; its first words came 0.2 seconds later on average.
- **Through the server.** One long stretch sent to `server.js` with `?stream=1`: the first three answers reached the caller at 2.73 seconds, the last at 4.57, the closing line at 4.59.
- **Waiting for the stretch before.** `fill()` in `public/app.js` sends one stretch to Claude at a time, because each needs the sheet as the last one left it. Speech heard meanwhile waits and goes with the next request.

From the end of a sentence to its first answer on the sheet, one voice, Sarvam, 8 Mbit/s up, Claude not busy (estimate, adding up the table):

| | Before | With streaming |
| --- | --- | --- |
| Short | about 4.5 s | about 4.0 s |
| Long | about 7.2 s | about 5.3 s for the first answers, 7.1 s for the last |
| Number | about 4.9 s | about 4.6 s |

## Where Claude's time goes

Timed from the moment the stretch is sent, streamed:

- **Before the first word: 1.56 to 2.08 seconds.** A one-word request to the same model in fast mode starts in 0.51 to 0.75 seconds. The same one-word request carrying the app's answer format starts in 1.52 to 1.93 seconds. So about **1 second of every call is the answer format being set up**, whatever the stretch. The size of the message matters much less: the short stretch (458 new tokens) and the number stretch (1,968) start 0.2 seconds apart.
- **Copying out the turns: 0 to 1.0 seconds.** The answer format puts `turns` first, so Claude copies the stretch out word for word, split into questions and answers, before it writes any answer. On the long stretch that took 1.0 and 0.4 seconds.
- **The answers: about 0.1 to 0.2 seconds apart.** They often come in small bunches.
- **The connection.** Node's built-in `fetch` closes a connection left idle for 4 seconds (measured: free requests to the API opened a new connection after every gap of 4.5 seconds or more). Opening one costs 0.10 to 0.16 seconds to Claude and 0.15 to 0.26 seconds to Sarvam from here (measured with `curl`).

## What changed

**Streaming, opt-in.** `POST /api/extract?stream=1` takes the same request and answers one JSON object to a line (`application/x-ndjson`):

- `{"answer": {"person": 0, "update": {...}, "provisional": true}}` for each answer, as soon as Claude has written it. `person` is the person's place in the reply's `updates`, so the answers of a new person (whose `id` is null) can be kept together. `update` is what `checkReply` makes of that one answer: the same shape as one entry of `updates`, with `unsure`, `quotes`, `shown` and `checks`. Every check runs on it, and an answer the checks drop (a value outside a field's options, a number marker that was never issued) is never sent.
- `{"done": {...}}` last, byte for byte what the plain request returns. This is what counts.
- A failure before the first line is the usual error reply with its status. After it, the last line is `{"error": "extract_failed", "status": ..., "message": ...}`.

**Early answers are provisional, and `done` is what the phone applies.** Claude can write the same field twice in one reply, for example a relation it first reads as "son" and then corrects to "head". Both are streamed as they are written, and the whole reply keeps the second, as the plain request always has. A reply can also break off after some answers. So an early answer is only ever shown, never saved, and `done` replaces all of them. Holding each person back until their part of the reply is complete would avoid showing a value that changes, but most stretches are about one person, so it would take back most of the gain: on the long stretch sent through `server.js`, 18 of the 20 answers belonged to one person, and they would all have waited until 4.35 seconds instead of starting at 2.73.

Without `?stream=1` nothing changed: the same request goes to Claude, and the same reply comes back.

How it works: `extractChanges` in `src/extract.js` takes an optional second argument, `{ onAnswer, signal }`. With `onAnswer`, the request goes through the library's `stream` instead of `parse`, the reply is read as it is written, and each answer is checked by `checkReply` and handed on once its closing brace has come. The request itself is the same, byte for byte (a test checks it). `signal` stops the request (below).

Tests (`test/extract.test.js`, `test/server.test.js`), with Claude stubbed or stood in for on this machine:

- The streamed reply ends with the same changes as the plain one, written 1, 7 or 1,000 characters at a time, and the early answers put together are the final updates.
- Each early answer has been through the checks: words never said turn it red, a 9-digit mobile number fails its length check, a value outside the options is never sent.
- Each answer is handed on as soon as its closing brace is written.
- A field written twice is streamed twice, and the whole reply keeps the second.
- Through `server.js`: the first answer arrives while Claude is still holding back the rest, each answer line says it is provisional, the last line is the plain reply byte for byte, and the streamed request is the plain request with `stream: true`.
- A refused key gets the same error reply with or without `?stream=1`.

**Also changed, for failures** (asked for by the coordinator after a review of failures, then settled in code review):

- **The plain request keeps its settings.** The library waits up to a minute and tries once more by itself, as before. Fast mode falls back to standard speed on 400, 403 and 429 as before, and now on 529 (over capacity) too. The two speeds keep separate prompt caches, so the standard request reads the instructions afresh.
- **A streamed try has a time limit of its own: 60 seconds** from sending, wherever the reply has got to. The library's own limit only waits for the reply to start, so without this a streamed reply that stalled halfway would wait for ever. 60 seconds is above the slowest stretch the lab measured (39 seconds, at standard speed). A try that runs out of time ends with `504`, "Claude did not answer in time." A fast try that runs out of time goes again at standard speed, but only if no answer line has gone out yet, so every early answer comes from the reply that ends the stretch. For the same reason, a reply that breaks off after an answer line is never sent again.
- **When the phone goes away, the request to Claude is stopped**, plain or streamed, so nothing is spent on a reply nobody will read. It is not sent again.
- **`/api/transcribe`**: when Sarvam answers 429, 500, 502 or 503, the clip is sent once more after a second (or the wait Sarvam asks for, up to 3 seconds), but only if the whole clip still fits under both the day's and the visitor's speech caps (`src/limits.js`), and the second sending is counted against them before it goes. Some budget left is not enough: with 0.75 seconds of budget, a half-second clip is sent once, not twice. If the clip is not sent again, or fails again, the reply is `503 stt_unreachable`, so the app keeps the clip and sends it again later. Before, these were `502 stt_failed` and the clip was dropped. A used-up Sarvam budget (`seat_budget_exhausted_error`) is not sent again and stays a final failure.

Tests for these, with Claude and Sarvam stubbed or stood in for: the plain request's own limits; which statuses fall back and which do not; the 60-second limit, with and without an answer gone out; a phone that hangs up during a plain or a streamed reply, which stops the request to the stand-in Claude and leaves the server running; and a Sarvam retry that is counted against the budget, or not made when the whole clip does not fit under the day's or the visitor's cap. Each of the last three was checked by taking its fix out: the tests then fail.

## What the app needs to use it

In `fill()` in `public/app.js`:

1. Send to `/api/extract?stream=1`. If the reply is not `application/x-ndjson` (an error, or an older server), read it as JSON, as now.
2. Read the body line by line. For each `answer`, keep it with the others of its `person`, and draw the sheet from a preview: `applyUpdates(state.persons, merged)`, where `merged` has one update per `person`, so a new person gets one row however many answers arrive. A later answer for the same field replaces the earlier one in `merged`. Do not write the preview into `state.persons`: the answers are provisional. Apply the same rules as now: `lang` on each update, and every field unsure when the clip was faint.
3. On `done`, drop the preview and run today's code unchanged with `done` as `data`. `done` is the only thing applied to the sheet. Hand edits made meanwhile are kept, as now.
4. On an `error` line, or a body that ends without `done`, drop the preview and fail as now, so the stretch waits for the next request.
5. If the household on screen changes meanwhile, drop the preview.

The pause that ends a clip should stay at 500 ms (see "Not done").

## Not done

Each of these needs a decision, a lab run, or both. On 12 December the coordinator decided: one upload instead of two is the next step after the app streams answers; the answer format stays as it is until the lab can be run; and no new dependency or Node internals for connections.

- **Answers before turns.** Putting `updates` before `turns` in the answer format would bring the first answers 0.4 to 1.0 seconds sooner on long stretches (the time measured for the turns). But the turns come first on purpose, so Claude settles who said what before it fills anything. It changes what Claude is asked, so the lab must be run again.
- **A lighter answer format.** The format costs about 1 second at the start of every call. Which part costs it was not measured. A `field` that is plain text checked by code, instead of a list of 47 names Claude must pick from, is one thing to try. Needs measuring and a lab run.
- **One upload instead of two (next).** For a clip that is one turn of 3 seconds or more, `/api/voiceprint` could also fetch its words, sending Sarvam the same padded audio the phone would send, so the words would be the same. That saves one upload and one round trip on most clips: about 0.2 to 0.5 seconds on a good network, 1 to 3 seconds on a weak one (estimate). It needs both the server and `public/app.js`. Running the two side by side instead would mean sending Sarvam the whole clip before knowing it is one voice: paid for twice on clips with two voices, and not quite the same audio.
- **Keeping connections open.** 0.10 to 0.16 seconds a Claude call and 0.15 to 0.26 seconds a Sarvam call (measured from here). Node's built-in `fetch` has no setting for it without the `undici` package (a new dependency) or reaching into Node's internals.
- **A shorter pause.** Below 500 ms saves at most 0.1 to 0.2 seconds a clip, and cuts more sentences in half. Claude is told to leave a fact that was cut off for the next piece, so such answers would come later, not sooner. Not without replaying visits in the lab.
- **A smaller message.** Start-up barely depends on its size (above). Little to gain, and it could change answers.
- **`max_tokens`** is a ceiling and saves no time. **The prompt cache** was already read on every call, and lasts an hour, so warming it at the start of a visit would add nothing.
- **A faster model** was not tried.

## Live calls

Every call made for this note, with its cost worked out from the token counts the API reported, at the published prices in `docs/cost.md` (fast mode doubles each). Sarvam is priced at an assumed ₹30 an hour of audio; the price was not checked.

| Calls | Service | What | Cost |
| --- | --- | --- | --- |
| 12 | Claude, fast | The three stretches, the old way and streamed, two runs | $0.733 |
| 3 | Claude, fast | A one-word request, for the start-up floor | $0.002 |
| 2 | Claude, fast | A one-word request with the app's answer format | $0.048 |
| 1 | Claude, fast | The long stretch through `server.js` with `?stream=1` (cost taken as that stretch's measured cost) | $0.109 |
| 18 | Claude | The free models endpoint, for connection timings | $0 |
| 12 | Sarvam | The four clips whole, and the two-voice clip turn by turn, two runs: 123 seconds of audio | about ₹1.02 |
| 1 | Sarvam | A made-up key, to see the error format; refused | ₹0 |

In all: **$0.89 of Claude** and **about ₹1 of Sarvam**, against a budget of $3 and ₹10.
