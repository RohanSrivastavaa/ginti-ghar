# A learned risk score for green answers

Today an answer turns red only through checks written by hand: Claude says it is not sure, the family's words cannot be found in what was heard, a number fails its checks, or two answers disagree.
An answer that passes all of them shows green, and the enumerator moves on.
In the lab, 145 of 20,768 green answers were wrong all the same: silent errors.

This note is about a small model, learned from the lab's scored answers, that gives every green answer a **risk from 0 to 1** that it is wrong.
It has been trained and measured, and the app uses it at a threshold of 0.1 (see "In the app").

- The model: [`public/risk.js`](../public/risk.js) works out the facts about an answer and scores them. Its weights and threshold are in [`public/risk-weights.json`](../public/risk-weights.json).
- The training and the numbers below: [`lab/risk.js`](../lab/risk.js). It reads the saved lab runs and calls no API.
- The tests: [`test/risk.test.js`](../test/risk.test.js).

## In short

- **The data is simulated.** 142 households were written by Claude, with an answer key written in a separate call. 26 of them were voiced by computer voices with home noise. The app's own code filled the sheets. Nothing here comes from a real family.
- Tested on households it never saw, with its settings chosen without them, the model would cut silent errors from **145 to 83**. That is 62 fewer, with a 95% interval of 43 to 84 fewer.
- To do that it adds **210 answers to review**, right and wrong together, to today's 2,952 (interval 172 to 250 more). 62 of the 210 are wrong answers it catches, and 148 are right answers checked for nothing.
- The risk roughly means what it says. Answers given a risk between 0.2 and 0.4 were wrong 32% of the time, against an average risk of 29%. Near the threshold of 0.1 there are few answers, so the risk is less certain there.
- **Next step: check it on fresh households, at the moment of review.** Every number here comes from the same 142 made-up households, and the facts are worked out from the finished sheet (see "Facts that look ahead").

## Four caveats

1. **Most of the gain is one pattern, which a rule written by hand also catches.** The model turns red 210 answers. 158 are a plain class, such as "Class 9", for someone still at school or college, and 54 of them are wrong: "Class 9" is often the class they are in now, but the census asks for the class passed. A single rule written by hand would add the same 158 reviews and catch the same 54. Of the other 52, 50 are an occupation or industry that names two kinds of work, and 8 of those are wrong. So the model adds 8 catches to the hand-written rule, for 52 more reviews.
2. **Five of the model's facts were chosen after reading the lab's silent errors, so its numbers are optimistic.** They are `edu_plain_studying` (the schooling one), `two_works`, `edu_course_year`, `one_language` and `name_one_word`. The nested test below keeps the penalty and the threshold honest, but it cannot undo a choice of facts made by looking at every household, so on real visits the gain will probably be smaller. Without those five facts, tested the same way, the model cuts silent errors from 145 to **94** (51 fewer; interval 34 to 70) for 157 added reviews. It still finds most of the schooling errors, from the question, the person's age and the missing brackets.
3. **The households are simulated, voiced by computer, and partly judged by Claude.** Claude wrote the conversations and the answer key. 26 households were voiced by computer voices with added noise. Some answers were scored right or wrong by Claude as a judge. Real families, real accents and real noise will make different errors.
4. **Most of what the model turns red is still right.** 148 of the 210 answers it adds (70%) are right, and the enumerator checks them for nothing. That is still a better rate than today's red marks, of which 95% are right: 30% of the model's added reviews find a wrong answer, against 4.9% of today's.

## What the model learns from

One row for each answer that the answer key scores right or wrong: 23,720 answers in 413 runs, which are 142 households heard up to 7 ways.
An answer is red as the app shows it (`fieldChip` in `public/app.js`). It is red when it is in the person's list to check, or when it is an ID number with the wrong count of digits. The model learns only from the **20,768 answers that are green**, 145 of them wrong.

Learning only from green answers matters for two reasons.

1. It is where the model can help. A red answer is already checked by the enumerator. The model only ever adds a red mark. It never takes one away, because a red mark from a check written in code must stay (rule 7 in `AGENTS.md`).
2. A green answer has, by definition, passed every check. Claude was sure, the family's words were found in what was heard, and an ID number had its digits heard, the right length and a good check digit. Those checks cannot tell green answers apart, so the model has to find risk in other facts.

The lab's saved sheets keep each answer and whether it is red, but not the quote behind it or which check made it red: `lab/replay.js` keeps only the final sheet. So these facts could not be used, and would need a new lab run to measure:

- how long the quote is, and which languages are mixed in it,
- which voice said the answer, and whether that is the person it is about,
- whether the answer was changed during the visit.

The household-level stand-ins used instead are the share of Latin letters in everything heard, and whether anyone in the talk corrected themselves ("nahi nahi", "galat").

