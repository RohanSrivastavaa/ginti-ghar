# Instant offline answers (`public/quick.js`)

Today every answer on the sheet waits for Claude (about 2 to 5 seconds on a live connection, and nothing at all when the phone is offline). `public/quick.js` is an on-device, zero-cost, zero-dependency extractor that reads each heard line the moment it arrives and fills only the easy answers it is sure of. Claude still reads every stretch and has the last word when online.

**Phase 1 status:** `public/quick.js`, `test/quick.test.js`, and `lab/quickscore.js` are built and measured. It is **not** wired into `public/app.js` yet.

## Target and headline numbers

Because a wrong instant answer is worse than none, the target is **at least 98% precision per field** on the 142 simulated lab households. Rules below 98% were dropped.

### 142 lab households (`turns-script.json`, evaluated turn by turn with no Claude)

| Field | Given | Right | Wrong | Not in key (extra person) | Precision | Keyed filled (coverage) | Quick right, Claude wrong/empty | Quick wrong, Claude right |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `name` | 217 | 213 | 2 | 2 | 98.2% | 215 of 606 (35.5%) | 1 | 2 |
| `relation` | 78 | 78 | 0 | 0 | 100.0% | 78 of 605 (12.9%) | 1 | 0 |
| `sex` | 130 | 129 | 0 | 1 | 99.2% | 129 of 608 (21.2%) | 1 | 0 |
| `age` | 60 | 59 | 0 | 1 | 98.3% | 59 of 595 (9.9%) | 0 | 0 |
| `marital_status` | 45 | 45 | 0 | 0 | 100.0% | 45 of 495 (9.1%) | 0 | 0 |
| **All 5 fields** | **530** | **524** | **2** | **4** | **98.9%** | **526 of 2,909 (18.1%)** | **3** | **2** |

