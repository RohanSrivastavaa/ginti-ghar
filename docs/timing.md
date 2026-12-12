# How much time talking saves

How long an enumerator spends at a household when they type the census form, and when Ginti fills it from the conversation.

**This is a model estimate from simulated households, not a field measurement. Nobody has timed a real visit either way. A timed real visit is next.**

Simulations suggest Ginti could shorten a household visit by about 3.6 minutes (range −0.5 to 8.7 minutes, −4% to 54%); the real saving still has to be measured in a timed visit.

The households are the test lab's 142 made-up families (`lab/README.md`). Only **9,699 of the 20,849 modelled fields** are observed in those lab keys (47% of the form), and the audio multipliers come from **26 non-Sarvam runs** (ElevenLabs Scribe and the server's local Hindi model), not from Sarvam. The time for each step comes from published studies of how fast people type and tap on phones, and how fast people talk. Two figures are our own assumptions, and they are marked as such. The code is [`lab/timing.js`](../lab/timing.js), and it calls no API.

## In short

- **Central scenario: 3.6 minutes saved per household, 27% of the visit.** Typing the form makes a visit about 13.4 minutes; Ginti makes it about 9.8.
- **Range across three selected scenarios: from half a minute slower (−0.5 minutes, −4%) to 8.7 minutes saved (54%).** These are three hand-picked scenarios, not a statistical interval: the low scenario sets every assumption to favour typing at once, and the high scenario sets every assumption to favour Ginti.
- **Bigger households save more:** 2.1 minutes for 2 people, 3.0 for 3, 3.5 for 4, and 4.5 for 5 or more (central scenario). The lab has no household of 1.
- **One assumption decides most of the range, and no study gives it:** how much of the typing an enumerator can do while the family is still talking. With half the typing hidden under the talk, the saving is 1.5 minutes. With none hidden, it is 6.2. Timing a real visit would settle this.
- **How fast red answers are checked and what happens on the unobserved 53% of the form also flip the sign:** if checking a red answer takes 10 seconds instead of 2.2 seconds, the central saving disappears (−0.1 minutes).
- The minutes saved hardly depend on how long the family talks, because the talk is the same both ways. The percentage does: a longer, chattier visit gives the same minutes saved, but a smaller share of the visit.

## What is compared

Both ways, the enumerator has the same conversation with the family.

- **Typing:** the enumerator also enters every answer by hand on a standard manual phone census form with the same 40 questions and 7 sections. (This app itself has no tap-to-add-member form: its visit-level box `#typeBox` sends typed text to Claude, as seen in `public/app.js`.) A typed answer cannot be entered until it has been said, and the family mostly waits while the enumerator types. Part of the typing can still happen while someone is talking. That part is the overlap assumption below.
- **Ginti:** the app fills the sheet while the family talks. The enumerator then checks each answer shown red, fills each missing or wrong answer in the per-field answer box (`#answerInput` + Save, or option buttons for fixed choices), removes anyone the app added who is not in the house, adds any missed member by opening the conversation drawer and typing their name into `#typeBox` (since the app has no tap-to-add-member button) before filling their fields in the answer box, and approves each member.

Both ways cover the same fields: each member's questions sit under the 7 headings in `SECTIONS` (`public/schema.js`), which act as screens on a manual form and as section headings on each member's scrollable card in Ginti. A question with fixed options (`ENUMS`) is answered with a tap, and everything else is typed.

## The households

- 142 households with 2 to 7 people: 608 members, 56,696 words of conversation (a TV in the room left out).
- Each has a written conversation and an answer key. The key holds only what the conversation says: **9,699 answers, 16 per member.**
- **Only 9,699 of the 20,849 modelled fields (47%) are observed in the lab keys** (`16` per member). The other **11,150 fields (53%)** come from `requiredFor` in `public/schema.js` (`34` per member overall; any extra question a key answers that `requiredFor` would not ask is kept too).
- **To compare whole visits, the conversation and Ginti's checking are both stretched to the whole form**: each household's talk and red/missing answers are multiplied by its form answers over its key answers (20,849 over 9,699, or 2.15 overall), assuming the 11,150 unobserved fields behave like the 9,699 observed ones. Sensitivity to that extrapolation is tested below, alongside a cross-check without any stretch.

