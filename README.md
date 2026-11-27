# Ginti घर

Talk with the family, and the Census 2027 sheet fills itself.

A census enumerator sits down with a family and they talk the way people normally do, in Hindi, Hinglish or another Indian language. The phone listens to the whole conversation and fills the census answers for every member while they speak. The enumerator then sees what is still missing, asks only those questions, corrects anything by hand, reads the sheet back to the family, and saves it to enter into the official census app.

This is an unofficial helper. It does not submit anything to the government. It covers all 40 questions notified for the population count, listed in `QUESTIONS.md`: who each person is, schooling, work, moving, children, vaccination, bank accounts, whether the person has a driving licence, and the mobile, Aadhaar, voter ID and Indian passport numbers.

## Run it

```bash
docker compose up --build
```

Then open http://localhost:8080. The app starts with no keys and plays a demo visit. Features that need a key say "key not set".

Without Docker: `npm install`, then `npm start`.

## Keys (both optional)

Copy `.env.example` to `.env`.

- `ANTHROPIC_API_KEY`: lets the app fill the sheet from live speech.
- `SARVAM_API_KEY`: speech recognition for mixed Indian languages. Without it the app uses Chrome's built-in speech recognition.

## How it works

1. The browser records the visit as a chain of short clips, cut at pauses, and gets a transcript for each (Sarvam, or the browser's own recognition). Silent clips are dropped.
2. The server sends each new stretch of conversation, a little of what came before, and the sheet so far to Claude. Claude returns only the fields that stretch establishes. It first splits the stretch into turns and marks each as the enumerator's or the family's, which the screen shows, and then enters only what a family member said or agreed to, never the enumerator's question and never a guess. Relatives who do not live in the house are left out.
3. Code in `public/schema.js`, not the model, decides what is still missing and who each question applies to (work details only for workers, children only for married women, voter ID only for adults). Anything no member has answered is listed once for the whole family.
4. ID numbers are written exactly as heard and never repaired. Code checks that a mobile number has 10 digits and an Aadhaar number 12, and marks any other count for the enumerator to check.
5. The enumerator can tap any answer to correct it, have the sheet read back to the family in Hindi, and finish with a sheet and QR code. Each household is kept on the phone with its house, building and block number and a mark for "pending" or "entered in the official app", and all of them can be exported as one spreadsheet file.
6. When the enumerator introduces themselves by voice at the start, the app keeps that as a sample of their voice. Later clips go to Sarvam's batch service with the introduction in front, so each line comes back marked with whose voice it is. If that fails, the app falls back to step 2's reading of the words.

## Languages

The screen text and the question guide are in English and the 22 Indian languages Sarvam's models cover. English is in `public/i18n.js` and each other language is one file in `public/lang/`. Hindi and Punjabi were written by hand. The other 20 were produced with Sarvam's translation service by `scripts/translate.mjs` and have not been checked by native speakers, so expect mistakes in them. Answers on the sheet stay in the short English form Claude writes, and the read-back is in Hindi.

## Sign-in

The sign-in screen is a stand-in to show where a real one would go. It accepts any ID, checks nothing and stores nothing.

## Privacy

- The enumerator is asked to tell the family the phone is listening before starting.
- The server stores and logs nothing that is said. Audio is sent for transcription and not kept.
- To tell the enumerator's voice from the family's, the app keeps the enumerator's spoken introduction in the browser's memory and sends it along with each clip. It stays there across households until the page is closed or reloaded. Without an introduction the app tells speakers apart by their words alone.
- With keys set, the audio goes to Sarvam and the transcript to Claude to be understood. That includes any ID number said aloud. A real deployment would need this to run inside the census office's own systems.
- Households are saved in the browser's own storage on the enumerator's phone, ID numbers included, so a day's work is not lost when the page reloads. They never go to our server. Each one can be deleted, and one button deletes them all; the app asks the enumerator to do that once a household is entered in the official app. Anyone who can open the phone's browser can read them, as the sign-in is only a stand-in. The share link carries the answers inside the link itself, in the part browsers never send to a server. Anyone who scans the code or holds the printout can read them.
- Bank account numbers, card numbers, PINs and OTPs are never recorded, even if someone says them aloud. The census asks only how many accounts a person has.
- Test with made-up ID numbers. The demo family's numbers are invented.

## Not yet verified

- The list of 40 questions was checked on 28 Nov 2026 against the official gazette notification (S.O. 4505(E), 14 Aug 2026, on censusindia.gov.in) and matches it item for item. The answer options under each question were not checked: the gazette gives titles only, and the official form and enumerator manual were not public when we looked. Our options come from an unofficial helper app whose author says he is a primary school teacher; we have not verified that.
- Who each question is asked of (for example, children only of married women) follows the 2011 census and may differ in 2027.
- Some sub-parts are not separate fields yet: a parent's date of birth, birthplace and religion (questions 11 and 12), and the type of disability (13b) is noted as free text.
- The Bhojpuri lines in the demo are approximate.
- Telling voices apart has only been tried with computer voices, not with real people in a real room.
- The 20 machine-translated languages have not been read by anyone who speaks them.

## Tests

```bash
npm test
```