- **Split-half check:** Precision holds on both halves (`h001`–`h071`: `98.9%`, `270/273`; `h072`–`h142`: `98.8%`, `254/257`).
- **Without voice labels (`script-nolabels`, 141 households):** `482` right of `488` given (**98.8%** precision): `name` `98.1%`, `relation` `100.0%`, `sex` `99.2%`, `age` `98.3%`, `marital_status` `100.0%`.
- **Yes/no fields (`literate`, `digital_literate`, `driving_licence`):** `0` triggers across the 142 simulated scripts (the simulated households rarely use single-person yes/no answers to those three questions; behaviour is verified in `test/quick.test.js`). Across all 8 tracked fields (`3,412` keyed answers), overall coverage is `15.4%` (`526/3,412`).
- **What the 6 errors on `script` were:**
  - `h040` (`name` + `age`): the child introduced himself by his nickname (`"हम गोलू, बारह साल!"`) before his mother corrected his school name to `Abhishek` on the next turn.
  - `h049` and `h118` (`name`): `रमेश उराँव` / `सुनील उरांव` transliterated literally to `Ramesh Uranv` / `Sunil Uranv`, while the key uses `Oraon` (a surname spelling difference `quickscore.js`'s string matcher does not equate, counted as `Quick wrong, Claude right`).
  - `h120` (`name` + `sex`): turn 9 listed `"बेटा पंकज"` among the 7 people in the house; turn 24 clarified he has lived in Surat for 6 years.
- **Where Quick beat Claude (`h041`):** `quick.js` captured `Sana` (`daughter-in-law`, `female`) where Claude's final sheet had left her empty.

### Audio transcripts (26 voiced households) and demo visits

| Version | Households | Given | Right | Precision | Notes |
| --- | --- | --- | --- | --- | --- |
| `scribe-clean` | 26 | 130 | 130 | 100.0% | `name` 42.5%, `relation` 14.3%, `sex` 25.4%, `age` 21.5%, `marital_status` 16.3% |
| `scribe-home` | 26 | 141 | 141 | 100.0% | `name` 46.0%, `relation` 16.1%, `sex` 28.9%, `age` 21.5%, `marital_status` 17.4% |
| `scribe-home-nolabels` | 26 | 131 | 131 | 100.0% | `100.0%` on every field |
| `scribe-far` | 26 | 126 | 125 | 99.2% | `name` 97.9% (1 ASR error in `h003`: heard "Thakur" for "Yadav"); all other fields 100.0% |
| `local-home` (open Whisper) | 26 | 14 | 13 | 92.9% | 1 garbled transcript in `h025`; low coverage because the local model wrote fewer clean introductions |
| `demo (Kannada)` | 1 | 11 | 11 | 100.0% | `name` 3/4, `relation` 2/4, `sex` 2/4, `age` 2/4, `marital_status` 2/3 |
| `demo (Hindi)` | 1 | 16 | 14 | 87.5% | Both misses are `Chintu` (6), renamed to `Aarav` by his mother on the next turn |

## What is covered

All rules require an exact quote from the heard line (`quoteFound` passes) and skip whenever unsure or when the field is already filled on the sheet. Supported languages: Hindi (Devanagari, common dialect forms, and Roman Hindi), English, and Kannada.

1. **Self-introduction (`name`):** `"मैं जगदीश प्रसाद..."`, `"मेरा नाम सुनीता देवी है"`, `"main Ramesh, 30 saal"`, `"My name is Rohan Mehta"`, `"I'm Kavita"`, `"ನಾನು ಶಿವಕುಮಾರ್"`, `"ನನ್ನ ಹೆಸರು ದೀಪಾ ಶೆಟ್ಟಿ"`, transliterating Devanagari and Kannada names to plain Roman letters (`roman()`).
2. **Head of household (`relation = 'head'`):** Explicitly stating it (`"मुखिया मैं हूँ"`, `"मैं नसीम अहमद सिद्दीक़ी, घर का सरबराह"`, `"ನಾನು ಶಿವಕುಮಾರ್, ಮನೆ ಯಜಮಾನ"`) or answering `"घर के मुखिया कौन हैं?"` with `"मैं <Name>"`, provided no head is already on the sheet and no one answered after that question.
3. **Relation words (`name`, `sex`, `relation`, `marital_status`):** `"मेरी पत्नी कमला देवी"`, `"छोटा भाई राकेश"`, `"ನಮ್ಮ ಮಗಳು ಕಾವ್ಯ"`, `"ये मीना, मेरी wife, 41 की"`, `"अम्मा जी कलावती"`.
   - `sex` comes from the relation word (`wife` -> `female`, `son` -> `male`).
   - `marital_status = 'currently married'` comes from `wife`/`husband` (and sets the speaker's own `marital_status` when the head or head's wife says `"my wife"`/`"my husband"`).
   - `relation` to head is filled only when the speaker is known to be `head` or `wife` and uses `"my"`/`"our"` (never for `"his wife"` or a wife's `"my brother"`).
   - Mentions of deceased people, visiting guests (`"दो दिन के लिए"`, `"परसों चला जाएगा"`, `"पाहुन"`), or relatives living elsewhere (`"वो सूरत में है"`, `"बियाह बक्सर में हो गया"`) are skipped.
4. **Ages (`age`):** Only exact, plain ages tied to one person:
   - Right after a name or relation (`"फ़राज़, 30 साल"`, `"बेटी पूजा, 23"`, `"Kavya, 20 years"`, `"ಲಕ್ಷ್ಮಮ್ಮ, 55 ವರ್ಷ"`).
   - Right after `"I am"` / `"my age"` (`"मैं 30 saal का हूँ"`, `"I am 26 years old"`, `"मेरी उम्र पचास"`, `"ನನ್ನ ವಯಸ್ಸು 30"`).
   - Pronominal age when one person was just named (`"मेरी बेटी पूजा है। इसकी उम्र 14 है।"`, `"ಅವಳಿಗೆ 20 ವರ್ಷ"`).
   - Approximate ages (`"लगभग पचास"`), negated ages (`"45 ना"`), family counts (`"हम चार हैं"`), and spoken phone/Aadhaar digits (`"नौ, आठ, सात..."`) are skipped.
5. **Speaker verb agreement (`sex`):** First-person singular `"मैं ... हूँ / था / थी"` (`"मैं घर संभालती हूँ"` -> `female`, `"मैं सैंतालीस का हूँ"` -> `male`), never `"हम"` which can be plural or gender-neutral.
6. **Direct yes/no answers (`literate`, `digital_literate`, `driving_licence`):** When the enumerator's previous line unambiguously asks one of these three questions about one named person (or `"you"` for a known speaker), without plural/negated phrasing, and the reply begins with a clear yes or no (`"हाँ"`, `"नहीं"`, `"Yes"`, `"No"`, `"ಹೌದು"`, `"ಇಲ್ಲ"`) without qualification (`"अंगूठा"`, `"बस नाम"`).

## What is not covered (and rules dropped)

- **Dropped rules (below 98% precision):**
  - `head: named` (bare name at start of line after `"who is the head?"`): **9.1%** (`1/11`) — false-triggered on greetings, `"Madam"`, dialect pronouns, and calling children in the room (`"पिंकी, TV धीमा कर"`).
  - `age: own introduction` (age in a later clause of a self-introduction): **83.3%** (`5/6` on `script`, `0/1` on both demos) — triggered on self-reported head ages corrected on the next turn (`45 -> 54`, `68 -> 69`, `61 -> 62`).
- **Not attempted offline:** Free-text fields (occupation, industry, education level, birthplace, migration, caste/religion), multi-turn corrections across speakers, long ID numbers (handled by `numberHider` + Claude), and implicit yes/no answers to multi-person or broad questions (`"गाड़ी, फ़ोन, इंटरनेट?"`).

## Simulated data caveat

All 142 household transcripts and the 26 audio-voiced sets in `lab/` are **simulated** (written by Claude from scenario briefs and voiced with computer speech, with deliberate `45 -> 54` age corrections and no Kannada/South Indian households in the 142-household set). Kannada behaviour is measured only on the recorded Kannada demo (`demo-kn.js`) and unit tests (`test/quick.test.js`). Real doorstep visits have noisier audio, dialect variation, and different error modes; precision should be re-checked with `lab/realscore.js` on real visits.

## Proposed `app.js` wiring (Phase 2 — not yet applied)

1. Run `quickAnswers({ line, before, persons })` synchronously inside `understand()` as each transcribed or typed line arrives, before sending to `/api/extract`.
2. Keep provisional quick answers separate from committed `state.persons` (or mark them `provisional: 'quick'`), rendering a merged preview on the sheet with a `"heard offline"` tag when offline or when `!state.config.llm`.
3. Never overwrite any answer already filled by Claude or edited/cleared by the enumerator (`person.cleared`, `source.byHand`).
4. When `/api/extract` returns `done`, drop the quick preview for that stretch and apply `done` as usual so Claude always confirms or replaces provisional answers.