## The facts

Each fact is a number from 0 to 1, worked out from the sheet and from what was heard. Nothing from the answer key goes in.
A weight is how much a fact moves the log-odds of the answer being wrong. A weight of 1 multiplies the odds by 2.7; a weight of 2.9 multiplies them by 19.
The weights below are from the model kept: trained on every green answer, with lambda 3.

| Fact | Weight | What it means | Green answers with it | Share wrong with it |
| --- | --- | --- | --- | --- |
| `edu_plain_studying` | 2.93 | Highest education is a plain class or degree, with nothing in brackets, for someone who is still at school or college. The class passed is the one before the class they are in. Claude is asked to write "Class 9 (studying in Class 10)". | 158 | 34.2% |
| `field:occupation` | 1.93 | The answer is an occupation. | 588 | 4.1% |
| `field:education_level` | 1.49 | The answer is the highest education. | 881 | 6.7% |
| `two_works` | 1.43 | An occupation or industry that names two kinds of work ("farmer, also drives a tractor"). The census wants the main work only. | 107 | 13.1% |
| `field:industry` | 0.96 | The answer is an industry. | 472 | 2.3% |
| `one_language` | 0.93 | Other languages lists only one language. | 479 | 2.3% |
| `long_value` | 0.85 | An answer of four words or more. | 586 | 2.9% |
| `name_one_word` | 0.75 | A name with one word, no surname. | 1,546 | 0.9% |
| `field:mobile` | 0.66 | A mobile number that passed every number check. | 161 | 1.9% |
| `child` | 0.60 | The person is under 18. | 3,638 | 1.5% |
| `latin_share` | 0.47 per whole share | The share of Latin letters in everything heard. More Hinglish written in Roman letters goes with more errors. | (all) | |
| `correction_said` | 0.37 | Someone in the talk corrected themselves. | 11,247 | 0.8% |
| `field:aadhaar` | 0.31 | An Aadhaar number that passed every number check. | 224 | 0.9% |
| `edu_course_year` | 0.30 | Highest education names a year of a course ("B.Sc. second year"), which is what is being studied, not what was passed. Nearly always comes with `edu_plain_studying`. | 29 | 27.6% |
| `person_red_share` | 0.14 per whole share | The share of this person's other answers that are red. | (all) | |
| `brackets` | −0.32 | The answer has something in brackets, such as what is being studied. | 318 | 2.2% |
| `field:marital_status`, `field:attending`, `field:sex`, `field:literate`, `field:caste`, `field:religion` | −0.5 to −0.7 | Questions with fixed or simple answers, almost never wrong when green. | | 0.0% to 0.1% |

How the talk was heard (Scribe, the local model, or the true script), whether voices were told apart, the share of red answers on the whole sheet, and a household of six or more carry weights between −0.18 and 0.03. They hardly matter.
Three facts never came up on a scored green answer, so they carry no weight: an answer that disagrees with another, a person with such an answer, and a person with no name yet.
The full table, with every question, is printed by `node lab/risk.js`.

## Facts that look ahead

Every fact is worked out from the **final** sheet and the **whole** transcript, because that is all the lab kept. That is what the app knows when the enumerator reviews a finished sheet. It is not what the app knows when an answer first appears.
So the numbers here hold for scoring at review, at the end of a visit. Used earlier, when an answer first appears, these facts would know things the app does not know yet:

| Fact | What it looks ahead to |
| --- | --- |
| `edu_plain_studying` | Whether the person is at school (`attending`), which may be answered after the education. |
| `child` | The person's age, which may come later. |
| `head` | The person's relation to the head, which may come later. |
| `person_red_share` | The person's other answers, and which of them are red at the end. |
| `home_red_share`, `big_home` | The whole sheet at the end: every member and every red mark. |
| `latin_share`, `correction_said` | Everything said in the visit, including what comes after the answer. |
| `clash`, `person_clash`, `unnamed` | The final sheet. These carry no weight. |
| Every fact about how an answer is written | The answer's last value. An answer changed during the visit is scored on its final value, and the lab cannot tell what it was before. |

The question (`field:*`), how the talk is heard, and whether voices are told apart are known from the start.
To use the model as it was measured, the app scores the whole sheet again after each stretch of talk, so that at review every answer has been scored on the finished sheet. Before that, a red mark can come and go as the facts change. Even so, checking it on fresh households at the moment of review is the next step.

## In the app

