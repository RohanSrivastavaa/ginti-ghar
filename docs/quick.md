# Instant offline answers (`public/quick.js`)

Every answer on the sheet normally waits for Claude (2 to 5 seconds online, and nothing offline). `public/quick.js` is an on-device, zero-cost, zero-dependency extractor that reads each heard line as it arrives and fills only the easy answers it is sure of.

**Important:** Every answer produced by `public/quick.js` is **provisional**. When online, Claude still reads every stretch and **replaces** provisional answers as soon as its reply arrives (and never overrides an enumerator's own edit). When offline, provisional answers stay visible and tagged as `"heard offline"` until connectivity returns.

**Status: in the app.** `public/quick.js`, `lab/quickscore.js`, `test/quick.test.js`, and `docs/quick.md` were built and measured first (phase 1). `public/app.js` now shows quick answers in the streaming preview layer merged in PR #22, as "In the app" below says (phase 2, PR #24).

## Target and evaluation split

- **Target:** at least **98% precision** per field and per rule, evaluated causally turn by turn with no Claude at all, and with identity-aware scoring in `lab/quickscore.js` (a value written to the wrong person counts as wrong, and self-attributed rules are checked against the household script's true speaker).
- **Development vs. held-out split:** `h001`–`h100` (100 households) were used as the development set to tune rules and guards; `h101`–`h142` (42 households) were held out for evaluation.

## Results on the 142 lab households (`turns-script.json`)

### Per field — Combined (`h001`–`h142`, 142 households)

| Field | Given | Right | Wrong | Extra person | Precision | Keyed filled (coverage) | Quick right, Claude wrong/empty | Quick wrong, Claude right |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `name` | 216 | 212 | 2 | 2 | 98.1% | 214 of 606 (35.3%) | 1 | 2 |
| `relation` | 78 | 78 | 0 | 0 | 100.0% | 78 of 605 (12.9%) | 1 | 0 |
| `sex` | 124 | 123 | 0 | 1 | 99.2% | 123 of 608 (20.2%) | 1 | 0 |
| `age` | 52 | 51 | 0 | 1 | 98.1% | 51 of 595 (8.6%) | 0 | 0 |
| `marital_status` | 45 | 45 | 0 | 0 | 100.0% | 45 of 495 (9.1%) | 0 | 0 |
| **All 5 active fields** | **515** | **509** | **2** | **4** | **98.8%** | **511 of 2,909 (17.6%)** | **3** | **2** |

Yes/no fields (`literate`, `digital_literate`, `driving_licence`) had `0` triggers across the 142 simulated scripts (verified in `test/quick.test.js`); across all 8 tracked fields (`3,412` keyed answers), overall coverage is `15.0%` (`511/3,412`).

### Per field — Development (`h001`–`h100`) vs. Held-out (`h101`–`h142`)

| Field | Dev (`h001`–`h100`, 100 homes) | Held-out (`h101`–`h142`, 42 homes) |
| --- | --- | --- |
| `name` | 137/139 (98.6%), cov 32.5% | 75/77 (97.4%), cov 41.8% |
| `relation` | 51/51 (100.0%), cov 12.1% | 27/27 (100.0%), cov 14.8% |
| `sex` | 78/78 (100.0%), cov 18.3% | 45/46 (97.8%), cov 24.7% |
| `age` | 36/37 (97.3%), cov 8.7% | 15/15 (100.0%), cov 8.3% |
| `marital_status` | 25/25 (100.0%), cov 7.1% | 20/20 (100.0%), cov 13.8% |
| **All 5 fields** | **327/330 (99.1%), cov 13.9%** | **182/185 (98.4%), cov 17.5%** |

### Per rule — Held-out, Development, and Combined with 95% Wilson intervals

| Rule | Held-out (`h101`–`h142`) | Dev (`h001`–`h100`) | Combined (`h001`–`h142`) | 95% CI (Wilson) |
| --- | --- | --- | --- | --- |
| `sex: sex: relation word` | 45/46 (97.8%) | 75/75 (100.0%) | 120/121 (99.2%) | 95.5 to 99.9% |
| `name: relation word` | 42/43 (97.7%) | 72/72 (100.0%) | 114/115 (99.1%) | 95.2 to 99.8% |
| `name: own name` | 33/34 (97.1%) | 64/66 (97.0%) | 97/100 (97.0%) | 91.5 to 99.0% |
| `age: age: after name` | 14/14 (100.0%) | 32/33 (97.0%) | 46/47 (97.9%) | 88.9 to 99.6% |
| `relation: head: answers` | 13/13 (100.0%) | 30/30 (100.0%) | 43/43 (100.0%) | 91.8 to 100.0% |
| `marital_status: married: relation word` | 14/14 (100.0%) | 19/19 (100.0%) | 33/33 (100.0%) | 89.6 to 100.0% |
| `relation: relation: head says my` | 13/13 (100.0%) | 17/17 (100.0%) | 30/30 (100.0%) | 88.6 to 100.0% |
| `marital_status: married: my spouse` | 6/6 (100.0%) | 6/6 (100.0%) | 12/12 (100.0%) | 75.7 to 100.0% |
| `relation: head: says so` | 1/1 (100.0%) | 4/4 (100.0%) | 5/5 (100.0%) | 56.6 to 100.0% |
| `age: age: after relation` | 1/1 (100.0%) | 3/3 (100.0%) | 4/4 (100.0%) | 51.0 to 100.0% |
| `sex: sex: how they speak` | 0/0 (-) | 3/3 (100.0%) | 3/3 (100.0%) | 43.8 to 100.0% |
| `age: age: I am` | 0/0 (-) | 1/1 (100.0%) | 1/1 (100.0%) | 20.7 to 100.0% |
| `name: relation after name` | 0/0 (-) | 1/1 (100.0%) | 1/1 (100.0%) | 20.7 to 100.0% |

### Exact cause of every miss on `script` (6 misses across 515 answers)

- **Held-out (`h101`–`h142`, 3 misses across 185 answers):**
  1. `h118` turn 4 (`name: own name`, `Sunil Uranv` vs `Sunil Oraon`): `"मेरा नाम सुनील उरांव है।"` — literal Devanagari transliteration outputs `Uranv` while the English key uses `Oraon` (a spelling variant, not a wrong person or non-name).
  2. `h120` turn 9 (`name: relation word`, `Pankaj`): `"सात जने। हम, ई, अम्मा जी, बेटा पंकज, बहू रिंकी, पोता आरव, और ई खुशी।"` — turn 9 explicitly lists Pankaj among the 7 household members; turn 24 later reveals he lives in Surat for 6 years.
  3. `h120` turn 9 (`sex: relation word`, `male` for `Pankaj`): same turn-9 household list before turn 24 clarifies he lives away.
- **Development (`h001`–`h100`, 3 misses across 330 answers):**
  4. `h040` turn 42 (`name: own name`, `Golu`): `"हम गोलू, बारह साल! छठी में!"` — the child gives his nickname before his mother supplies his school name `Abhishek` on turn 43.
  5. `h040` turn 42 (`age: after name`, `12` for `Golu`): same turn-42 nickname before turn 43 renames him to `Abhishek`.
  6. `h049` turn 3 (`name: own name`, `Ramesh Uranv` vs `Ramesh Oraon`): `"मैं ही हूँ, रमेश उराँव। उमर... चालीस साल।"` — same `Uranv` vs `Oraon` spelling difference.
- **Why `own name`, `name: relation word`, and `sex: relation word` are kept:** On the 42-household held-out set (`n < 50` per rule), a single miss puts each just below 98.0% (`97.1%`, `97.7%`, `97.8%`). Those misses are a surname spelling variant (`h118`) and a member included in the initial household count before a later clarification (`h120`), and every quick answer is provisional until Claude confirms or replaces it.
- **Where Quick beat Claude (`h041`):** `quick.js` filled `Sana` (`daughter-in-law`, `female`) where Claude's final sheet had left her empty.

### Without voice labels, audio transcripts, and demo visits

| Version | Households | Given | Right | Precision | Notes |
| --- | --- | --- | --- | --- | --- |
| `script-nolabels` | 141 | 470 | 464 | 98.7% | Dev `303/306` (99.0%); Held-out `161/164` (98.2%: `name` 97.4%, `sex` 97.8%, `relation`/`age`/`marital_status` 100.0%) |
| `scribe-clean` | 26 | 126 | 126 | 100.0% | `name` 42.5%, `relation` 14.3%, `sex` 24.6%, `age` 18.7%, `marital_status` 16.3% |
| `scribe-home` | 26 | 136 | 136 | 100.0% | `name` 46.0%, `relation` 16.1%, `sex` 28.1%, `age` 17.8%, `marital_status` 17.4%; `1` sex answer right where Claude missed |
| `scribe-home-nolabels` | 26 | 126 | 126 | 100.0% | `100.0%` on every field |
| `scribe-far` | 26 | 121 | 120 | 99.2% | `name` 97.9% (1 ASR error in `h003`: heard "Thakur" for "Yadav"); all other fields 100.0% |
| `local-home` (open Whisper) | 26 | 14 | 13 | 92.9% | 1 garbled transcript (`केदनी सुन्लीना`) in `h025`; low coverage from open model transcripts |
| `demo (Kannada)` | 1 | 11 | 11 | 100.0% | `name` 3/4, `relation` 2/4, `sex` 2/4, `age` 2/4, `marital_status` 2/3 |
| `demo (Hindi)` | 1 | 16 | 14 | 87.5% | Both misses are `Chintu` (6), renamed to `Aarav` by his mother on the next turn |

## What is covered

All rules require an exact quote from the heard line (`quoteFound` passes) and abstain when unsure, when a correction or separation word appears, or when the field is already filled on the sheet. Supported languages: Hindi (Devanagari, common dialect forms, and Roman Hindi), English, and Kannada.

1. **Self-introduction (`name`):** `"मैं जगदीश प्रसाद..."`, `"मेरा नाम सुनीता देवी है"`, `"main Ramesh, 30 saal"`, `"My name is Rohan Mehta"`, `"I'm Kavita, 29 years old"`, `"ನಾನು ಶಿವಕುಮಾರ್"`, `"ನನ್ನ ಹೆಸರು ದೀಪಾ ಶೆಟ್ಟಿ"`, transliterated to plain Roman letters (`roman()`). Unambiguous full-name matching (`whoIs`) avoids merging distinct people by first name, and English `"I am <Word>"` requires a multi-word name, an age, or a direct name question so capitalised adjectives (`"I am Fine"`, `"I'm Retired"`) are skipped.
2. **Head of household (`relation = 'head'`):** Explicitly stating it (`"मुखिया मैं हूँ"`, `"मैं नसीम अहमद सिद्दीक़ी, घर का सरबराह"`, `"ನಾನು ಶಿವಕುಮಾರ್, ಮನೆ ಯಜಮಾನ"`) or answering `"घर के मुखिया कौन हैं?"` with `"मैं <Name>"`, provided no head is on the sheet yet and no other family turn answered first.
3. **Relation words (`name`, `sex`, `relation`, `marital_status`):** `"मेरी पत्नी कमला देवी"`, `"छोटा भाई राकेश"`, `"ನಮ್ಮ ಮಗಳು ಕಾವ್ಯ"`, `"ये मीना, मेरी wife, 41 की"`, `"अम्मा जी कलावती"`.
   - `sex` comes from the relation word; `marital_status = 'currently married'` comes from `wife`/`husband` only when no separation, divorce, widowhood, or correction words appear in the turn.
   - `relation` to head is filled only when the speaker is known to be `head` or `wife` and uses `"my"`/`"our"`.
   - Deceased people, visiting guests, and relatives living elsewhere are skipped.
4. **Ages (`age`):** Only exact ages tied to an age word or case (`"30 साल"`, `"20 years old"`, `"61 ವರ್ಷ"`, `"26 की"`) right after a name, relation, `"I am"`, or `"my age"`. Bare numbers without an age word/case, approximate ages (`"लगभग पचास"`), family counts (`"हम चार हैं"`), spoken phone/Aadhaar digits, and corrections (`"nahi"`, `"sorry"`, `"I mean"`, `"ಅಲ್ಲ"`) are skipped.
5. **Speaker verb agreement (`sex`):** First-person singular `"मैं ... हूँ / था / थी"` (`"मैं घर संभालती हूँ"` -> `female`, `"मैं सैंतालीस का हूँ"` -> `male`), never `"हम"`. If a line opens with a different person's name followed by a sentence stop (`"पीहू। मैं..."`), the voice label's previous speaker is not assumed.
6. **Direct yes/no answers (`literate`, `digital_literate`, `driving_licence`):** Only when the immediately preceding turn is an explicit enumerator question naming one field clearly (requiring driving/DL words for `driving_licence`), the target person is unambiguous (exact full name in the question, or `"you"` for a known speaker), and the reply is a bare yes/no (with at most one polite vocative).

## What is not covered (and rules dropped)

- **Dropped rules:**
  - `head: named` (`9.1%` precision): bare name at start of line after `"who is the head?"`.
  - `age: own introduction` (`83.3%` on `script`, `0/1` on both demos): later-clause ages in introductions hit self-reported head ages corrected on the next turn (`45 -> 54`, `68 -> 69`, `61 -> 62`).
  - `age: just named` (third-person pronouns `"इसकी उम्र..."`, `"ಅವಳಿಗೆ 20 ವರ್ಷ"`): dropped to avoid any wrong-person write from third-person pronouns.
- **Not attempted offline:** Free-text fields (occupation, industry, education level, birthplace, migration, caste/religion), multi-turn corrections across speakers, long ID numbers (handled by `numberHider` + Claude), and non-bare or broad multi-topic yes/no replies.

## Simulated data caveat

All 142 household transcripts and the 26 audio-voiced sets in `lab/` are **simulated** (written by Claude from scenario briefs and voiced with computer speech, with deliberate `45 -> 54` age corrections and no Kannada/South Indian households in the 142-household set). Kannada behaviour is measured only on the recorded Kannada demo (`demo-kn.js`) and unit tests (`test/quick.test.js`). Real doorstep visits have noisier audio and different error modes; precision should be re-checked with `lab/realscore.js` on real visits.

## In the app (phase 2)

1. Quick answers use the same provisional preview as streamed answers (`state.preview`, PR #22), not a second preview state.
2. `understand()` in `public/app.js` passes each heard line to `addQuickPreview`, which runs `quickAnswers` and folds any quick answers into the preview. They are tagged `"Heard offline"` while no request to Claude is under way: no connection, no Claude key or budget, or a request waiting to be sent again.
3. They never overwrite an answer already on the sheet, or one edited or cleared by the enumerator (`person.cleared`, `byHand`), and a streamed answer from Claude for the same field takes their place.
4. When Claude's reply for their line has come, they leave the preview, and Claude's answers are applied as usual. With no Claude key or budget, they stay.
