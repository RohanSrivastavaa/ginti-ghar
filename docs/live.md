# Live words while people talk

Today the phone records a clip, waits for a pause, sends the clip to Sarvam, and only then has words to show or send to Claude. With live words the microphone goes to Sarvam's real-time speech to text as it records, and words come back while the person is still talking.

**Status: phase 1.** The server bridge (`/api/live` in `server.js`) and the phone's module (`public/live.js`) are built, tested (`test/live.test.js`) and measured against the live service. `public/app.js` does not use them yet, so nothing changes for anyone until it does. It is meant to be opt-in, with `?stt=live` on the app's address. "How app.js should use it" below is the plan for phase 2.

**Measured** numbers were timed on 12 December 2026 on a Mac, through the real pipeline: `public/live.js` → `server.js` → Sarvam, all in one process, so the phone-to-server network is not in them. On a phone, add the time a message takes between phone and server (about 0.05 to 0.15 seconds on a good 4G network; not measured). **Estimates** are worked out and say so.

## In short

- **Words while talking.** A word shows in the live line about **0.3 to 0.5 seconds** after it is said (median, in each of 5 runs with `fast` partials; 0.9 to 1.4 seconds for the slowest tenth). Estimated from the words each partial holds (see "How it was measured").
- **Settled words.** The final words of a sentence reach the phone **0.79 seconds** after its last word (median of 72 sentences in a 10-minute session; 0.88 for the slowest tenth, 1.51 at worst), with the end of a sentence set at half a second of quiet. With Sarvam's usual full second it was 1.24 to 1.30 seconds.
- **Today**, the words of a clip come back about 1.1 to 3 seconds after the sentence ends (estimate from `docs/speed.md`: the 0.5-second pause, making the WAV, the upload, then Sarvam's 0.4 to 2 seconds), before Claude starts. Live finals arrive in under a second for 9 sentences in 10, and the first words show while the sentence is still being said.
- **The same words.** The finals matched what Sarvam's quick endpoint wrote for the same lines to within 1.1% of words (0.1% over the 10-minute session, 0% with the language set to Hindi).
- **Steady.** One socket held for 10 minutes with no fault, and every failure tried (Sarvam dropping, the phone dropping, a refused request) ended as designed, without losing speech.
- **Cost.** ₹0.49 a minute of audio at Sarvam's pay-as-you-go price, the same as the quick endpoint, but every second the microphone is open is paid for, silence included (Sarvam billed exactly the seconds sent). A 15-minute visit is about ₹7.35.
- **No speech is lost.** Audio stays on the phone until a final has covered it. A dropped socket is opened once more and that audio sent again; if that fails too, it comes back as WAV clips for the clip path.

## How it works

```
phone (public/live.js)  --binary PCM, 100 ms-->  server.js /api/live  --base64 JSON-->  Sarvam
                        <--ready/partial/final--                      <--events--------
```

**On the phone** (`public/live.js`):

- `startLive({ stream, language, onPartial, onFinal, onError })` reads a microphone stream the app has already opened, with an AudioWorklet (or a ScriptProcessor where there is none), turns it into 16 kHz samples (each the mean of the samples it covers), and hands them to a session. It resolves to `{ stop }`. It throws when the browser cannot read the microphone this way, and the app then records clips as today. The stream stays the app's: its tracks keep running after `stop()` or a failure.
- `liveSession({ url, onPartial, onFinal, onError })` is the part that talks to the server. It cuts the audio into 100 ms pieces of 16-bit samples and waits for `{ event: 'ready' }` before it sends any, so nothing said while the socket opens is lost: it goes as soon as Sarvam is listening.
- `onPartial({ utterance, text })`: the words of the sentence so far. Sarvam reads an utterance again from its start every half second or so, so its partial words can fall back to a shorter piece before growing again. A partial that is only the start of the words on screen is not passed on (`steadyPartial`), so the line does not flicker. Of 652 partials Sarvam sent in one run, 199 reached the app.
- `onFinal({ utterance, text, language, start, end })`: the settled words of one sentence. Utterances are numbered from 0 for the whole session, across reconnections. `start` and `end` say where the sentence lies, in seconds from the first audio the session was given, across reconnections too (null when Sarvam did not say), so a final can be matched with the voices heard at the same time.
- `onError({ error, message, clips })`: the session is over. `clips` is the speech no final covered, to the sample, with the last few milliseconds not yet a whole piece, as WAV clips of at most 25 seconds, ready for the clip path. Silence is not handed back.
- **What the phone keeps.** No audio is let go before a final covers it. A final's `end` lets go of the audio up to that sample, but only when it lies within the audio that socket sent (a twentieth of a second past it counts as rounding); one that does not is not trusted, and its times are left out. If no final covers anything for 5 minutes, live words are not working: the session ends with `no_words` and hands every kept sample back. That bounds what a phone holds to about 10 MB.
- `stop()` sends what is left, asks for the last final, and resolves to the clips of any speech no final covered (most often none) once the socket closes, or after 5 seconds at most.

**On the server** (`/api/live` in `server.js`):

- The Sarvam key stays on the server. The phone sends binary pieces; the server passes each on as `{ "event": "audio_input", "audio": "<base64>" }`, with `model=saaras:v4`, `mode=codemix` (as the clip path asks), `stream_type=fast`, `silence_duration_ms=500`, `return_timestamps=true`, `sample_rate=16000`, `encoding=linear16`, and `language_code` from `?language=` when it is one Sarvam streams in, `auto` otherwise.
- It passes back only `{ event: 'ready' }`, `{ event: 'partial', utterance, text }`, `{ event: 'final', utterance, text, language, start, end }` and, before closing on a failure, `{ event: 'error', error, message, retry }`. `start` and `end` are where the final lies in the socket's audio, in seconds; `end` is how the phone knows what audio it can let go.
- **The speech budget** (`src/limits.js`) is checked for each piece before it goes on, and the piece is charged like every other sending to Sarvam (`chargeSpeech`): a 100 ms piece counts 0.1 seconds against the day's and the visitor's speech minutes when those caps are set. Past either, the phone is told `limit_reached` and the socket closes. Each second also counts in the hourly usage log line as Sarvam seconds.
- **Limits that hold whether or not those caps are set**, each can be raised in the environment:

  | Setting | Default | What |
  | --- | --- | --- |
  | `LIVE_VISITOR_MINUTES` | 120 | Live audio one visitor may send in a day. Past it, `limit_reached`. |
  | `LIVE_SESSION_MINUTES` | 30 | A socket's longest life, and the most audio one session may send. Past it, `session_over` with `retry: true`: the phone opens a new socket and sends again the audio no final covered. A visit is 10 to 20 minutes. |
  | `LIVE_SOCKETS_PER_VISITOR` | 2 | Live sockets open at once for one visitor: one, and one more while a broken one is noticed. Past it, `too_many`. |
  | `LIVE_SOCKETS` | 20 | Live sockets open at once for everyone. Past it, `busy`. |
  | `LIVE_ORIGINS` | this server's own address | The pages that may open a live socket, exactly as a browser names them (`https://ginti.example.in`), separated by commas. |
  | `LIVE_IDLE_MS` | 20000 | A phone that sends no audio this long is let go (Sarvam's own limit is 60 seconds). |

- **Who may open a socket.** The `Origin` a browser sends must be exactly one of `LIVE_ORIGINS`, or with none set, exactly this server's own address as Express works it out for every request: the scheme and host, from `X-Forwarded-Proto` and `X-Forwarded-Host` behind a proxy. A request with no `Origin` is not from a page and is turned away, and so is one whose address cannot be read. Another site cannot then spend this copy's budget through its visitors' browsers.
- **Who the visitor is.** The same as for every other request: Express's `req.ip` under the same `trust proxy` setting, so behind Caddy the address Caddy passes on in `X-Forwarded-For`. A live session and the clip path draw on the same budget for the same visitor. Without a proxy in front, a script can name any address there, as it can for the other requests; the caps on sockets for everyone and the speech caps for the day do not depend on it.
- **Other limits.** A socket counts as a request for `VISITOR_REQUESTS_PER_MINUTE`. A piece of more than half a second (Sarvam's own limit) closes the socket.
- **What waits in memory is bounded.** Audio for Sarvam: past a second of it waiting to go out, the server stops reading the phone until Sarvam has taken it, so a phone sending a minute again at once waits its turn instead of filling the server. If none of what waits goes out for 3 seconds, the connection has stalled without closing and the session ends with `stt_unreachable`. That is looked at four times a second on its own timer, so it is noticed even when no more audio comes. Words for the phone: past 256 KB of them waiting, the phone has stopped reading and is let go.
- **What Sarvam sends is checked.** Only an object that is a partial or a final as Sarvam describes them goes on: a whole-number `utterance_idx` and text. A final's times must be numbers within the audio that socket has sent, and its language a code like `hi-IN`; one that is not is left out. Anything else, `null` included, is dropped.
- Nothing said is kept or logged.

## Measured

The recording: 8 lines of the demo visit (`public/demo-audio/` 02, 03, 05, 07, 08, 10, 13 and 20, a made-up family, computer voices), Hindi and Bhojpuri with English words and two long numbers, joined with ffmpeg into one 67.2-second 16 kHz recording with 1.2 seconds of quiet between lines. It was played into `liveSession` 100 ms every 100 ms, as a microphone would deliver it, from the moment the session was made.

| Run | Settings | Word said → in the live line (estimate) | Last word → line nearly complete; sentences whose final came first | Last word → final on the phone | Finals vs quick endpoint |
| --- | --- | --- | --- | --- | --- |
| A | fast, any language, 1 s quiet | 0.51 s (p90 1.30) | 0.28 s; 2 of 8 | 1.24 s (0.78 to 1.52) | 1.1% of words differ |
| A again | the same | 0.46 s (p90 1.44) | 0.26 s; 1 of 8 | 1.30 s (0.82 to 1.41) | 1.1% |
| B | balanced | 0.62 s (p90 1.52) | 0.48 s; 0 of 8 | 1.28 s (0.82 to 1.82) | 1.1% |
| C | fast, Hindi | 0.39 s (p90 1.34) | by the last word (the estimate runs early); 1 of 8 | 1.29 s (0.80 to 1.41) | 0% |
| D | fast, any language, 0.5 s quiet | 0.41 s (p90 1.05) | 0.23 s; 1 of 8 | **0.83 s (0.70 to 0.90)** | 1.1% |
| H | as D, 10 minutes (the recording 9 times) | 0.30 s (p90 0.88) | by the last word (the estimate runs early); 6 of 72 | **0.79 s (0.52 to 1.51, p90 0.88)** | 0.1% |

Figures are medians, with the slowest tenth (p90) or the range in brackets. Every run found one sentence for each line (72 for 72 in run H): half a second of quiet cut no line in two, though the lines have pauses of up to 0.54 seconds inside them. It did once, in run E below. The socket to Sarvam opened 0.11 to 0.26 seconds after the session was made, inside the second of quiet the recording starts with.

What the runs show:

- **`fast` over `balanced`**: words show about 0.1 to 0.2 seconds sooner, the finals are the same.
- **Half a second of quiet** ends a sentence 0.4 to 0.5 seconds sooner than Sarvam's usual second. It is the pause that already ends a clip in `app.js`. It may cut a sentence where someone pauses mid-way; the words still all come, in two finals instead of one. The server uses it.
- **Any language or Hindi.** With `auto`, Sarvam takes the language from the first words it hears and keeps it for the partials. The visit opens with "Namaste ji", so the first sentence's partials came in English letters ("Namaste ji. Yeh phone hamari baat") and its final in Hindi letters. Every later sentence was in Hindi letters from its first partial. With the language given, the partials are in its letters from the start, and the finals were word for word the quick endpoint's. So the phone should name the language when it knows it.
- **Partials are rough.** A word can appear twice ("sunkar sunkar form") or come and go between readings, and in 1 or 2 sentences of 8 the final came before the partials had caught up with the last words. That is fine for a live line drawn in grey, which the final replaces, but only finals should be read for answers.
- **Time to the first words of a sentence**: the first partial with words came 0.5 to 1.9 seconds after Sarvam heard speech start (median 0.97, run A). It needs a word or two first.

How it was measured: Sarvam's events and what the phone received were timed in the same process (the server-to-phone step took under a millisecond there). For "word said → in the live line", the words of each sentence's final are spread evenly over its speech, with the pauses found by ffmpeg left out, and each word counts from the first partial holding that many words. "Line nearly complete" is the first partial holding 90% of the final's words. "Last word → final" counts from where Sarvam says the speech ended (`speech_end_s` on the final). The harness is not in the repository, as it cannot run without a Sarvam key.

### Failures, tried against the live service

| Run | What was done | What happened |
| --- | --- | --- |
| E | Sarvam's socket closed 20 seconds in | The phone was told `stt_unreachable`, opened a new socket, and Sarvam was listening again 0.59 seconds after the break. The phone sent again the 0.8 seconds no final had covered, and all 8 lines came through. One line was cut in two at its pause ("69." and "ये मेरी पत्नी हैं, कमला देवी, 63 की।"). |
| F | The phone's socket closed 30 seconds in | Sarvam was listening on a new socket 0.73 seconds later. The phone sent again the 3.9 seconds since the last final, which held the sentence being said at the break ("घर में और कौन-कौन रहता है?"), and all 8 lines came through, 1.1% of words off the quick endpoint, as without the break. |
| F, first try | The same | Found a fault, since fixed: the server took the 3.9 seconds sent again all at once for a stalled connection and gave up, so the phone handed the speech back as clips. Nothing was lost, but live words stopped. A stall now needs audio piled up for 3 seconds, which a burst never is (test: "Audio sent all at once when the socket opens..."). |
| G | A request Sarvam refuses (sample rate 44,100) | Sarvam sent `invalid_request` and closed with 4000. The phone was told `stt_failed`, `retry: false`, 0.07 seconds after the socket opened, and did not try again. Nothing was billed. |
| H, first try | One session of 10 minutes | The computer running the test went to sleep (its lid was closed) 117 seconds in, for almost 10 minutes. On waking, the server let the phone go as idle, Sarvam's socket was dead (1006), and the phone opened a new one; the same fault as F's first try then stopped it, and it handed back 2 minutes of speech as clips. Like a phone whose screen locks. |
| H | One session of 10 minutes, the computer kept awake | One socket the whole time, no error, 72 finals for 72 lines, and Sarvam billed exactly the 604.8 seconds sent. The finals were no slower at the end than at the start: median 0.77 seconds for the first 16, 0.79 for the last 16. |

Each other failure is covered by a test with a stand-in for Sarvam on the same machine (`test/live.test.js`).

## Cost

- **₹0.49 a minute** of audio sent, billed by the second, at Sarvam's pay-as-you-go price (₹0.38 to ₹0.45 on its paid plans), the same rate as the quick endpoint the clip path uses. Sarvam bills what it is sent, silence included: each run of 67.2 seconds was billed 67.2 seconds.
- The microphone is open for the whole visit, so the whole visit is paid for: about **₹7.35 for 15 minutes**, ₹29.40 for an hour of listening. The clip path pays only for clips in which someone spoke (silent clips are dropped), so it costs less; how much less depends on how much of a visit is talk, and was not measured.
- On a public copy, `DAILY_SPEECH_MINUTES` and `VISITOR_SPEECH_MINUTES` run down by the second while the microphone is open.
- **Data**: the phone sends 32 KB a second (256 kbit/s), about 29 MB for a 15-minute visit. The clip path sends the same rate, but only for speech, and twice where voices are told apart.
- Sarvam's rate limit for real-time sockets is 150 a minute on pay-as-you-go; one visit opens one, and one more for each reconnection.

## What can go wrong, and what happens then

| What | What happens |
| --- | --- |
| No Sarvam key, the speech budget used up, too many sockets in a minute, too many open for this phone or for everyone | The phone is told `key_not_set`, `limit_reached`, `too_fast`, `too_many` or `busy` with `retry: false`, and `onError` hands back what it recorded: the app goes on with the clip path, which itself falls back to the server's own model. |
| A session reaches `LIVE_SESSION_MINUTES` | `session_over`, `retry: true`: the phone opens a new socket and sends again the audio no final covered. |
| Sarvam refuses the request: a bad key, a parameter, an account over its rate or out of credit (close codes 1003 and 4000) | `stt_failed`, `retry: false`, the same way. |
| Sarvam drops the connection or ends its session unexpectedly (1011, a network break) | `stt_unreachable`, `retry: true`: the phone opens the socket again after half a second, sends again the audio no final covered, and the words come. Utterance numbers carry on. |
| The phone's own connection drops, as on a change of network | The same: opened once more, audio sent again. |
| A connection dies without closing, as a phone's can | 3 seconds of audio piling up unsent counts as a drop on the phone. On the server, audio for Sarvam that has not gone down for 3 seconds does, looked at on a timer, so it is noticed even when no more audio comes. |
| The phone stops reading what the server sends | Past 256 KB of words waiting, the server lets it go. |
| Sarvam sends something that is not an event as it describes them (`null`, a list, a final with times outside the audio) | Dropped, or the bad part left out; the server keeps running. |
| A request to the server with an address that cannot be read | Turned away; the server keeps running. Before this was fixed, one such request stopped the whole server. |
| The socket drops again before any final has come | `onError`, with the speech no final covered as WAV clips of at most 25 seconds. The allowance of one more try comes back only with a final, so a socket that keeps opening and dropping cannot pay for the same audio again and again. |
| The phone sleeps or the screen locks mid-visit | Nothing arrives for 20 seconds, so the server lets it go as idle; Sarvam's socket is usually dead by then. On waking the phone opens a new one and sends again the audio no final covered (up to 5 minutes). Seen in run H's first try. Phase 2 should stop and restart live words when the app goes out of sight, as the clip path does through `micLost`. |
| Nothing is sent for 20 seconds (the browser's audio suspended, the screen locked) | `idle`: opened once more, then given up. Silence is not handed back. |
| Sarvam says its session is over but leaves its socket open (it did, every time) | The server closes it. |
| A weak uplink, under 256 kbit/s | The audio piles up and counts as a stalled connection, so the app falls back to clips. |
| A proxy in front of the server that does not pass WebSocket upgrades, or the scheme and host the page was loaded from | Every live socket is refused, and the app falls back to clips. Caddy passes both by default (below). |
| Caddy's settings are reloaded | Caddy closes every open WebSocket at once by default. Each phone opens its socket again and sends again the audio no final covered. `stream_close_delay` avoids it (below). |
| No final for 5 minutes | Nothing is let go: the session ends with `no_words` and hands every sample back for the clip path. |

## Behind Caddy

Caddy's `reverse_proxy` needs nothing added for live words. From Caddy's documentation (`reverse_proxy`, read 12 December 2026):

- **WebSocket upgrades** are proxied by default: Caddy performs the upgrade request, then passes the connection through both ways.
- **Headers**: Caddy passes on the incoming `Host` unchanged, and sets `X-Forwarded-For`, `X-Forwarded-Proto` and `X-Forwarded-Host`, ignoring any the visitor sent. With this server's `trust proxy` of 1, Express then reads the visitor's address and the page's scheme and host from them, which is what the origin check and the budgets use. If something else stands in front of Caddy (a CDN), Caddy's `trusted_proxies` and this server's `trust proxy` both have to change.
- **Timeouts**: `stream_timeout`, which closes a WebSocket after a set time, is off by default. If it is set, keep it above `LIVE_SESSION_MINUTES` (30 minutes), or sessions are cut sooner; the phone opens a new one each time, which is safe but costs a reconnection. On a reload of its settings Caddy closes every WebSocket at once (`stream_close_delay`, off by default). The phones reconnect without losing speech, but all at once. To spare that, give live sockets time to end by themselves:

```
ginti.example.in {
	reverse_proxy localhost:8080 {
		stream_close_delay 5m
	}
}
```

The server itself closes a live socket after `LIVE_SESSION_MINUTES`, after 20 seconds without audio, and when a phone or Sarvam stops reading, so no socket outlives a visit.

## How app.js should use it (phase 2)

Phase 2 waits until the other changes to `app.js` (PRs #19 and #26) are merged; both now are. The coordinator settled its open questions on 12 December: voice labels stay, Try it drops what the phone itself says, and the language is passed for Hindi, Kannada and Punjabi screens. Only finals feed the instant answers and Claude; partials are only shown. Live finals follow the same visit rules as clips (PR #19): each session belongs to the visit it was started in (`visitRun`), and a partial, final or handed-back clip that arrives after the visit has changed is dropped, as a clip's words are; clips handed back by `onError` or `stop()` go through the same held-clip queue (`holdClip`, `clipQueue` in `public/voiceprints.js`) and its rules, never around it.

1. **Opt-in.** Only when the address has `?stt=live` and `/api/config` says Sarvam is there (`stt` true, `localSpeech` false). Load the module with `import('./live.js')` then, so nothing changes for anyone else; add `/live.js` to the cached files in `public/sw.js` (its test requires every module `app.js` loads, `import()` included).
2. **Start.** Open the microphone as `listenWithSarvam` does, keep its level meter (it drives the wave and "bring the phone closer"), and call `startLive({ stream, language, ... })`. Pass the screen's language when it is Hindi, Kannada or Punjabi (`hi-IN`, `kn-IN`, `pa-IN`); otherwise leave it out, and Sarvam tells the language itself. If `startLive` throws, use `listenWithSarvam` as today.
3. **Show live words.** On `onPartial`, show the words in the conversation as one provisional line per `utterance`, in grey, replaced in place by each new partial. Never read answers from a partial.
4. **On each final**, replace that line with the final words. Run the instant answers of `public/quick.js` (`quickAnswers({ line, before, persons })`) on it at once, and add the words to the stretch waiting for Claude.
5. **Claude, in batches as today.** `fill()` sends one stretch at a time and sends what was heard meanwhile with the next. A final can start `fill()` straight away: the half second of quiet that ended it is the pause the clip path waits for anyway.
6. **Fall back, losing nothing.** On `onError`, switch to `listenWithSarvam` for the rest of the visit, and send each of `clips`, in order and before any new clip, through `clipRecorded(clip, false, false)`. On `limit_reached`, say so as the clip path does. When the enumerator stops, or the microphone is lost (`micLost`), `await stop()` and send any clips it gives back the same way, so they are held on the phone when offline.
7. **Try it.** While the phone itself is speaking, the clip path throws its own voice away. In live mode, drop the partials and finals that arrive while it speaks.
8. **Voices.** Live finals come without voiceprint turns, so voice labels come from the clips as today: in live mode the phone still cuts clips at pauses and sends each to `/api/voiceprint` for its turns only (the server's own models, no cost, no words from Sarvam). Each final takes the voice of the turn it overlaps most in time, using its `start` and `end` (seconds from the moment `startLive` began reading the microphone). If that fails, the final is shown without a voice label.

## Not done

- **Not in `app.js`** (phase 2, above).
- **Not tried on a phone.** The capture in `startLive` (AudioWorklet, the ScriptProcessor fallback, Safari's suspended audio) has no browser test here; everything after it is tested in Node.
- **Sending only speech.** The phone could stop sending after a few seconds of quiet (keeping Sarvam's socket open with pings) to pay for less silence. Not built.
- **Half the data.** Sarvam also takes 8-bit μ-law audio, half the size. Not tried, as it may cost accuracy.

## Live calls

Every call to Sarvam made for this note, at ₹0.49 a minute. Each was checked against a cap of ₹60 before it was made. No call was made to Claude.

| Run | Audio sent | Billed (Sarvam's `session.end`) | Counted |
| --- | --- | --- | --- |
| A first look, straight to Sarvam | 9 s | 9 s | ₹0.07 |
| A, A again (a first try at B that ran with A's settings), B, C, D | 5 × 67.2 s | 67.2 s each | ₹2.74 |
| A first try at C, stopped part-way | up to 67.2 s | counted whole | ₹0.55 |
| E, F first try, F, G | 4 × 67.2 s, with audio sent again | not all reported; G nothing | ₹2.20 |
| H first try (the computer slept 2 minutes in) | about 2 minutes | not reported | ₹4.94 |
| H | 604.8 s | 604.8 s | ₹4.94 |

In all **₹15.45 counted**. The ledger counts every second planned for a run, so it is above what Sarvam billed, which comes to about ₹11.
