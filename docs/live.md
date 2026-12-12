# Live words while people talk

Today the phone records a clip, waits for a pause, sends the clip to Sarvam, and only then has words to show or send to Claude. With live words the microphone goes to Sarvam's real-time speech to text as it records, and words come back while the person is still talking.

**Status: in the app, opt-in.** Opening the app with `?stt=live` on its address, where this copy has Sarvam (`/api/config` says `stt` and not `localSpeech`), turns live words on. Without it nothing changes: the app records clips as before. The server bridge (`/api/live` in `server.js`) and the phone's module (`public/live.js`) came first (phase 1); `public/app.js` uses them as "In the app" below says (phase 2).

**Measured** numbers were timed on 12 December 2026 on a Mac, through the real pipeline: `public/live.js` → `server.js` → Sarvam, all in one process, so the phone-to-server network is not in them. On a phone, add the time a message takes between phone and server (about 0.05 to 0.15 seconds on a good 4G network; not measured). **Estimates** are worked out and say so.

## In short

- **Words while talking.** A word shows in the live line about **0.3 to 0.5 seconds** after it is said (median, in each of 5 runs with `fast` partials; 0.9 to 1.4 seconds for the slowest tenth). Estimated from the words each partial holds (see "How it was measured").
- **Settled words.** The final words of a sentence reach the phone **0.79 seconds** after its last word (median of 72 sentences in a 10-minute session; 0.88 for the slowest tenth, 1.51 at worst), with the end of a sentence set at half a second of quiet, by Sarvam's own ear (phase 1). With Sarvam's usual full second it was 1.24 to 1.30 seconds. The app now ends sentences at its own pauses instead (below).
- **Today**, the words of a clip come back about 1.1 to 3 seconds after the sentence ends (estimate from `docs/speed.md`: the 0.5-second pause, making the WAV, the upload, then Sarvam's 0.4 to 2 seconds), before Claude starts. Live finals arrive in under a second for 9 sentences in 10, and the first words show while the sentence is still being said.
- **The same words.** The finals matched what Sarvam's quick endpoint wrote for the same lines to within 1.1% of words (0.1% over the 10-minute session, 0% with the language set to Hindi).
- **Steady.** One socket held for 10 minutes with no fault, and every failure tried (Sarvam dropping, the phone dropping, a refused request) ended as designed, without losing speech.
- **Cost.** ₹0.49 a minute of audio at Sarvam's pay-as-you-go price, the same as the quick endpoint, but every second the microphone is open is paid for, silence included (Sarvam billed exactly the seconds sent). A 15-minute visit is about ₹7.35.
- **In the app**, with each sentence ended at the phone's own pauses (below): the first answer to a short reply came 0.57 to 0.73 seconds after the speech ended, against 0.76 to 0.98 seconds with clips, and an answer early in a long reply about as soon as with clips.
- **No speech is lost.** Audio stays on the phone until a final has covered it. A dropped socket is opened once more and that audio sent again; if that fails too, it comes back as WAV clips for the clip path.

## How it works

```
phone (public/live.js)  --binary PCM, 100 ms-->  server.js /api/live  --base64 JSON-->  Sarvam
                        <--ready/partial/final--                      <--events--------
```

**On the phone** (`public/live.js`):

- `startLive({ stream, language, muted, onPartial, onFinal, onError })` reads a microphone stream the app has already opened, with an AudioWorklet (or a ScriptProcessor where there is none), turns it into 16 kHz samples (each the mean of the samples it covers), and hands them to a session. It resolves to `{ stop }`. It throws when the browser cannot read the microphone this way, and the app then records clips as today. The stream stays the app's: its tracks keep running after `stop()` or a failure. Safari's audio is started again when it is suspended or interrupted (`asleep`), and on `stop()` the reader hands over the last milliseconds it holds before it is shut (`READER`). While `muted()` is true (the phone speaking in Try it), Sarvam is sent silence, those samples are marked as the phone's, and a change between the two ends a sentence.
- `liveSession({ url, onPartial, onFinal, onError })` is the part that talks to the server. It cuts the audio into 100 ms pieces of 16-bit samples and waits for `{ event: 'ready' }` before it sends any, so nothing said while the socket opens is lost: it goes as soon as Sarvam is listening.
- `onPartial({ utterance, text })`: the words of the sentence so far. Sarvam reads an utterance again from its start every half second or so, so its partial words can fall back to a shorter piece before growing again. A partial that is only the start of the words on screen is not passed on (`steadyPartial`), so the line does not flicker. Of 652 partials Sarvam sent in one run, 199 reached the app.
- `onFinal({ utterance, text, language, start, end })`: the settled words of one sentence. Utterances are numbered from 0 for the whole session, across reconnections. `start` and `end` say where the sentence lies, in seconds from the first audio the session was given, across reconnections too (null when Sarvam did not say), so a final can be matched with the voices heard at the same time.
- `onError({ error, message, clips })`: the session is over. `clips` is the speech no final covered, to the sample, with the last few milliseconds not yet a whole piece, as WAV clips of at most 25 seconds, ready for the clip path. Silence is not handed back.
- **What the phone keeps.** Every sample has its place, counted from the first, and each flush marks a place too; a sentence is the audio between two marks. The marks are kept until their audio is settled, and marked again where they were when the socket is opened again, so every final, on any socket, is for a known stretch of samples: the one whose end Sarvam names, or without times, the one it numbers it as. Sentences settle strictly in order, each in its place. A final with words, something in it loud enough to be speech and none of the phone speaking brings its words. A sentence whose final is blank, or never comes (Sarvam answers in order, so a later one's final means it never will), or holds some of the phone speaking, brings no words: its speech comes back as a clip in its place, before anything said after it, for the clip path to try. A sentence of quiet, or of the phone alone, settles as nothing. A late final, for a sentence already settled, brings nothing. Audio is let go once its sentence settles. If speech waits 5 minutes, live words are not working: the session ends with `no_words` and hands every kept sample back; quiet that waits that long goes first. That bounds what a phone holds to about 10 MB. From the moment `stop()` is called, a socket that drops, even for good, ends the stop with all that is kept, the microphone's last samples included, rather than failing.
- `flush()` asks Sarvam for a final now, at a pause the app has heard (`startLive` gives it too).
- **No words from quiet.** In a manual turn Sarvam can find words where there are none: a turn of 0.6 seconds of silence came back as "हाँ।". That is why a final needs something loud enough to be speech in its stretch, by the level the clip path uses (`LOUD`, 0.02), and why a partial waits until something loud has been sent since the last flush.
- `stop()` sends what is left, asks for the last final, and resolves to the clips of any speech no final covered (most often none) once the socket closes, or after 5 seconds at most.

**On the server** (`/api/live` in `server.js`):

- The Sarvam key stays on the server. The phone sends binary pieces; the server passes each on as `{ "event": "audio_input", "audio": "<base64>" }`, with `model=saaras:v4`, `mode=codemix` (as the clip path asks), `stream_type=fast`, `endpointing=manual`, `return_timestamps=true`, `sample_rate=16000`, `encoding=linear16`, and `language_code` from `?language=` when it is one Sarvam streams in, `auto` otherwise.
- **Where a sentence ends is the phone's to say.** Sarvam's own ear did not end a long reply at its short pauses, so every answer in it waited for the end (below), and its `flush`, which ends a sentence at once, works only with `endpointing=manual`: tried with Sarvam's ear on, a flush was ignored, and the final came at the end of the 11-second reply. So the server opens a turn (`speech_start`) when Sarvam is ready, ends it and opens the next (`flush`, `speech_start`) at each `{ event: 'flush' }` from the phone (a flush with no audio since the last is let pass, so the marks a phone sends again on a new socket all stand), and at the end sends `speech_end` and `end`. With manual turns Sarvam's ear is off, so it is not there as a backstop: the phone's flush after 8 seconds of talk, its clips of 25 seconds at most and the end of the session are.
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
- **Half a second of quiet** ends a sentence 0.4 to 0.5 seconds sooner than Sarvam's usual second. It is the pause that already ends a clip in `app.js`. It may cut a sentence where someone pauses mid-way; the words still all come, in two finals instead of one. The server used it until the phone took over ending sentences ("In the app" below), as it did not cut long replies at their shorter pauses.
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
| The phone sleeps or the screen locks mid-visit | Nothing arrives for 20 seconds, so the server lets it go as idle; Sarvam's socket is usually dead by then. On waking the phone opens a new one and sends again the audio no final covered (up to 5 minutes). Seen in run H's first try. In the app, a microphone taken away (`micLost`), as a call or a locked screen can do, ends live words as stopping the mic does, and the mic opens again with live words once the app is back on screen ("In the app", item 9). Not tried on a phone. |
| Nothing is sent for 20 seconds (the browser's audio suspended, the screen locked) | `idle`: opened once more, then given up. Silence is not handed back. |
| Sarvam says its session is over but leaves its socket open (it did, every time) | The server closes it. |
| A weak uplink, under 256 kbit/s | The audio piles up and counts as a stalled connection, so the app falls back to clips. |
| A proxy in front of the server that does not pass WebSocket upgrades, or the scheme and host the page was loaded from | Every live socket is refused, and the app falls back to clips. Caddy passes both by default (below). |
| Caddy's settings are reloaded | Caddy closes every open WebSocket at once by default. Each phone opens its socket again and sends again the audio no final covered. `stream_close_delay` avoids it (below). |
| Sarvam finds words in quiet, as it can in a manual turn ("हाँ।" from 0.6 seconds of silence) | A final over audio with nothing loud enough to be speech comes with no words, and a partial waits for something loud since the last flush. |
| The phone's flushes stop coming (a page from before this change, say) | Sarvam's ear is off in manual turns, so the turn stays open: its partials still come, and its final comes at the end of the session, or when the session reaches its longest length. |
| The recorder will not start (the microphone opens but MediaRecorder fails) | The run gives up its place in the order at once and lets go of the microphone, so the next tap of the mic records and sends clips as always. Before this was fixed, every later clip of the visit waited behind it, live words or not. |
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

## In the app (phase 2)

Built as the coordinator settled it on 12 December: voice labels stay, what the phone itself says in Try it is not used, the language is named for Hindi, Kannada and Punjabi screens, only finals feed the instant answers and Claude (partials are only shown), and live words follow the same visit rules as clips (PR #19). All of it is in `listenWithSarvam` and `openLive` in `public/app.js`.

1. **Opt-in.** Live words start only with `?stt=live` on the address and Sarvam there (`stt` true, `localSpeech` false), and not again in a visit where they failed. `public/live.js` holds only functions, so `app.js` loads it always, and it is kept for offline use in `public/sw.js` (cache `gintighar-v7`).
2. **One microphone.** `listenWithSarvam` opens the microphone and its level meter as always (the wave, "bring the phone closer"), and hands the same stream to `startLive`. The language is the screen's for Hindi, Kannada and Punjabi (`hi-IN`, `kn-IN`, `pa-IN`, `liveLanguage`), and Sarvam's to tell otherwise. If `startLive` throws, the clips carry the words as before.
3. **Live words in grey.** Each partial shows in the conversation as one grey line for its sentence, replaced in place by the next partial and by the final. Nothing is read from a partial.
4. **Each final** joins the visit's queue of clips (`finalHeard`), behind every clip and final before it, so the conversation keeps the order things were said in. When its turn comes it takes its sentence's place in the conversation and goes through `understand()`, so the instant answers of `public/quick.js` show straight away, and joins the words waiting for Claude. While clips of the visit wait on the phone, or there is no connection, it is kept on the phone too, as a clip of its own audio, and read with them later (the held-clip rules of PR #19). Each listening run hands over in its turn (`handoff`): one that has stopped, whose last final and clips may still be coming, holds back what the next run brings, for 8 seconds at most.
5. **Sentences end where clips do.** At each cut the clip cutter makes (fixed levels: half a second of pause, never under 2.5 seconds a clip; a silent stretch every 2.5 seconds), and after 8 seconds of talk with no cut, the app asks Sarvam for a final (`flush`), so the finals land where the clips would, and a long reply is not one final.
6. **Voices.** The clips are still cut at pauses as always, but in live mode each goes only to `/api/voiceprint` for its turns (no words, no Sarvam), one at a time and in order, and their times are put on the live session's clock. A final takes the voice that covers at least 60% of it (`voiceAt`), and none if no voice does, labelled for Claude as the clip path labels a turn, once the enumerator's voice is known. A final waits at most 1.5 seconds for its voice before going to Claude (`fill()` holds a line marked `waitVoice` and everything after it); without voiceprints, or with no times from Sarvam, it does not wait. If the voices cannot be read, the final goes without a label. Talk too soft to hear well since the last final marks what comes of it for checking, as a faint clip does. The clips are read for their voices one at a time (`taskLine`), and none is read or sent once the visit has changed: the one being read is stopped.
7. **Claude, in batches as today.** `fill()` sends one stretch at a time, and what is heard meanwhile goes with the next.
8. **Visits.** Everything a live session brings is for the visit it was started in (`visitRun`): a partial, final or clip handed back after the visit has changed is dropped.
9. **Fall back, losing nothing.** When live words fail (`onError`, whatever the reason), the clip being recorded is thrown away, the clips the session hands back go to `clipRecorded` in order, ahead of every clip after them, and the clips carry the words for the rest of the visit; the enumerator sees "Live words stopped. The words now come after each pause, as usual, and nothing said is lost." When the microphone stops, or is lost (`micLost`), the session's last words still come, and the clips it hands back go the same way, so they are kept on the phone when there is no connection (the held-clip rules of PR #19).
10. **Try it.** While the phone itself speaks, Sarvam is sent silence instead of the microphone, and those samples are marked as the phone's; the start and the end of its speaking end a sentence. A final whose stretch holds any of them brings no words, whenever it comes, so the phone's own voice never becomes words, and the family's answer still counts when its final comes while the phone has begun its next line.

### Measured in the app

Timed on 12 December 2026 through the whole app: a headless Brave, muted, with a made-up visit as its microphone (the enumerator's introduction and seven lines of the demo visit, `public/demo-audio/` 01, 02, 03, 05, 07, 08, 10 and 20, 68 seconds with 1.2 seconds between lines), the app on an English screen, and this server on the same machine with its keys, Sarvam and Claude live. Each run started from an empty phone. From the end of a line's speech to its first answer on the sheet (watched every 20 ms), three runs without `?stt=live`, two with live words ending sentences by Sarvam's own ear (as first built), and three with the phone ending them at its own pauses (as now):

| Line | What it gives first | Clips (default) | Live, Sarvam's ear | Live, the phone's pauses |
| --- | --- | --- | --- | --- |
| 5, "69। यह मेरी पत्नी है, कमला देवी, 63 की।" (6 s) | Kamla Devi, instant answer | 0.98, 0.85, 0.76 s | 0.92, 0.92 s | **0.73, 0.60, 0.65 s** |
| 10, "मैं चिंटू, 6 साल का, class 1 में।" (3.5 s) | Chintu, instant answer | 0.92, 0.82, 0.89 s | 1.04, 0.85 s | **0.58, 0.57, 0.60 s** |
| 10, the same | Class 1, Claude | 2.92, 9.74, 3.03 s | 3.09, 3.05 s | 1.72, 2.57, 2.60 s |
| 8, "मैं मनोज, इनका बेटा, 38 साल, … 12वीं तक पढ़ा हूँ।" (6.8 s) | Class 12, Claude, said last | 3.81, 13.98, 3.34 s | 3.57, 3.82 s | 2.79, 2.79, 2.97 s |
| 3, "ठीक है बेटा। मैं जगदीश प्रसाद, … 10वीं पास।" (11 s) | Class 10, Claude, said last | 3.73, 6.01, 3.48 s | 3.80, 3.71 s | 3.41, 3.36, 3.35 s |

An answer early in a long reply is better timed from when its words were said (the end of the part of the line, between pauses, that holds them):

| Line | Answer | Clips | Live, Sarvam's ear | Live, the phone's pauses |
| --- | --- | --- | --- | --- |
| 3 | Jagdish Prasad, said in its first three seconds | 0.73, 1.19, 0.70 s | 8.72, 8.74 s | 1.88, 0.60, 0.85 s |
| 8 | Manoj, said first | 2.77, 2.82, 2.83 s | 6.88, 6.88 s | 2.62, 2.70, 2.88 s |
| 20 | the mobile number, Claude, said in the first half | 2.75, 7.93, 2.92 s | 9.45, 8.61 s | 1.47, 2.76, 2.37 s |

What this shows:

- **Sarvam's own ear waited for the end of a long reply.** Its end of a sentence, half a second of quiet as it hears it, did not come inside these replies (their pauses are 0.3 to 0.5 seconds), so their finals, and every answer in them, came only at the end: 7 to 9 seconds after the words, where the clip path, which cuts at its own pauses, took 0.7 to 3 seconds.
- **With the phone ending sentences at its own pauses, live words land where the clips do** (line 3 came back as three finals, as it does as three clips), and early answers in a long reply came about as soon as with clips: 0.6 to 2.9 seconds after the words.
- **A short reply's first answer came 0.2 to 0.3 seconds sooner than with clips**: 0.57 to 0.73 seconds after the speech ended, against 0.76 to 0.98. The clip still has to be sent up after its pause; the live words already have been. Here the server was on the same machine: on a phone with a mobile network, the clip's upload takes longer, and live words should gain more.
- **Claude's answers came sooner and steadier**: 1.7 to 3.4 seconds, against 2.9 to 14 with clips, where a stretch can wait behind another. Both made 13 requests to Claude a visit.
- Two faults found by these runs, fixed: a final waiting for its voice did not show its instant answers until the voice came (1.45 seconds for line 3 in the first run, 0.6 to 0.7 since), and with manual turns, flushes over quiet came back as "हाँ।" (now dropped, above).

## Not done

- **Not tried on a phone.** The capture in `startLive` ran in a desktop browser (headless Brave, its AudioWorklet), not on a phone: the ScriptProcessor fallback and Safari's suspended audio are not tried. Everything after the capture is tested in Node.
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

For the measurement in the app (phase 2), against a cap of ₹15: five visits of 68.2 seconds through the app, three live and two with clips, counted whole at ₹0.56 each, **₹2.78 counted** (the clip path sends Sarvam only its clips, so it was billed less). The app also made its usual requests to Claude for them: 47 stretches (8 a live visit, 13 and 10 a clip visit) and a warm-up each, not priced here. Before them, one visit with no keys at all checked the run itself, at no cost.

For the phone ending sentences at its own pauses, against a cap of ₹10: four calls straight to Sarvam with line 3 (12 s each) to find out what `flush` does with Sarvam's ear on and off, ₹0.39, then four visits of 68.2 seconds through the app (three live, one with clips), ₹2.23; **₹2.62 counted**. The visits made their usual requests to Claude, 13 a visit, not priced here.