What typing the full form takes, over all 142 households:

| What | Count | Per household |
| --- | --- | --- |
| Members added | 608 | 4.3 |
| Screens moved through | 3,864 | 27.2 |
| Answers (fields moved through) | 20,849 | 146.8 |
| Typed answers (names, places, numbers) | 14,237 | 100.3 |
| Characters typed in them | 109,033 | 768 |
| Answers with one tap among 2 or 3 options (yes or no; male, female or other) | 4,330 | 30.5 |
| Answers picked from a list of 4 to 10 options | 2,282 | 16.1 |

How long a typed answer is:

- An answer the conversation gives is typed as the key writes it: "Ramesh Kumar" is 12 characters.
- An answer it does not give is as long as the median answer to that question across all 142 keys, such as 11 characters for a name.
- Six questions get a stand-in (`STAND_INS`) when a member's conversation does not answer them: nationality "Indian", permanent address "same as here", bank accounts "1", a 10-character voter ID, passport "none", and mobile "none". No conversation answers the first five. The conversations give one mobile number per household, so the other members are taken to have none, which shortens typing.

## What Ginti leaves to do

These counts come from the lab's saved sheets and score files for the script version (the conversation read as written), all 142 households. Red answers are counted the way `public/app.js` computes them (`redCount` after `linkFamily` and `markClashes` in `public/schema.js`) on matched members — **1,080 app reds**, compared with 1,035 raw flags in the scorer (the extra 45 are spouse and parent links that `linkFamily` fills and marks red):

| What | Count | Per household |
| --- | --- | --- |
| Answers shown red by the app, to check | 1,080 (1,035 raw + 45 family links) | 7.6 |
| Answers to type in the answer box: left empty, or wrong and red | 1,172 (5,862 characters) | 8.3 |
| People the app added who are not in the house | 28 | 0.2 |
| Members the app missed (typed into `#typeBox` to add, plus their fields in the answer box) | 29 (329 name characters) | 0.2 |

The app hears audio, not a script, and audio leaves more to check. Of the 142, **26 were voiced and heard as audio using non-Sarvam speech services** (ElevenLabs Scribe and the server's own Hindi model, not Sarvam's `saaras:v4`). On those 26, audio left this much more work than the script did:

| Heard as (non-Sarvam lab runs) | Red answers (app reds) | Answers to type | People to add or remove |
| --- | --- | --- | --- |
| ElevenLabs Scribe, home noise (`scribe-home`) | ×1.76 | ×1.15 | ×1.20 |
| ElevenLabs Scribe, phone across the room (`scribe-far`) | ×1.51 | ×1.06 | ×1.33 |
| The server's own Hindi model, home noise (`local-home`) | ×2.52 | ×1.52 | ×1.47 |

The central scenario applies the home-noise Scribe factors to all 142 households. The low scenario (selected to favour typing) applies the `local-home` factors, which left the most work. The high scenario uses the script as it is.

Wrong answers shown green (59 of 7,734 on the script) take no time here, because nobody knows to fix them. They cost accuracy, not minutes (`lab/README.md`).

## The time for each step

