# Ginti घर

[![tests](https://github.com/RohanSrivastavaa/r2-build/actions/workflows/test.yml/badge.svg)](https://github.com/RohanSrivastavaa/r2-build/actions/workflows/test.yml)

Talk with the family, and the Census 2027 sheet fills itself.

**[Try the demo](https://gintighar.starksi.dev)** (no keys, so it plays a scripted visit)

Built for India Runs on Voice (Scaler × Wispr Flow), Round 2. Theme: public infrastructure and civic services.

## The problem

Census 2027 is India's first digital census. About 31 lakh enumerators and supervisors have been mobilised to collect it on mobile phones ([Press Information Bureau, 25 April 2026](https://static.pib.gov.in/WriteReadData/specificdocs/documents/2026/apr/doc2026425856601.pdf)). For the population count the government has notified 40 questions, asked about every member of every household ([Gazette notification S.O. 4505(E), 14 August 2026](https://censusindia.gov.in/nada/index.php/catalog/47163/download/51410/GAZ_NOTIFICATION_15.pdf)).

So the enumerator has to type dozens of answers per person into a phone while a family talks to them in whatever mix of languages they speak at home. Typing and listening compete: either the conversation turns into a slow, stilted interview, or the enumerator takes notes and enters everything later from memory. We found no public figure for how long a household takes, so we do not quote one.

## What it does

A census enumerator sits down with a family and they talk the way people normally do, in Hindi, Hinglish or another Indian language. The phone listens to the whole conversation and fills the census answers for every member while they speak. The enumerator then sees what is still missing, asks only those questions, corrects anything by hand, reads the sheet back to the family, and saves it to enter into the official census app.

It also works with no signal: the visit is recorded on the phone and the sheet fills once the phone is back online. The app can be installed to the home screen and opens with no connection.

This is an unofficial prototype. It does not submit anything to the government. With keys set it sends audio and text to outside services, so in this setup it must not be used in a real census interview: try it with made-up households. It covers all 40 questions notified for the population count, listed in `QUESTIONS.md`: who each person is, schooling, work, moving, children, vaccination, bank accounts, whether the person has a driving licence, and the mobile, Aadhaar, voter ID and Indian passport numbers.

## Run it

```bash
docker compose up --build
```

The build fetches two small open models for telling voices apart (about 35 MB). If they cannot be fetched, the build still succeeds and the app runs without them.

Then open http://localhost:8080. The app starts with no keys and plays a demo visit. Features that need a key say "key not set".

Without Docker: `npm install`, `npm run models`, then `npm start`.

## Keys (both optional)

Copy `.env.example` to `.env`.

- `ANTHROPIC_API_KEY`: lets the app fill the sheet from live speech. Requests use Claude's fast mode (about twice the speed, measured at roughly 1.5 seconds a stretch instead of 2.7 on a replayed visit) and fall back to standard speed on an account or model that does not have it.
- `SARVAM_API_KEY`: speech recognition for mixed Indian languages. Without it the app uses Chrome's built-in speech recognition.

With the Claude key set, a "Try it" button appears. For someone trying the app alone, the phone then plays the enumerator's part from recordings: two short lines that each ask a few simple things at once (the head of the house's name, age, work and schooling; then who else lives there). The visitor answers aloud as the family, in their own words, and the sheet fills from what they say. Where the microphone cannot be used, the answers can be typed.

### Limits for a public copy

A copy that anyone can open, with keys set, would let anyone spend them. Four more settings give each day and each visitor a budget: `DAILY_SPEECH_MINUTES`, `VISITOR_SPEECH_MINUTES`, `DAILY_CLAUDE_REQUESTS` and `VISITOR_CLAUDE_REQUESTS`. Past a limit the server answers as if that key were not set, and the app falls back the way it already does: speech to the browser's own recognition, filling the sheet to the recorded demo visit. The counts are kept in memory only, by the visitor's address, and start again at midnight UTC. Leave the settings empty for no limit.

## How it works

1. The browser records the visit as a chain of short clips, cut at pauses, and gets a transcript for each (Sarvam, or the browser's own recognition). Silent clips are dropped.
2. The server sends each new stretch of conversation, a little of what came before, and the sheet so far to Claude. Claude returns only the fields that stretch establishes. It first splits the stretch into turns and marks each as the enumerator's or the family's, which the screen shows, and then enters only what a family member said or agreed to, never the enumerator's question and never a guess. Relatives who do not live in the house are left out.
3. Code in `public/schema.js`, not the model, decides what is still missing and who each question applies to (work details only for workers, children only for married women, voter ID only for adults). Anything no member has answered is listed once for the whole family.
4. ID numbers are written exactly as heard and never repaired. Code checks that a mobile number has 10 digits and an Aadhaar number 12, and marks any other count for the enumerator to check. Code also looks for the digits of every ID number in what was heard, and marks the number for checking when it cannot find them there, whatever the model said of it. It reads written digits and single-digit words in Hindi and English; a number said in Hindi two-digit words ("अट्ठानवे") is not read, so it is marked too. An Aadhaar number shows with only its last four digits on the sheet, in the spreadsheet file and in the shared sheet; the whole number stays on the phone and shows when the enumerator opens that answer.
5. Every answer comes with how sure the app is. Claude says for each one whether the words plainly support it; an approximate, hesitant, garbled or ambiguous one is still entered but shows in red with the word "Check". So does everything filled from a clip the phone could barely hear. The mark stays, on the saved sheet and in the spreadsheet too, until the family says the answer again plainly or the enumerator taps "It is correct" or types it in.
6. The sheet fills on the same screen as the visit, and the conversation is kept to its latest line. On a phone a short buzz marks each batch of answers, so the enumerator can keep looking at the family; a double buzz means something needs checking. The screen is kept on while the app listens, where the browser allows it, because a locked phone stops the microphone. The next question to ask shows at the top, one at a time. The enumerator can tap any answer to see the part of the conversation it came from and to correct it, have the sheet read back to the family in Hindi, and finish with a sheet and QR code. On finishing a household the app asks once which house it was (house, building and block number), which can be left for later. Each household is kept on the phone with those numbers and a mark for "pending" or "entered in the official app", and all of them can be exported as one spreadsheet file.
7. With no connection the visit is still recorded. The clips wait in the phone's own storage, tagged with their household, and the screen says how many are waiting; the enumerator can number the house and go on to the next one. Once the phone is back online the clips are read into the sheet in order, by the same speech and Claude steps, and each clip is deleted as soon as Claude has read it. One button on the Homes page does this for every household with clips waiting. A small service worker (`public/sw.js`) keeps a copy of the app's pages on the phone, so it also opens with no connection; nothing under `/api` is kept in that copy.
8. Each person keeps one voice for the whole visit. The server cuts every clip into turns and gives each turn a "voiceprint", a list of numbers that comes out close for the same person and far apart for different people. Two small open models do this inside the server (pyannote segmentation and 3D-Speaker CAM++, run with sherpa-onnx, about 35 MB together), so it needs no key and no audio goes anywhere for it. The browser keeps the voiceprints for the visit and matches each new turn to them (`public/voiceprints.js`). The voice that gives the introduction is the enumerator's. When someone says who they are ("मैं मनोज"), or speaks about themselves just after being introduced or asked by name, Claude ties that voice to that person on the sheet (to the person, not the name, so the label follows if the name is corrected later), and from then on a statement in that voice with no name in it ("मेरा नंबर ...") goes to the right person, and the conversation shows their name on their lines. Each turn then goes to Sarvam for its words. A turn under three seconds gives Sarvam too little to tell the language from (a two-second Bhojpuri line once came back in Gujarati letters), so it is sent with the language that voice spoke in its longer turns.
9. If the voiceprint models are not there, the app falls back to the earlier way: each clip also goes to Sarvam's batch service with the enumerator's introduction in front, so each line comes back marked as the enumerator's voice or the family's. That takes about 6 seconds, so it runs alongside the quick transcript and corrects the labels when it arrives. If that fails too, Claude works out who is speaking from the words.

## When things go wrong

| What happens | What the app does |
| --- | --- |
| The phone can barely hear | A banner says "Can't hear clearly. Bring the phone closer." Everything filled from that clip is marked in red with "Check". |
| The app is not sure of an answer (approximate, hesitant, garbled, or unclear whose it is) | The answer is still filled, in red with "Check", and the phone buzzes twice instead of once. The mark clears when the family repeats it plainly, or the enumerator taps "It is correct" or types it in. |
| A mobile or Aadhaar number has the wrong count of digits | It is written exactly as heard, never repaired, and marked to check with the count it should have. |
| The model writes a digit nobody said | Code looks for the digits of each mobile, Aadhaar, voter and passport number in what was heard. A number it cannot find there is marked in red with "Check". |
| An answer is wrong | Tap it to see the part of the conversation it came from, then pick or type the right one. If the family corrects it aloud, the sheet follows. |
| A required answer is missing | The "To ask" page lists it as a question ready to read out, and the next one shows at the top of the visit. Questions that do not apply to a person are left out. |
| Someone on the sheet does not live in the house | They are removed when the family says so, or with "Remove from the sheet". |
| The family will not answer, or does not know | The answer is recorded as "not stated". |
| Someone says a bank account number, card number, PIN or OTP aloud | It is never recorded. |
| There is no signal | The visit is recorded on the phone, the enumerator can move on to the next household, and the sheets fill once the phone is back online. |
| Claude cannot be reached or is busy | What was heard is kept and sent again with the next stretch. A recorded clip is deleted only after Claude has read it. |
| The voices cannot be told apart | The app goes back to working out who is speaking from the words. |
| The page reloads or the browser closes | Every household is saved on the phone as it fills, so the day's work is still there. |
| A public copy has used up its budget for the day, or a visitor theirs | The app says so and carries on as if that key were not set. |
| No keys are set | The app plays a recorded demo visit (the conversation from our video, with the answers a run with keys gave for it) and says which key is missing. Without a Sarvam key it uses the browser's own speech recognition. |

## Languages

The screen text and the question guide are in English and the 22 Indian languages Sarvam's models cover. English is in `public/i18n.js` and each other language is one file in `public/lang/`. Hindi and Punjabi were written by hand. The other 20 were produced with Sarvam's translation service by `scripts/translate.mjs` and have not been checked by native speakers, so expect mistakes in them. Answers are stored in the short English form Claude writes, which the rules and the spreadsheet file use. On the sheet they show in the language of the screen: the fixed options (such as "currently married") are translated in Hindi and Punjabi, and Claude also writes each free answer, such as a name or an occupation, as a reader of the screen's language would, in any of the 22 languages. An answer filled before the language was changed keeps the wording it had, and so does one typed by hand. The read-back is in Hindi.

## Sign-in

The start screen is a stand-in to show where a real sign-in would go. It is one tap, checks nothing and stores nothing.

## Design

Built for a phone held in one hand, outdoors, on a cheap handset: solid surfaces, dark text on white at 4.5 to 1 contrast or better, large type and large things to tap, and no effects that slow an old phone down.

## Privacy

- The enumerator is asked to tell the family the phone is listening before starting.
- The server stores and logs nothing that is said. Audio is sent for transcription and not kept.
- The one time audio is kept is with no connection: the clips then stay in the phone's own storage until the sheet has been filled from them, and are deleted clip by clip as that happens. They are also deleted with their household. The words the enumerator is asked to say to the family mention this.
- To tell voices apart, the app keeps a voiceprint of each person in the browser's memory: a list of numbers, not sound. The family's voiceprints are dropped when the household is finished, and the enumerator's when the page is closed or they sign out. They are worked out on our own server, which keeps nothing. Without the voiceprint models, the enumerator's spoken introduction is kept in memory instead and sent with each clip.
- With keys set, the audio goes to Sarvam and the transcript to Claude to be understood. That includes any ID number said aloud. A real deployment would need this to run inside the census office's own systems.
- Households are saved in the browser's own storage on the enumerator's phone, ID numbers included, so a day's work is not lost when the page reloads. They never go to our server. Each one can be deleted, and one button deletes them all; the app asks the enumerator to do that once a household is entered in the official app. Anyone who can open the phone's browser can read them, as the sign-in is only a stand-in. The share link carries the answers inside the link itself, in the part browsers never send to a server. Anyone who scans the code or holds the printout can read them.
- Bank account numbers, card numbers, PINs and OTPs are never recorded, even if someone says them aloud. The census asks only how many accounts a person has.
- Test with made-up ID numbers. The demo family's numbers are invented.

## Not yet verified

- The list of 40 questions was checked on 28 Nov 2026 against the official gazette notification (S.O. 4505(E), 14 Aug 2026, on censusindia.gov.in) and matches it item for item. The answer options under each question were not checked: the gazette gives titles only, and the official form and enumerator manual were not public when we looked. Our options come from an unofficial helper app whose author says he is a primary school teacher; we have not verified that.
- Who each question is asked of (for example, children only of married women) follows the 2011 census and may differ in 2027.
- Some sub-parts are not separate fields yet: a parent's date of birth, birthplace and religion (questions 11 and 12), and the type of disability (13b) is noted as free text.
- The Bhojpuri lines in the demo are approximate.
- Telling voices apart has only been tried with computer voices, not with real people in a real room. On a scripted six-voice conversation played into the microphone with the real Sarvam and Claude services (29 Nov 2026), all 22 lines were given to the right voice and the sheet filled for all five family members; the answer reached the sheet 2 to 4.5 seconds after a clip ended. Relatives who sound alike, children, noise and people talking over each other are untested.
- Recording with no connection has been tried with a simulated microphone and a simulated loss of connection, across two households and a page reload. It has not been tried on a real phone with the signal really gone, and a phone's browser may clear a closed tab's storage when the phone runs short of space.
- The red "Check" marks have been tried on the demo visit and with a simulated microphone, not on real speech. How often Claude marks an answer varied from 1 to 5 of about 70 between runs.
- The 20 machine-translated languages have not been read by anyone who speaks them.

## Tests

```bash
npm test
```

## Built with Wispr Flow

We used Wispr Flow to dictate while building Ginti घर.