- **When it runs.** After each stretch of talk lands (`landed` in `public/app.js`), and after the enumerator changes an answer by hand (`recheck`), the app updates scores whose inputs have changed (`markRisks`). It uses `markRisky` in `public/risk.js` with the threshold in `public/risk-weights.json` (0.1).
- **What it scores.** It first scores an answer when it is green and has been heard in this visit. If a scored answer later gets another warning, the app can still update its model score. Answers typed by hand, family links, and the sample household are left out.
- **What the enumerator sees.** A risky answer turns red like any other answer to check. Opened, it says "Our model thinks this answer may be wrong." with the reason, for example "They are still studying, so this may be the class they are in now. The census asks for the class passed." The reason comes from the fact with a sentence that adds most to the risk, or a general sentence when none does. "How this answer was made" has one more row: "Our model did not find it risky", ticked or crossed.
- **Checking it.** "It is correct" clears the current warning and keeps the model's warning off until the value changes. The other checks can still flag that value again. During the visit, the model's warning also clears if the risk falls. When a saved household is reopened, the app has no saved conversation to rescore its answers, so a stored model warning stays until that answer is confirmed, changes, or is heard again and rescored.
- **Without the weights.** The weights are fetched once when the app opens. If they cannot be loaded, nothing is scored, no row is added, and the app works as it did before.
- **How the talk was heard.** The app passes the local model as `local` and Sarvam as `scribe`, because the lab never heard audio through Sarvam and Scribe is the nearest engine it measured. The weights for these facts are near 0. Voices count as told apart when the app has recognised a family voice.
- The model's red marks travel with the sheet like any other: in the share link, the export's "To check" column, and approvals. The reason stays on the phone that heard the visit.

## How it was measured

- **Held-out households.** The households were split into 10 groups. Each group was scored by a model trained on the other nine. A household's 7 versions of the talk are always in the same group, so the model never saw the household it scores, in any version.
- **Nested choice of settings.** Inside each training group of nine, the penalty on the weights (L2, lambda from 0.3, 1, 3, 10 and 30) was chosen by a second round of the same test among those nine. The threshold was chosen from 0.02, 0.05, 0.1, 0.2, 0.3 and 0.4 on that second round. So the household being scored never helped choose the settings it is scored with. Lambda came out at 1 in five groups and 3 in five. The threshold came out at 0.1 in eight groups and 0.05 in two.
- **How the threshold is chosen.** It is the one that does the most good, if one wrong answer caught is worth ten added reviews. Today's red marks ask for 20.5 reviews for each wrong answer they catch (2,952 reviews, 144 wrong), so this asks more of the model than of today's checks. The figure of ten is an assumption, not something measured.
- **95% intervals** come from drawing the 142 households again with replacement, 1,000 times, as `lab/report.js` does. One misheard name spoils several answers, so answers are not independent. The draws keep each answer's held-out risk and its group's threshold fixed, and the models are not fitted again for each draw. So the intervals cover which households happened to be in the lab, but not how much the fitting and the choice of settings would vary. The real uncertainty is wider.
- "Today" is what the app shows red: the list to check, ID numbers with the wrong count of digits, and the cross-checks in `schema.js` run on each final sheet. The cross-checks found nothing among the scored answers: across all 413 final sheets they found 5 disagreements, all about one date of birth. The made-up conversations rarely contradict themselves.

## What it would change

All 413 runs, households held out, settings chosen inside each training group. Counts are answers.
"Added reviews" counts every answer a rule adds to today's red ones, right or wrong.

| Rule | Silent errors (wrong, green) | Wrong caught | Answers to review | Added reviews | Of the added, wrong | Change in silent errors |
| --- | --- | --- | --- | --- | --- | --- |
| Today | 145 (116 to 179) | 144 | 2,952 (2,498 to 3,464) | | | |
| Today plus one written rule: a plain class for someone at school | 91 (67 to 120) | 198 | 3,110 (2,647 to 3,624) | +158 (125 to 192) | 54 | −54 (−71 to −38) |
| **Today plus model** | **83 (59 to 110)** | **206** | **3,162 (2,698 to 3,678)** | **+210 (172 to 250)** | **62** | **−62 (−84 to −43)** |
| The same, without the five facts chosen after reading the errors | 94 (69 to 124) | 195 | 3,109 (2,653 to 3,618) | +157 (124 to 195) | 51 | −51 (−70 to −34) |

What the model turns red, by question. 158 of these 210 answers are a plain class for someone at school (54 wrong), 50 name two kinds of work (8 wrong), and 2 are something else (none wrong).

| Question | Green answers | Turned red | Of them wrong | Silent errors left |
| --- | --- | --- | --- | --- |
| education_level | 881 | 158 | 54 | 5 |
| occupation | 588 | 35 | 8 | 16 |
| industry | 472 | 17 | 0 | 11 |

By version of the talk:

| Version | Answers | Silent errors today | With the model | Added reviews | Of the added, wrong |
| --- | --- | --- | --- | --- | --- |
| True script, voices labelled | 8,557 | 59 | 32 | +84 | 27 |
| True script, no labels | 8,648 | 51 | 30 | +76 | 21 |
| Scribe, clean audio | 1,330 | 4 | 3 | +7 | 1 |
| Scribe, home noise | 1,300 | 6 | 3 | +10 | 3 |
| Scribe, home noise, no labels | 1,339 | 5 | 3 | +12 | 2 |
| Scribe, phone across the room | 1,322 | 15 | 10 | +13 | 5 |
| Local model, home noise | 1,224 | 5 | 2 | +8 | 3 |

On the five audio versions together, silent errors go from 35 to 21 for 50 added reviews, 14 of them wrong. These are only 26 households, so these rows are much less certain than the totals.

### Fixed thresholds (exploratory)

The same held-out risks, cut at each threshold in turn. Picking one of these rows after seeing them would choose the threshold on the very households it is tested on. The table above avoids that, so use it, not this one, for the result.

| Threshold | Silent errors | Added reviews | Of the added, wrong |
| --- | --- | --- | --- |
| 0.02 | 69 | +842 | 76 |
| 0.05 | 83 | +254 | 62 |
| 0.1 | 83 | +200 | 62 |
| 0.2 | 94 | +155 | 51 |
| 0.3 | 116 | +72 | 29 |
| 0.4 | 140 | +13 | 5 |

### Which facts do the work

If the model may turn only K green answers red, the K riskiest: how many of them are wrong.

| Model | K = 50 | K = 100 | K = 150 | K = 200 | K = 400 |
| --- | --- | --- | --- | --- | --- |
| Every fact | 16 | 34 | 47 | 62 | 68 |
| Every fact but the five chosen after reading the errors | 21 | 34 | 50 | 57 | 62 |
| The question alone | 0 | 0 | 2 | 5 | 15 |

The question alone says which kinds of answer go wrong, but not which answer of that kind.
Ranked over all green answers, the area under the ROC curve is 0.820 with every fact, 0.799 without the five facts, and 0.836 with the question alone (0.5 is a coin toss). So over the whole ranking, the question alone does as well as the full model or better. The full model's gain is only at the very top of the ranking, which is the part that turns red. Its log loss is lower: 0.0309, against 0.0332 without the five facts, 0.0348 with the question alone, and 0.0416 with one rate for every answer.

## Does a risk of 0.2 mean about 20% wrong?

Green answers, households held out:

| Risk | Answers | Average risk | Share wrong | Wrong |
| --- | --- | --- | --- | --- |
| 0 to 0.005 | 16,137 | 0.2% | 0.2% | 36 |
| 0.005 to 0.01 | 2,270 | 0.7% | 0.7% | 15 |
| 0.01 to 0.02 | 1,519 | 1.4% | 1.2% | 18 |
| 0.02 to 0.05 | 588 | 2.7% | 2.4% | 14 |
| 0.05 to 0.1 | 54 | 7.3% | 0.0% | 0 |
| 0.1 to 0.2 | 45 | 14.8% | 24.4% | 11 |
| 0.2 to 0.4 | 142 | 28.8% | 32.4% | 46 |
| 0.4 to 1 | 13 | 43.6% | 38.5% | 5 |

Mostly yes, away from the threshold. **Near the threshold the evidence is thin.** Only 99 answers fall between 0.05 and 0.2. Below 0.1, none of 54 was wrong against an average risk of 7%. Above 0.1, 24% were wrong against 15%.
Almost every answer is either below 0.05 or between 0.2 and 0.4. That is why thresholds of 0.05 and 0.1 give the same catches, and why the nested test chose 0.1 in most groups. A few dozen answers near the cut decide how many reviews are added.

## The model kept

The weights in `public/risk-weights.json` come from every green answer. Lambda is 3, chosen by the same held-out test over all 142 households. The threshold is 0.1, chosen by the same rule as in each group. The tables above measure how this way of building the model does on households it has not seen. They do not measure this exact set of weights.

## Other limits

Besides the four caveats and the facts that look ahead:

- **Some "wrong" answers are a matter of convention.** "Shopkeeper" against "grocery shopkeeper", or "Class 9" against "Class 8" when it is not clear which class was passed.
- **Some facts could not be used.** The lab kept no quotes and no record of which check made an answer red (see "What the model learns from").
- **Lab red is not quite app red.** The lab's replay does not fill family links (`linkFamily`) or mark faint audio, which the app does. Both only add red marks. The lab heard audio through Scribe; the app uses Sarvam or its own model.
- **It only adds red marks.** It does nothing about the 2,808 right answers that are red today.

## Run it again

```bash
node lab/risk.js /path/to/lab/runs   # the folder with households/ in it; lab/runs by default
```

It takes about two minutes. It prints every table above and writes `public/risk-weights.json`. The households are split with a fixed seed, so it prints the same numbers each time.
