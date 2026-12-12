# A learned risk score for green answers

Today an answer turns red only through checks written by hand: Claude says it is not sure, the family's words cannot be found in what was heard, a number fails its checks, or two answers disagree.
An answer that passes all of them shows green, and the enumerator moves on.
In the lab, 149 of 20,772 green answers were wrong all the same: silent errors.

This note is about a small model, learned from the lab's scored answers, that gives every green answer a **risk from 0 to 1** that it is wrong.
It has been trained and measured. **It is not in the app yet.**

- The model: [`public/risk.js`](../public/risk.js) works out the facts about an answer and scores them. Its weights are in [`public/risk-weights.json`](../public/risk-weights.json).
- The training and the numbers below: [`lab/risk.js`](../lab/risk.js). It reads the saved lab runs and calls no API.
- The tests: [`test/risk.test.js`](../test/risk.test.js).

## In short

- **The data is simulated.** 142 households were written by Claude, with an answer key written in a separate call. 26 of them were voiced by computer voices with home noise. The app's own code filled the sheets. Nothing here comes from a real family.
- Turning red every green answer with a risk of **0.1 or more**, on households the model never saw, would cut silent errors from **149 to 87** (62 fewer; 95% interval 43 to 84 fewer). It adds **147** right answers to check, on top of today's 2,808 (interval 115 to 182 more).
- The risk means what it says. Answers given a risk between 0.2 and 0.4 were wrong 31% of the time, against an average risk of 30%.

## Four caveats

1. **Most of the gain is one pattern, which a rule written by hand also catches.** At 0.1 the model turns red exactly two kinds of answer. 158 are a plain class, such as "Class 9", for someone still at school or college, and 54 of them are wrong: "Class 9" is often the class they are in now, but the census asks for the class passed. A single rule written by hand would catch the same 54 for the same 104 added reds. The other 51 are an occupation or industry that names two kinds of work, and 8 of them are wrong. So the model adds 8 catches to the hand-written rule, for 43 more reds.
2. **Five of the model's facts were chosen after reading the lab's silent errors, so the held-out numbers are optimistic.** They are `edu_plain_studying` (the schooling one), `two_works`, `edu_course_year`, `one_language` and `name_one_word`. Testing on unseen households cannot undo a choice made by looking at every household, so on real visits the gain will probably be smaller. Without those five facts, the model still finds 57 wrong answers among its 200 riskiest, against 62 with them. Its area under the ROC curve falls from 0.840 to 0.810. It still finds most of the schooling errors, from the question, the person's age and the missing brackets.
3. **The households are simulated, voiced by computer, and partly judged by Claude.** Claude wrote the conversations and the answer key. 26 households were voiced by computer voices with added noise. Some answers were scored right or wrong by Claude as a judge. Real families, real accents and real noise will make different errors.
4. **Most of what the model turns red is still right.** 147 of the 209 answers it turns red (70%) are right, and the enumerator checks them for nothing. That is still a better rate than today's red marks, of which 95% are right: about 30% of the model's red marks are wrong, against 4.7% of today's.

## What the model learns from

One row for each answer that the answer key scores right or wrong: 23,720 answers in 413 runs, which are 142 households heard up to 7 ways.
The model learns only from the **20,772 answers that were green**, 149 of them wrong.

Learning only from green answers matters for two reasons.

1. It is where the model can help. A red answer is already checked by the enumerator. The model only ever adds a red mark. It never takes one away, because a red mark from a check written in code must stay (rule 7 in `AGENTS.md`).
2. A green answer has, by definition, passed every check. Claude was sure, the family's words were found in what was heard, and an ID number had its digits heard, the right length and a good check digit. Those checks cannot tell green answers apart, so the model has to find risk in other facts.

The lab's saved sheets keep each answer and whether it is red, but not the quote behind it or which check made it red: `lab/replay.js` keeps only the final sheet. So these facts could not be used, and would need a new lab run to measure:

- how long the quote is, and which languages are mixed in it,
- which voice said the answer, and whether that is the person it is about,
- whether the answer was changed during the visit.

The household-level stand-ins used instead are the share of Latin letters in everything heard, and whether anyone in the talk corrected themselves ("nahi nahi", "galat").

## The facts

Each fact is a number from 0 to 1 that the app can work out at the moment it shows an answer, from the sheet and from what was heard. Nothing from the answer key goes in.
A weight is how much a fact moves the log-odds of the answer being wrong. A weight of 1 multiplies the odds by 2.7; a weight of 3.3 multiplies them by 28.

