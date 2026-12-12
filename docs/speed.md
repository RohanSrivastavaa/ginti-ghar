# How fast the sheet fills

When someone in the family answers, how long until the answer is on the sheet, where that time goes, and what was changed to shorten it.

**Measured** numbers were timed on 12 December 2026, on a Mac with the app's own code, its own models and the live services. The server the app runs on may be slower or faster. Each live figure is one or two calls, so treat it as a range, not an average.
**Estimates** are worked out from the app's code (`public/app.js`), with the network speeds named.

## In short

- Claude used to send the whole reply at once, so nothing reached the sheet until the last answer was written: **2.2 to 4.5 seconds** after the stretch was sent (measured).
- `/api/extract?stream=1` now sends each answer, already checked, as soon as Claude has written it. The first answers arrive at **1.9 to 2.7 seconds** (measured). On a long answer with 20 entries, the first answers came at 2.25 and 2.66 seconds instead of 4.40 and 4.46. On a short reply the gain is 0.2 to 0.6 seconds.
- The phone uses it: `fill()` in `public/app.js` shows each answer as it comes ("In the app", below).
- From the end of a sentence to its first answer on the sheet: about **4.5 seconds** for a short answer and **7 seconds** for a long one before, about **4 and 5.3 seconds** with streaming (estimates, good network).
- What was left then was mostly Claude's start-up (1.6 to 2.1 seconds, about 1 second of it for the answer format), speech to text (0.4 to 2 seconds), the clip going up twice, and the half-second pause that ends a clip. Since then, most clips go up once (round 2, below), and the lean reply format, now the default, asks Claude for the answers first (below). The rest is under "Not done".
- Two more changes are measured in their own notes: instant answers on the phone (`docs/quick.md`) and live words behind `?stt=live` (`docs/live.md`).
- **Round 2, the same evening:**
  - A clip that is one turn of 3 seconds or more (most clips) now goes up once, not twice.
  - The server opens its connections and gets Claude ready as the mic starts.
  - Those connections now stay open between requests.

  From a clip being ready to its first answer on the sheet, measured: about **0.1 to 0.6 seconds sooner** on a fast network (median 2.38 seconds instead of 2.65 for the first clip of a visit), and **1.5 to 3.5 seconds sooner** on a 1 Mbit/s uplink. Claude's own 1.8 to 2.4 seconds to its first answer is now most of what is left. See "Round 2" below.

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
- **The clip goes up twice.** With voiceprints on, the phone sends the clip to `/api/voiceprint`, waits for the turns, then sends the same audio again, turn by turn, to `/api/transcribe`. The two cannot run side by side on the phone, because it needs the turns to know what to send. WAV is 32 KB a second of speech. The upload speeds are examples, not measurements. Round 2 (below) sends most clips once.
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
- **Copying out the turns: 0 to 1.0 seconds.** The answer format puts `turns` first, so Claude copies the stretch out word for word, split into questions and answers, before it writes any answer. On the long stretch that took 1.0 and 0.4 seconds. The lean format, now the default, puts the answers first ("Lean reply format experiment", below).
- **The answers: about 0.1 to 0.2 seconds apart.** They often come in small bunches.
- **The connection.** Node's built-in `fetch` closes a connection left idle for 4 seconds (measured: free requests to the API opened a new connection after every gap of 4.5 seconds or more). Opening one costs 0.10 to 0.16 seconds to Claude and 0.15 to 0.26 seconds to Sarvam from here (measured with `curl`). Round 2 keeps connections open for 2 minutes (below).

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
- **Behind Caddy, the stream must not be buffered**, or the early answers wait in Caddy and a phone that hangs up never reaches this server, which then keeps Claude writing. The streamed reply has no length, so Caddy passes each line on at once by itself. In the `reverse_proxy` block for this app, check that:
  - `flush_interval` is not set to `-1`. Caddy's docs say that "low-latency mode" "does not cancel the request to the backend even if the client disconnects early". Leave it unset.
  - there is no `request_buffers` or `response_buffers`.

  The server's Caddy config is not in this repository and was not changed.