| Figure | Favours typing | Central | Favours Ginti | Where it comes from |
| --- | --- | --- | --- | --- |
| Typing speed, words a minute (a word is 5 characters) | 39.6 | 36.2 | 28.9 | Palin et al. 2019, Table 4: 37,370 volunteers typing on their own phones. 36.2 is the average of all of them; 39.6 is ages 10 to 19, the fastest group; 28.9 is ages 40 to 49. |
| One finger tap on the screen, seconds | 0.385 | 0.430 | 0.462 | Bi, Li and Zhai 2013, Table 4 (2D taps): a 7.2 mm target 20 mm away, the same target 30 mm away, and a 4.8 mm target 30 mm away. |
| A moment to think or find something on the screen, seconds | 1.2 | 1.35 | 1.35 | The keystroke-level model's M. 1.35 s is the original value (Card, Moran and Newell 1980), and Holleis et al. 2007 kept it for phones. Kieras's guide recommends 1.2 s. |
| Conversation speed, words a minute, both sides together | 111 | 150 | 196 | Yuan, Liberman and Cieri 2006: 196 on average over 2,438 recorded phone conversations in English, and 111 in the slowest one. **150 is our own central value** for a doorstep talk with a stranger. |
| Share of the typing done while someone is still talking | 50% | 25% | 0% | **Our assumption.** No study gives it. |
| An answer typed by hand in Ginti is asked again first | yes | yes | no | **Our assumption.** Asking again takes the household's own talk per answer: its words over its key answers, at the conversation speed. |
| Ginti's checking, as heard (26 non-Sarvam runs) | `local-home` audio | `scribe-home` audio | script | The lab (above). |

A swipe to the next screen is timed as a tap. We found no measured figure for a swipe that we could check.

Palin et al. timed people copying English sentences shown on the screen. An enumerator types Indian names and places while listening to a family, so typing in the field is probably slower than this. That favours typing in this model.

## The steps

**Typing a household's form**, using the keystroke-level model (add up the time of each step):

- each member: a tap to add them and a moment to think;
- each screen: a swipe;
- each answer: a tap to open it and a moment to think, then
  - a typed answer: its characters and a tap to save,
  - two or three options: one tap,
  - a list: a moment to look along it and a tap.

**The typing visit** is the talk plus the typing, less the share of the typing done during the talk. That share is never more than the talk lasts.

**Ginti's own work:**

- each member, approved: a tap to open their card, a scroll and a moment to look at each section heading on it, and a tap on Approve;
- each red answer: a tap to open it, a moment to read the words it came from, and a tap to confirm;
- each missing or wrong answer: asked again (where assumed), then tapped open (`+ Label`) and entered in the per-field answer box (`#answerInput` + Save, or option button);
- each person added who is not in the house: a tap on Remove, a moment and a tap to confirm; each missed member: a tap to open the conversation drawer (`#talkBtn`), a tap and a moment at `#typeBox`, typing their name, a tap on Add (`#typeForm` submit) so Claude creates their card, and a tap to close the drawer (their missing answers are then filled in the per-field answer box above).

The red answers and the answers to type are multiplied by the audio factor and by the stretch to the whole form. The approvals already cover the whole form.

**The Ginti visit** is the talk plus Ginti's own work. None of that work is assumed to happen during the talk.

## Results across selected scenarios

Minutes per household for three selected scenarios (`central`, with the range from `forTyping`, selected to favour typing, to `forGinti`, selected to favour Ginti). These are hand-selected scenarios, not a confidence interval:

| People | Households | Saved, minutes | Saved, % of the typing visit |
| --- | --- | --- | --- |
| 1 | 0 (none in the lab) | | |
| 2 | 28 | 2.1 (−0.1 to 4.7) | 23 (−1 to 48) |
| 3 | 21 | 3.0 (−0.1 to 6.8) | 26 (−1 to 52) |
| 4 | 28 | 3.5 (−0.4 to 8.3) | 28 (−3 to 55) |
| 5 or more | 65 | 4.5 (−0.8 to 11.1) | 28 (−6 to 56) |
| **All** | **142** | **3.6 (−0.5 to 8.7)** | **27 (−4 to 54)** |

In the low scenario (selected to favour typing), Ginti is **about half a minute slower** than typing overall (−0.5 minutes, −4%).

Each selected scenario in full, minutes per household:

| People | Scenario | Talk | Typing visit | Ginti visit | Saved | Saved, % |
| --- | --- | --- | --- | --- | --- | --- |
| 2 | favours typing (`forTyping`) | 6.9 | 9.3 | 9.4 | −0.1 | −1 |
| 2 | central (`central`) | 5.1 | 9.1 | 7.0 | 2.1 | 23 |
| 2 | favours Ginti (`forGinti`) | 3.9 | 9.9 | 5.1 | 4.7 | 48 |
| 3 | favours typing (`forTyping`) | 7.8 | 11.3 | 11.4 | −0.1 | −1 |
| 3 | central (`central`) | 5.8 | 11.6 | 8.6 | 3.0 | 26 |
| 3 | favours Ginti (`forGinti`) | 4.4 | 13.1 | 6.3 | 6.8 | 52 |
| 4 | favours typing (`forTyping`) | 7.3 | 11.7 | 12.1 | −0.4 | −3 |
| 4 | central (`central`) | 5.4 | 12.8 | 9.2 | 3.5 | 28 |
| 4 | favours Ginti (`forGinti`) | 4.1 | 15.1 | 6.8 | 8.3 | 55 |
| 5 or more | favours typing (`forTyping`) | 8.2 | 14.4 | 15.2 | −0.8 | −6 |
| 5 or more | central (`central`) | 6.0 | 16.2 | 11.7 | 4.5 | 28 |
| 5 or more | favours Ginti (`forGinti`) | 4.6 | 19.8 | 8.7 | 11.1 | 56 |
| All | favours typing (`forTyping`) | 7.7 | 12.4 | 12.9 | −0.5 | −4 |
| All | central (`central`) | 5.7 | 13.4 | 9.8 | 3.6 | 27 |
| All | favours Ginti (`forGinti`) | 4.4 | 15.9 | 7.3 | 8.7 | 54 |

The typing visit is not always shortest in the `forTyping` scenario (for 2 people, 9.3 minutes against 9.1 central), because that scenario also has the slowest talk. A slower talk makes both visits longer, but hides more of the typing.

**Which figures the range comes from.** All 142 households, one figure moved to each end while the others stay central:

| Figure | Set to favour typing | Saved, min (%) | Set to favour Ginti | Saved, min (%) |
| --- | --- | --- | --- | --- |
| Typing speed | 39.6 wpm | 3.4 (26) | 28.9 wpm | 4.3 (30) |
| Tap | 0.385 s | 3.5 (27) | 0.462 s | 3.7 (27) |
| Moment to think | 1.2 s | 3.5 (27) | 1.35 s | 3.6 (27) |
| Conversation speed | 111 wpm | 3.4 (22) | 196 wpm | 3.8 (31) |
| **Typing done during the talk** | **50%** | **1.5 (13)** | **0%** | **6.2 (39)** |
| Asked again before typing in Ginti | yes | 3.6 (27) | no | 4.4 (32) |
| Ginti's checking, as heard (26 non-Sarvam runs) | `local-home` audio | 2.5 (18) | script | 4.4 (33) |

The published figures move the answer by less than a minute each. The overlap moves it by almost 5 minutes, and it is our own guess. The low scenario, where Ginti is half a minute slower, needs half the typing hidden under the talk, the worst audio the lab measured, the fastest typists and the slowest talk, all at once.

## Extrapolation and sensitivity

Only **9,699 of the 20,849 modelled fields (47%)** were actually observed in the 142 lab scripts; the remaining **11,150 fields (53%)** are extrapolated (mostly `nationality`, `permanent_address`, `covid_vaccine`, `bank_accounts`, `passport`, `disability`, `digital_literate`, `birthplace`, and unobserved ID numbers `aadhaar`, `voter_id`, `driving_licence`, `mobile`). In addition, the audio multipliers come from **26 non-Sarvam runs** (ElevenLabs Scribe and the local Hindi model), not from Sarvam.