| Fact | Weight | What it means | Green answers with it | Share wrong with it |
| --- | --- | --- | --- | --- |
| `edu_plain_studying` | 3.34 | Highest education is a plain class or degree, with nothing in brackets, for someone who is still at school or college. The class passed is the one before the class they are in. Claude is asked to write "Class 9 (studying in Class 10)". | 158 | 34.2% |
| `edu_course_year` | 0.26 | Highest education names a year of a course ("B.Sc. second year"), which is what is being studied, not what was passed. Nearly always comes with the fact above. | 29 | 27.6% |
| `field:occupation` | 2.31 | The answer is an occupation. | 588 | 4.1% |
| `field:aadhaar` | 1.86 | An Aadhaar number that passed every number check. | 228 | 2.6% |
| `two_works` | 1.80 | An occupation or industry that names two kinds of work ("farmer, also drives a tractor"). The census wants the main work only. | 107 | 13.1% |
| `field:education_level` | 1.45 | The answer is the highest education. | 881 | 6.7% |
| `field:industry`, `field:mobile` | 1.32 | An industry, or a mobile number that passed every number check. | 472, 161 | 2.3%, 1.9% |
| `one_language` | 1.31 | Other languages lists only one language. | 479 | 2.3% |
| `latin_share` | 1.28 per whole share | The share of Latin letters in everything heard. More Hinglish written in Roman letters goes with more errors. | (all) | |
| `name_one_word` | 1.08 | A name with one word, no surname. | 1,546 | 0.9% |
| `long_value` | 0.78 | An answer of four words or more. | 586 | 2.9% |
| `child` | 0.65 | The person is under 18. | 3,640 | 1.6% |
| `person_red_share` | 0.31 per whole share | The share of this person's other answers that are red. | (all) | |
| `correction_said` | 0.31 | Someone in the talk corrected themselves. | 11,247 | 0.8% |
| `brackets` | −0.65 | The answer has something in brackets, such as what is being studied. | 318 | 2.2% |
| `field:marital_status`, `field:attending`, `field:caste`, `field:literate`, `field:sex`, `field:religion` | −0.9 to −1.1 | Questions with fixed or simple answers, almost never wrong when green. | | 0.0% to 0.1% |

How the talk was heard (Scribe, the local model, or the true script), whether voices were told apart, the share of red answers on the whole sheet, and a household of six or more carry weights between −0.22 and 0.09. They hardly matter.
Three facts never came up on a scored green answer, so they carry no weight: an answer that disagrees with another, a person with such an answer, and a person with no name yet.
The full table, with every question, is printed by `node lab/risk.js`.

## How it was measured

- **Held-out households.** The households were split into 10 groups. Each group was scored by a model trained on the other nine. A household's 7 versions of the talk are always in the same group, so the model never saw the household it scores, in any version.
- **95% intervals** come from drawing the 142 households again with replacement, 1,000 times, as `lab/report.js` does. One misheard name spoils several answers, so answers are not independent.
- The penalty on the weights (L2, lambda = 1) was chosen from five values by the same held-out test.
- "Today" is what the lab marked red, plus the cross-checks in `schema.js` run on each final sheet. The cross-checks found nothing among the scored answers: across all 413 final sheets they found 5 disagreements, all about one date of birth. The made-up conversations rarely contradict themselves.

## What it would change

All 413 runs, households held out. Counts are answers.

| Rule | Silent errors (wrong, green) | Wrong caught | Right but red | Change in silent errors | Change in right but red |
| --- | --- | --- | --- | --- | --- |
| Today | 149 | 140 | 2,808 | | |
| Today plus one written rule: a plain class for someone at school | 95 | 194 | 2,912 | −54 (−71 to −38) | +104 (76 to 135) |
| Today plus model, risk 0.02 or more | 69 | 220 | 3,759 | −80 (−103 to −60) | +951 (828 to 1,099) |
| Today plus model, risk 0.05 or more | 86 | 203 | 3,010 | −63 (−86 to −44) | +202 (163 to 247) |
| **Today plus model, risk 0.1 or more** | **87** | **202** | **2,955** | **−62 (−84 to −43)** | **+147 (115 to 182)** |
| Today plus model, risk 0.2 or more | 96 | 193 | 2,918 | −53 (−69 to −37) | +110 (82 to 140) |