- **`/api/transcribe`**: when Sarvam answers 429, 500, 502 or 503, the clip is sent once more after a second (or the wait Sarvam asks for, up to 3 seconds), but only if the whole clip still fits under both the day's and the visitor's speech caps (`src/limits.js`), and the second sending is counted against them before it goes. Some budget left is not enough: with 0.75 seconds of budget, a half-second clip is sent once, not twice. If the clip is not sent again, or fails again, the reply is `503 stt_unreachable`, so the app keeps the clip and sends it again later. Before, these were `502 stt_failed` and the clip was dropped. A used-up Sarvam budget (`seat_budget_exhausted_error`) is not sent again and stays a final failure.

Tests for these, with Claude and Sarvam stubbed or stood in for: the plain request's own limits; which statuses fall back and which do not; the 60-second limit, with and without an answer gone out; a phone that hangs up during a plain or a streamed reply, which stops the request to the stand-in Claude and leaves the server running; and a Sarvam retry that is counted against the budget, or not made when the whole clip does not fit under the day's or the visitor's cap. Each of the last three was checked by taking its fix out: the tests then fail.

## In the app

`fill()` in `public/app.js` uses it (PR #22):

1. It sends to `/api/extract?stream=1`. A reply that is not `application/x-ndjson` (an error, or an older server) is read as JSON, as before.
2. It reads the body line by line (`readExtraction`). Each `answer` is kept with the others of its `person` (`addAnswer`), so a new person gets one row however many answers arrive, and a later answer for the same field replaces the earlier one. The sheet is drawn from a preview (`state.preview`), which is never written into `state.persons`: the answers are provisional, and have a dashed border. The same rules apply as to the whole reply: `lang` on each update, and every field unsure when the clip was faint.
3. On `done`, the streamed answers leave the preview, and `done` is applied as the plain reply always was. `done` is the only thing applied to the sheet. Hand edits made meanwhile are kept.
4. On an `error` line, or a body that ends without `done`, the streamed answers leave the preview and the stretch fails as before, so it waits for the next request.
5. If the household on screen changes meanwhile, the reply is dropped and the preview cleared.

The same preview holds the instant answers of `public/quick.js` (`docs/quick.md`) until Claude's reply comes.

The pause that ends a clip stays at 500 ms (see "Not done").

## Lean reply format experiment

The server defaults to the lean format. Set `EXTRACT_FORMAT=current` in the server environment and restart it to restore the format labeled “current” in the tables below. Lean asks Claude to write `updates` first. Each answer uses `f`, `q`, `v` and `s` for its field, quote, value and certainty, and includes `d` only when it needs a localized display value. The reply still carries the transcript turns and their speakers so the answer review can show who said what. The server expands both the provisional and the final answers before running the usual checks and returning them to the phone.

For a local fallback, start the server with `EXTRACT_FORMAT=current npm start`. With Docker Compose, stop the existing app and start it with `docker compose run --rm --service-ports -e EXTRACT_FORMAT=current app`.

The paired replay uses the lab's script transcripts with their original voice labels and the app's usual English-screen replay settings. The fixed sample is `h001`, `h002`, `h003`, `h004`, `h005`, `h006`, `h007`, `h008`, `h009`, `h010`, `h011`, `h012`, `h013`, `h014`, `h015`, `h016`, `h017`, `h018`, `h019`, `h020`, `h021`, `h022`, `h023`, `h024`, and `h025`. Each model and format starts with a blank sheet and uses its own answers to fill the sheet along the way. Fable 5.2 tries fast mode as production does. Sonnet 5.5 and Haiku 5.5 use standard speed. The SDK model list confirmed all three IDs. [Anthropic model pricing and fast-mode availability](https://platform.claude.com/docs/en/about-claude/pricing)

```sh
LAB_BUDGET_USD=60 node --env-file=.env lab/extract-format.js /path/to/lab/runs/households 12
node lab/extract-format.js --summary
```

The run saves each completed visit to `lab/runs/extract-format/`. The summary command rebuilds `summary.json` from the saved visits without calling Claude.

Latency is measured in the extraction code on the Mac, with up to 12 visits in flight. Time to first answer starts at the call and ends when the first checked provisional answer is emitted. It is undefined for a stretch with no answer. Total time and output tokens include every stretch. The scorer uses filled answers over answers in the key for coverage, right answers over filled keyed answers for accuracy, and wrong green answers over all green keyed answers for the silent-error rate. The 95% intervals resample whole households, paired across combinations, with 10,000 draws. These estimates are for scripted speech with known voice labels and an English display, without phone, audio or speech-to-text time.

Each combination completed 311 stretches. The first-answer column covers the stretches with an emitted answer. All Fable calls ran in fast mode, and at least 309 calls per combination read the prompt cache. Output tokens are the API usage totals, including any thinking tokens. Each number in parentheses is a 95% interval.

| Model and format | Stretches with answers | First answer, s | Total, s | Output tokens per stretch |
| --- | ---: | ---: | ---: | ---: |
| Fable fast, current | 242 | 2.34 (2.19–2.52) | 2.84 (2.70–2.98) | 504 (462–546) |
| Fable fast, lean | 245 | 1.67 (1.62–1.72) | 2.58 (2.48–2.68) | 444 (411–478) |
| Sonnet standard, current | 216 | 2.43 (2.31–2.57) | 3.13 (2.98–3.27) | 405 (381–430) |
| Sonnet standard, lean | 203 | 1.86 (1.60–2.16) | 3.22 (2.99–3.47) | 400 (365–437) |
| Haiku standard, current | 217 | 9.08 (8.57–9.60) | 7.87 (7.42–8.30) | 1,533 (1,439–1,627) |
| Haiku standard, lean | 229 | 9.24 (8.72–9.78) | 8.69 (8.20–9.19) | 1,685 (1,579–1,795) |

| Model and format | Coverage | Accuracy of filled answers | Silent errors | Silent-error rate |
| --- | ---: | ---: | ---: | ---: |
| Fable fast, current | 89.00% (85.04–92.36) | 99.34% (98.78–99.79) | 5 (1–10) | 0.41% (0.08–0.87) |
| Fable fast, lean | 87.50% (82.66–91.74) | 99.40% (98.90–99.80) | 5 (1–10) | 0.42% (0.08–0.87) |
| Sonnet standard, current | 58.14% (51.76–65.09) | 99.22% (98.38–99.79) | 5 (0–12) | 0.69% (0.00–1.72) |
| Sonnet standard, lean | 56.90% (50.71–63.03) | 98.74% (97.75–99.50) | 6 (2–12) | 0.83% (0.25–1.66) |
| Haiku standard, current | 57.23% (50.85–63.58) | 97.84% (96.79–98.80) | 15 (7–25) | 1.97% (0.90–3.21) |
| Haiku standard, lean | 57.94% (52.30–63.67) | 98.65% (97.84–99.33) | 10 (4–18) | 1.32% (0.52–2.32) |

Lean Fable was fastest. Across the 241 stretches where both Fable formats emitted an answer, it delivered the first answer 0.68 seconds sooner (0.53–0.87). Across all stretches it finished 0.26 seconds sooner (0.14–0.39) and used 60 fewer output tokens (44–78), about 12%. Its paired difference in accuracy was +0.06 percentage points (−0.17 to +0.33), and its silent-error rate differed by less than +0.01 points (−0.24 to +0.24). Coverage was 1.50 points lower (−3.99 to +0.76).

The finale uses lean Fable fast. Both Fable formats produced five silent errors on the sample, and lean left 1.50 percentage points more fields for the enumerator to ask about. The paired quality intervals still allow lower accuracy or a higher silent-error rate. Sonnet and Haiku filled about 30 percentage points fewer keyed answers than the previous default. The ledger recorded **$45.05** for the six combinations and the lab scorer, within the $60 cap.

## Round 2: one upload, a warm-up, connections kept open

Asked for by the owner on the evening of 12 December, for the finale, with the `undici` package allowed for connections.

### What changed

**One upload: `/api/voiceprint?words=1`.** Before, the phone sent a clip to `/api/voiceprint`, waited for the turns, then sent the same audio again to `/api/transcribe`. Now, for a clip that is one turn of 3 seconds or more, the server sends that turn to Sarvam itself and returns its words (`text`) and the language Sarvam heard (`language`) with its voiceprint.
- `/api/config` says `voiceWords: true` when the server can do this: Sarvam key set, speech budget left, voice models installed. Only then does the phone ask for it.
- The turn goes to Sarvam as the same WAV file, sample for sample, that the phone would have sent for it: the same 0.15-second padding, the same header, no language named (`piecesOf` in `src/voiceprint.js`). A test compares the bytes.
- **Only where the phone is sure to use the words as they are** (`piecesForWords`). The clip must be one turn, apart from turns inside it, of 3 seconds or more. Whoever's voice it is, the phone then sends exactly that turn and names no language. Anything else is left to the phone, which goes the old way:
  - A clip of several turns is left because the phone may join turns of one voice into one WAV file, gaps and all.
  - A short turn is left because the phone names its voice's language for it.

  So Sarvam is never paid for words the phone then fetches again. 11 of the 15 demo clips are such a turn; the other 4 (two short turns and two clips of two voices) go the old way.
- On the phone, the server's words stand only where they are exactly what the old way would have fetched (`wordsHeard` in `public/voiceprints.js`). Its turn must be that one turn, and not a short turn of a voice whose language is known. The phone learns the voice's language as the old way did.
- In every live run the words came back the same as by the old way.
- The turn goes only if all of it fits in the speech budget and the visitor is under the speed limit for `/api/transcribe`, as if the phone had sent it. It is counted before it goes (`speechRoom` in `src/limits.js`).
- A turn Sarvam fails on, or one with no room, comes back without words. So does one whose reply said it worked but had no transcript. The phone then sends that turn to `/api/transcribe`, which still sends it again, keeps the clip or says the budget is used up.
- **Fallback.** If the combined request fails, runs out of time, or its reply is not a list of turns that can be read (`turnsIn`), the phone sends the clip to the plain `/api/voiceprint` and each turn to `/api/transcribe`, the old way, keeping the voices. Before each of those sendings it checks the visit is still the one the clip came from. If not, nothing more is sent, and the clip is not taken as heard, so a clip waiting on the phone stays there.

**Blank words.** Every clip the phone sends had speech in it, so words that come back blank are not taken at once. The clip, or the turn, goes to Sarvam once more about a second later, if all of it still fits in the speech budget. Only blank twice means nothing was said, and then a clip waiting on the phone is removed. A cough therefore holds up the clips after it for about two seconds, not until the next try 20 seconds later. A blank answer followed by a failure keeps the clip to send again.

**Full clips against the budget.** `/api/transcribe` now sends a clip to Sarvam only if all of it fits in what is left of the speech budget, the first sending too. Before, the first sending only needed some budget left. A clip that does not fit goes to the server's own model where it is installed, and is otherwise turned away as over the limit.

**Unusable replies.** A transcript reply that says it worked but has no transcript is now a failure everywhere, so the clip is kept to send again. It used to count as nothing said, and a clip held on the phone was then deleted. `/api/transcribe` answers it with `502 stt_unreachable`, and the phone treats such a reply as one to send again later.

`/api/transcribe` and the two-step path are otherwise unchanged. They are the fallback, and what an older server or one without Sarvam gets.

**Warm-up: `POST /api/warm`.** When the mic starts for a visit (consent given, mic tapped, or Try it), the phone sends this once and does not wait for it. The server answers at once. It goes ahead at most once a minute for each visitor, whatever the phone sends, and the hourly usage line counts warm-ups. When it goes ahead, the server:
- sends Sarvam a request with no audio. This opens the connection; Sarvam turns the request away and charges nothing.
- asks Claude for a single token (`max_tokens: 1`) in fast mode, with the instructions and answer format of the reply format in use (lean, or current with `EXTRACT_FORMAT=current`). This opens the connection and reads or writes the same cache entry a stretch reads.
  - It counts as one Claude request against the budgets, and it is never sent again: not by the library, and not at standard speed when fast mode is turned away.
  - It costs about $0.003 when the cache is already written: 8 new tokens, 1 written out, and 7,809 read in the lean format (7,762 in the current one).

**Connections kept open.** One `undici` `Agent` (`src/connections.js`) now carries every request to Claude and Sarvam. It keeps an idle connection for 2 minutes instead of Node's 4 seconds.
- `undici` is the library Node's own `fetch` is built on. It is pinned to version 7, the one inside Node 24, so its `Agent` works with Node's `fetch`.
- Neither service says how long it keeps an idle connection (no `Keep-Alive` header). Measured:
  - Claude's side closed one after about 400 seconds; Sarvam's was still open when a 15-minute watch ended.
  - Both were reused after 5, 15, 45 and 100 seconds idle.
  - A free request took 231 ms to Sarvam on a new connection and 25 to 91 ms on one kept open; to Claude, 493 ms new and 361 to 445 ms kept open.

### Measured

How: the live services, on this Mac.
- The server under test ran on the same Mac, with the keys. "Before" is main as it was before this change; "after" is this change.
- A script stood in for the phone and made the same requests `public/app.js` makes, with the same clips as above.
- Each visit: the warm-up as the mic opens (after only), 6 seconds for the introduction, then the four clips, each 8 seconds after the last had its answers. 8 seconds is longer than Node's own `fetch` kept a connection.
- The first clip of each visit went to a server just started, so nothing was open yet ("cold"). The later clips are "warm".
- The phone's upload was either not held back (a fast network) or held to 1 Mbit/s.
- Each figure is from the clip being ready to go up to the first answer arriving on the phone. From the end of speech, add the pause that ends a clip (0.5 to 0.6 seconds) and making the WAV (0.05 to 0.2 seconds).

These timings were taken before the review fixes listed above, which send a turn the old way in more cases; such a turn takes the old way's time. A smoke visit after the fixes is under "Live calls".

Fast network, seconds, every run:

| Clip | Before | After | Words alone, before | Words alone, after |
| --- | --- | --- | --- | --- |
| Short, cold | 2.62, 2.62, 2.65, 2.68, 2.88 | 2.26, 2.32, 2.35, 2.36, 2.40, 2.53, 2.66, 3.65 | 0.59 to 0.90 | 0.35 to 0.57 |
| Long | 2.76, 2.88 | 2.55, 2.59, 2.81 | 0.78, 0.81 | 0.54 to 0.82 |
| Number | 2.78, 3.40 | 2.42, 2.47, 2.78 | 0.75, 0.81 | 0.57 to 0.85 |
| Two voices | 3.28, 3.73 | 3.20, 3.54, 3.55 | 1.06, 1.69 | 1.15 to 1.43 |

1 Mbit/s up, one visit each, seconds:

| Clip | WAV size | Before | After |
| --- | --- | --- | --- |
| Short, cold | 125 KB | 4.74 | 3.20 |
| Long | 345 KB | 8.82 | 5.39 |
| Number | 405 KB | 9.27 | 5.72 |
| Two voices | 540 KB | 10.45 | 7.74 |

Notes:

- **One upload is the gain.** On a weak network it saves about the time of one upload: 1.5 to 3.5 seconds here. On a fast one it saves a round trip and the second sending to Sarvam: about 0.1 to 0.3 seconds on the words. No turn had to go up a second time in any run.
- **Claude did not get visibly faster.** From the words to the first answer took 1.8 to 2.4 seconds before and after, with single slow replies of 2.65, 2.98 and 3.26 seconds. A connection already open saves 0.05 to 0.15 seconds a call, less than that spread.
- **The warm-up's share.** On the first clip, "after" without the warm-up took 2.65, 2.83, 2.99, 3.01 and 4.17 seconds: no faster than before. Its words came at 0.58 to 1.19 seconds and Claude's first answer 2.0 to 3.0 seconds later. So on the first clip of a visit the warm-up is worth about 0.2 seconds on the words, and probably 0.1 to 0.3 on Claude, though Claude varies too much for 5 runs to show it. It does nothing for later clips, which keep the connections open by themselves.
- **A cold prompt cache costs little.** Timed directly with the short stretch, on a copy of `src/extract.js` whose instructions began with a fresh line, so no cache entry existed:

  | | Run 1 | Run 2 |
  | --- | --- | --- |
  | First answer, writing the cache | 1.98 s | 1.22 s |
  | First answer, reading it 6 seconds later | 1.97 s | 0.87 s |
  | First answer after a warm-up had written it | 1.88 s | 1.87 s |

  So a cold cache costs at most about 0.3 seconds, inside the spread between calls. The warm-up is not worth it for the cache alone. It costs nothing extra when the cache is cold: it writes the entry the first stretch would otherwise have written.

## Not done

Each of these needs a decision, a lab run, or both. On 12 December the coordinator decided: one upload instead of two is the next step after the app streams answers; the answer format stays as it is until the lab can be run; and no new dependency or Node internals for connections. That evening the owner asked for one upload, a warm-up and connections kept open, with `undici` allowed. Those are done (see "Round 2"). The lab was then run for the answer format, and the lean format is now the default ("Lean reply format experiment", above).

- **One upload instead of two.** Done in round 2 for a clip that is one turn of 3 seconds or more (most clips). Other clips still go up twice. Running the two side by side instead would still mean sending Sarvam the whole clip before knowing it is one voice: paid for twice on clips with two voices, and not quite the same audio.
- **Keeping connections open.** Done in round 2.
- **Words from the server's own speech model in the same upload.** When there is no Sarvam key, the server's own model still gets the clip in two steps, as before.
- **A shorter pause.** Below 500 ms saves at most 0.1 to 0.2 seconds a clip, and cuts more sentences in half. Claude is told to leave a fact that was cut off for the next piece, so such answers would come later, not sooner. Not without replaying visits in the lab.
- **A smaller message.** Start-up barely depends on its size (above). Little to gain, and it could change answers.
- **`max_tokens`** is a ceiling and saves no time. **The prompt cache** was already read on every call, and lasts an hour. Round 2's warm-up writes it at the start of a visit anyway, but a cold cache was measured to cost at most about 0.3 seconds.
- **A faster model.** Sonnet 5.5 and Haiku 5.5 were tried in the lean format experiment (above). Neither brought the first answer sooner than Fable in fast mode, and both filled about 30 percentage points fewer keyed answers than Fable.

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

Round 2. Sarvam is priced as above. A stretch through the server is priced at $0.061, the average of the 12 stretches above, because the server does not pass Claude's token counts on to the phone. The other Claude costs are worked out from the token counts the API reported.

| Calls | Service | What | Cost |
| --- | --- | --- | --- |
| 2 | Claude, fast | The warm-up request on its own, cache already written | $0.007 |
| 41 | Claude, fast | Stretches through the server: 7 visits of four clips (28) and 13 visits of the first clip only | about $2.50 (estimate) |
| 9 | Claude, fast | Warm-ups through the server | about $0.03 |
| 6 + 2 | Claude, fast | The cold cache check: 6 stretches and 2 warm-ups, 4 of them writing a fresh 1-hour cache entry of 7,778 tokens | about $1.36 |
| 11 | Claude | The free models endpoint, for connection timings | $0 |
| 48 | Sarvam | The turns of those 20 visits, before and after: 360 seconds of audio | about ₹3.00 |
| 16 | Sarvam | A request with no audio, turned away, for connection timings and warm-ups | ₹0 |

Round 2 in all: **about $3.9 of Claude** and **about ₹3 of Sarvam**, against a Sarvam cap of ₹30.

After the review fixes, on main with the lean format, one smoke visit through the server checked that the new code works live:
- From the clip being ready to the first answer: short (cold, warmed up) 2.15 s, long 1.37 s, number 2.35 s, two voices 2.78 s.
- Every turn's words came from the one upload; none went up a second time.
- Two warm-ups sent directly, each reading 7,809 cached tokens, checked that Claude accepts the lean-format warm-up.

| Calls | Service | What | Cost |
| --- | --- | --- | --- |
| 4 + 3 | Claude, fast | The visit's 4 stretches (estimated as above), its warm-up, and the 2 direct warm-ups | about $0.25 |
| 5 | Sarvam | The visit's turns: 44 seconds of audio | about ₹0.37 |

Round 2 with the fixes: **about $4.15 of Claude** and **about ₹3.37 of Sarvam**.

After the last review round, which made the server fetch words only for a clip that is one turn of 3 seconds or more and added the retry of blank words, one more smoke visit:
- First answers: short (cold) 2.05 s, long 1.41 s, number 2.42 s, two voices 3.75 s.
- The two-voice clip went the old way, two turns sent by the phone, and no turn was paid for twice.
- It cost 4 stretches and a warm-up (about $0.25) and 44 seconds of audio (about ₹0.37).

Round 2 in all: **about $4.40 of Claude** and **about ₹3.74 of Sarvam**.