If those 11,150 unobserved fields are mostly routine (`0.5×` the observed red/missing rate) or harder than the observed fields (`1.5×` or `2×`, e.g. more ID numbers), and if checking each red answer in the field takes longer than the 2.21 s KLM tap-read-confirm step, the central saving changes substantially (minutes saved and % of typing visit):

| Unobserved field rate vs observed | 2.21 s / red (KLM) | 5 s / red | 10 s / red | 15 s / red |
| --- | --- | --- | --- | --- |
| **0.5×** (mostly routine answers) | 4.5 (33%) | 3.5 (26%) | 1.7 (13%) | 0.0 (0%) |
| **1×** (same as observed — central) | **3.6 (27%)** | 2.3 (17%) | −0.1 (−1%) | −2.6 (−19%) |
| **1.5×** (more hard fields) | 2.8 (21%) | 1.0 (8%) | −2.0 (−15%) | −5.1 (−38%) |
| **2×** (twice as many reds/misses) | 1.9 (14%) | −0.2 (−1%) | −3.9 (−29%) | −7.6 (−57%) |

## One household by hand

h001, a family of 5 in a Haryana village, is [`lab/example/household.json`](../lab/example/household.json). Central figures: a tap 0.43 s, a moment 1.35 s, a character 60 ÷ (36.2 × 5) = 0.3315 s, talk at 150 words a minute, 25% overlap, home-noise audio factors.

**Stretch.** The key has 71 answers; the full form for these 5 members has 172. 172 ÷ 71 = 2.423.

**Talk.** 357 words × 2.423 = 865 words; 865 ÷ 150 = 5.77 minutes = **345.9 s**.

**Typing the form.**

| Step | Count | Seconds each | Seconds |
| --- | --- | --- | --- |
| Add a member: tap and moment | 5 | 0.43 + 1.35 | 8.90 |
| Swipe to a screen | 32 | 0.43 | 13.76 |
| Open an answer: tap and moment | 172 | 0.43 + 1.35 | 306.16 |
| Save a typed answer | 118 | 0.43 | 50.74 |
| Type a character | 809 | 0.3315 | 268.18 |
| Tap one of 2 or 3 options | 37 | 0.43 | 15.91 |
| Look along a list and tap | 17 | 1.35 + 0.43 | 30.26 |
| **Typing** | | | **693.91** |

**Typing visit.** 25% of the typing is 173.48 s, less than the talk, so all of it is hidden: 345.94 + 693.91 − 173.48 = **866.37 s = 14.4 minutes**.

**Ginti's own work.** The script version left 4 red answers (an age, a stream of study and a reason for moving, all right, and an education level, wrong) and 3 answers to type (a year of birth "1975", the education level "B.A. second year", and "student" from the list of other activities).

| Step | Arithmetic | Seconds |
| --- | --- | --- |
| Approve 5 members | 5 × 2 taps × 0.43 + 32 sections × (0.43 + 1.35) = 4.30 + 56.96 | 61.26 |
| Check 4 red answers | 4 × (2 × 0.43 + 1.35) = 8.84, × 1.764 for home-noise audio | 15.60 |
| Type 3 answers in answer box | 3 × (0.43 + 1.35) + 2 saves × 0.43 + 20 characters × 0.3315 + 1 list × (1.35 + 0.43) = 5.34 + 0.86 + 6.63 + 1.78 = 14.61 | |
| Ask those 3 again | 357 words ÷ 71 answers ÷ 150 × 60 = 2.01 s each, × 3 | 6.03 |
| Typing and asking, with audio | (14.61 + 6.03) × 1.153 | 23.81 |
| Stretch checking and typing to the whole form | (15.60 + 23.81) × 2.423 | 95.46 |
| **Ginti's own work** | 61.26 + 95.46 | **156.72** |

**Ginti visit.** 345.94 + 156.72 = **502.65 s = 8.4 minutes**.