What the model turns red at 0.1, by question. Every one of these 209 answers is either a plain class for someone at school (158, 54 wrong) or an answer that names two kinds of work (51, 8 wrong).

| Question | Green answers | Turned red | Of them wrong | Silent errors left |
| --- | --- | --- | --- | --- |
| education_level | 881 | 158 | 54 | 5 |
| occupation | 588 | 33 | 8 | 16 |
| industry | 472 | 18 | 0 | 11 |

By version of the talk, at 0.1:

| Version | Answers | Silent errors today | With the model | Added reds |
| --- | --- | --- | --- | --- |
| True script, voices labelled | 8,557 | 59 | 32 | 57 |
| True script, no labels | 8,648 | 51 | 30 | 55 |
| Scribe, clean audio | 1,330 | 5 | 4 | 6 |
| Scribe, home noise | 1,300 | 8 | 5 | 7 |
| Scribe, home noise, no labels | 1,339 | 5 | 3 | 9 |
| Scribe, phone across the room | 1,322 | 16 | 11 | 8 |
| Local model, home noise | 1,224 | 5 | 2 | 5 |

On the five audio versions together, silent errors go from 39 to 25 for 35 added reds. These are only 26 households, so these rows are much less certain than the totals.

### Which facts do the work

If the model may turn only K green answers red, the K riskiest: how many of them are wrong.

| Model | K = 50 | K = 100 | K = 150 | K = 200 | K = 400 |
| --- | --- | --- | --- | --- | --- |
| Every fact | 16 | 34 | 46 | 62 | 69 |
| Every fact but the five chosen after reading the errors | 19 | 33 | 48 | 57 | 63 |
| The question alone | 0 | 1 | 2 | 5 | 16 |

The question alone says which kinds of answer go wrong, but not which answer of that kind.
Without the five facts chosen after reading the errors (`two_works`, `edu_plain_studying`, `edu_course_year`, `one_language`, `name_one_word`), the model still finds most of the schooling errors. It does so from the question, the person's age, and the missing brackets.

Ranked over all green answers, the area under the ROC curve is 0.840 with every fact, 0.810 without the five, and 0.839 with the question alone (0.5 is a coin toss). The area counts the whole ranking, and most of it is which question an answer is. The table above counts only the top of the ranking, which is the part that turns red.

## Does a risk of 0.2 mean about 20% wrong?

Green answers, households held out:

| Risk | Answers | Average risk | Share wrong | Wrong |
| --- | --- | --- | --- | --- |
| 0 to 0.005 | 16,104 | 0.2% | 0.2% | 34 |
| 0.005 to 0.01 | 2,112 | 0.7% | 0.6% | 12 |
| 0.01 to 0.02 | 1,525 | 1.4% | 1.5% | 23 |
| 0.02 to 0.05 | 766 | 2.7% | 2.2% | 17 |
| 0.05 to 0.1 | 56 | 7.2% | 1.8% | 1 |
| 0.1 to 0.2 | 46 | 14.7% | 19.6% | 9 |
| 0.2 to 0.4 | 147 | 30.0% | 31.3% | 46 |
| 0.4 to 1 | 16 | 44.2% | 43.8% | 7 |

Mostly yes. Few answers fall between 0.05 and 0.2, so those rows rest on a handful of answers.
Almost every answer is either below 0.05 or between 0.2 and 0.4. That is why any threshold between 0.05 and 0.2 gives nearly the same result, and why 0.1, in the middle of the gap, is the one to use.

## Other limits

Besides the four caveats above:

- **Some "wrong" answers are a matter of convention.** "Shopkeeper" against "grocery shopkeeper", or "Class 9" against "Class 8" when it is not clear which class was passed.
- **Some facts could not be used.** The lab kept no quotes and no record of which check made an answer red (see "What the model learns from").
- **Lab red is not quite app red.** The lab's replay does not fill family links (`linkFamily`) or mark faint audio, which the app does. Both only add red marks. The lab heard audio through Scribe; the app uses Sarvam or its own model.
- **It only adds red marks.** It does nothing about the 2,808 right answers that are red today.

## Run it again

```bash
node lab/risk.js /path/to/lab/runs   # the folder with households/ in it; lab/runs by default
```

It prints every table above and writes `public/risk-weights.json`. The households are split with a fixed seed, so it prints the same numbers each time.