**Saved.** 866.37 − 502.65 = 363.72 s = **6.1 minutes, 42% of the typing visit.** That is more than the average for 5 or more people (4.5 minutes) because h001 had only 4 red answers, where the average household had 7.6.

`node lab/timing.js --show h001` prints the same counts and seconds.

## A cross-check without the stretch

Counting only the 9,699 observed answers each conversation gives (`--form said`), on both sides and with no stretch, all 142 households save **1.7 minutes (−0.3 to 4.1), 26% (−5 to 54)**. That is about half the minutes, because it is about half the form. The share is the same.

## What this leaves out

- **Simulated households.** The conversations were written by Claude from short briefs and are tighter than real visits. A longer real conversation adds the same minutes to both ways. That lowers the percentage and leaves the minutes saved about the same.
- **Typing speed.** The typing figures come from people copying English sentences. Enumerators type Indian names while listening, probably more slowly. A slower typist saves more with Ginti (the table above).
- **The form.** Typing is modelled on a standard manual form using this schema's fields and fixed options (`ENUMS`). A dedicated census app may turn more questions into lists (relation, religion, mother tongue), which would make typing faster.
- **The speech service.** The app hears through Sarvam. The lab filled sheets from audio heard by ElevenLabs Scribe and by the server's own model, not by Sarvam, so the audio factors are for those.
- **Waiting for the app.** The last answers reach the sheet a few seconds after the last sentence (`docs/speed.md`). That is not counted, and it is a few seconds a household.
- **Reading the household back to the family** and finishing the visit are left out on both sides.
- **No household of one** was in the lab.

## Run it

```bash
node lab/timing.js                       # all households in lab/runs/households
node lab/timing.js --form said           # only the answers each conversation gives
node lab/timing.js --show h001           # one household's counts and seconds
node lab/timing.js --from <folder>       # households somewhere else
```

It needs the lab's households with their saved sheets and score files. `lab/runs/` is not in the repository; the numbers here were read from the owner's copy of the lab run of 9 and 10 December 2026. It calls no API. The counting and the arithmetic are tested in [`test/timing.test.js`](../test/timing.test.js), on made-up households.

## Sources

- Palin, Feit, Kim, Kristensson and Oulasvirta, "How do People Type on Mobile Devices? Observations from a Study with 37,000 Volunteers", MobileHCI 2019. https://doi.org/10.1145/3338286.3340120. The paper: https://userinterfaces.aalto.fi/typing37k/resources/Mobile_typing_study.pdf. Table 4 gives the speeds by age; 36.17 words a minute on average.
- Bi, Li and Zhai, "FFitts law: modeling finger touch with Fitts' law", CHI 2013. https://doi.org/10.1145/2470654.2466180. The paper: https://research.google.com/pubs/archive/41645.pdf. Table 4 gives the tap times.
- Card, Moran and Newell, "The keystroke-level model for user performance time with interactive systems", Communications of the ACM 23(7), 1980. https://doi.org/10.1145/358886.358895
- Holleis, Otto, Hussmann and Schmidt, "Keystroke-level model for advanced mobile phone interaction", CHI 2007. https://doi.org/10.1145/1240624.1240851. "Most studies adopted the original choice of M = 1.35 seconds … We also found no evidence to justify a change."
- Kieras, "Using the Keystroke-Level Model to Estimate Execution Times", 1993. https://www.cs.umd.edu/~golbeck/INST631/KSM.pdf. M is 0.6 to 1.35 s; "use 1.2 sec".
- Yuan, Liberman and Cieri, "Towards an Integrated Understanding of Speaking Rate in Conversation", Interspeech 2006. https://www.isca-archive.org/interspeech_2006/yuan06_interspeech.html. The paper: https://www.ldc.upenn.edu/sites/default/files/interspeech2006-towards-integrated-understanding.pdf. 196 words a minute over 2,438 Switchboard conversations, from 111 to 291 per conversation.
- The test lab: [`lab/README.md`](../lab/README.md), its answer keys and score files.
