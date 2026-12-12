# What a household costs

Every stretch of the conversation goes to Claude once, in `src/extract.js`.
This note says what those calls cost and how long they take, per household.
**Measured** numbers come from the test lab's records and from `RESEARCH.md`.
**Estimates** apply Anthropic's published prices to measured token counts.

## In short

- The app runs in fast mode, so a household costs **about $0.80 of Claude** on average (estimate: the lab's measured $0.40 at standard speed, doubled for fast mode).
- That figure already counts the prompt cache, which was on before this change. Without the cache it would be about $2.27.
- Before this change, one enumerator going from house to house paid about $0.93 a household, because the cache went cold between houses. With this change the cache lasts an hour, so it stays warm between houses: about $0.83.
- A large, talkative household costs more. The 5-person household measured in `RESEARCH.md` costs $1.33 in fast mode.
- Claude time per household: 64 seconds at standard speed (measured). The lab did not measure fast mode, which is faster.

## Three figures, and which one is right

| Figure | Where it came from | Speed | What it is |
| --- | --- | --- | --- |
| $0.40 to $0.50 (old deck notes) | The lab ledger: 413 visits, 6,358 calls (below) | Standard | Right for standard speed. $0.40 with a warm cache; $0.46 when each house starts with a cold one. |
| $0.66 and $1.33 (`RESEARCH.md`) | One scripted household in `test/scripted-visit.js`, with its token counts priced at published prices | Standard, then fast | Right for that household. It is bigger than the lab's average. |
| **About $0.80** (this note) | The lab's average, doubled for fast mode | Fast | **Right for the app as it runs.** |

Why the deck figure should be about $0.80:

- The app asks for fast mode first (`src/extract.js`). Fast mode doubles the price of every token, cached or not ([pricing page](https://platform.claude.com/docs/en/about-claude/pricing)).
- The lab takes fast mode out (`lab/claude.js`), so its $0.40 is a standard-speed price. The old deck notes used that price.
- The lab's $0.40 is an average over 413 visits of 142 made-up households. `RESEARCH.md` measured one household, and that household is larger than average:

| | `RESEARCH.md` household | Lab average |
| --- | --- | --- |
| People | 5 | 4.3 |
| Stretches sent to Claude | 17 | 15.4 |
| Characters of talk | 2,410 | 1,969 (scripted version) |
| Cost a stretch, standard speed | $0.66 ÷ 17 = $0.039 | $0.026 |
| Cache writes | 1, at the start | almost none (the lab kept the cache warm) |

So $0.80 is the fair average for the app as it runs. $1.33 is a fair figure for a large family with a lot to say.
If the app ever runs at standard speed, the right figure is $0.40.

Both figures already include the cache. The app has cached its instructions since before this change. The only change here is how long the cache lasts.

## What is sent on every call

Counted from the request `extractChanges` builds, with the library stubbed so nothing was sent.

| Part | Size | Changes between calls? |
| --- | --- | --- |
| The instructions (`SYSTEM`, with the 47 fields) | 20,301 characters | No. Byte for byte the same on every call. |
| The answer format (the schema Claude fills) | 1,772 characters | No. |
| The message: household so far, last 700 characters heard, the new stretch | 412 characters at the first stretch; 4,114 on average at the last stretch of a lab visit (largest 6,291) | Yes, every call. |

**Measured:** the part Claude keeps in its cache is **6,112 tokens**. `RESEARCH.md` records 6,112 tokens written to the cache once and 97,792 read from it, and 97,792 is exactly 16 × 6,112: one write and 16 reads over 17 stretches.
The instructions sit first in the request and are marked for caching, so they are read back from the cache.
The message changes every call, so caching it would cost a write each time and never be read back.

## Measured in the lab

Source: `lab/runs/ledger.jsonl`, `results.jsonl` and `summary.md` from the lab run of 9 December 2026. The lab runs the app's own `src/extract.js` unchanged, except that it takes fast mode out.

- Ledger lines with `who` = `extract`: **6,358 calls**, all on `claude-fable-5-2`, costing **$166.63** in all.
- `results.jsonl`: **413 visits**. That is 142 made-up households, each heard in up to 7 versions (script 142, script-nolabels 141, and 26 each for scribe-clean, scribe-home, scribe-far, scribe-home-nolabels and local-home).
- The `stretches` of those 413 visits add up to 6,358, the same as the ledger. So every extract call belongs to a scored visit.

Arithmetic:

- Per household (one visit): $166.63 ÷ 413 = **$0.403**.
- Per call: $166.63 ÷ 6,358 = **$0.0262**. Half the calls cost under $0.0243; nine in ten under $0.0398; the dearest $0.102.
- Calls per household: 6,358 ÷ 413 = **15.4**.
- Claude time per household: the per-call times in the 413 saved sheets add up to 26,471 seconds. 26,471 ÷ 413 = **64 seconds**. A call takes 4.2 seconds on average, 3.4 seconds at the median, and 39 seconds at the slowest.

**The cache was hitting.** The lab made about 28 calls a minute for 3.8 hours and never left a gap of 5 minutes, so the cache never went cold. Nine in ten calls cost under $0.040. Without the cache, the cached part alone would cost 6,112 × $8 ÷ 1,000,000 = $0.049 on every call. So $0.40 is the cost with a warm cache.

## Estimates from the published prices

Prices for `claude-fable-5-2`, per million tokens, from the [pricing page](https://platform.claude.com/docs/en/about-claude/pricing) and the [prompt caching page](https://platform.claude.com/docs/en/build-with-claude/prompt-caching), read on 12 December 2026:

- Input $8. Output $40.
- Writing to the cache: $10 for a 5-minute entry, $16 for a 1-hour entry.
- Reading from the cache: $0.20. Each read restarts the entry's clock at no cost.
- Fast mode: $16 input and $80 output, and the cache prices are multiplied the same way. So fast mode doubles every part of the bill.
- Switching between fast and standard speed starts a new cache.

The `RESEARCH.md` figures check out against these prices: 29,670 × $8 + 6,112 × $10 + 97,792 × $0.20 + 8,655 × $40, all ÷ 1,000,000 = $0.664. Doubled for fast mode, $1.33.

With 6,112 cached tokens and 15.4 calls per household, at standard speed (double each for fast mode):

1. **No cache at all.** Each call pays full price for the 6,112 tokens: 6,112 × ($8 − $0.20) ÷ 1,000,000 = $0.048 more per call. × 15.4 = $0.73 more. So about **$1.14** a household, **$2.27** in fast mode. The cache saves about two thirds.
2. **One enumerator, 5-minute cache (before this change).** Houses are more than 5 minutes apart, so the first stretch at each house writes the cache again: 6,112 × ($10 − $0.20) ÷ 1,000,000 = $0.060. So about **$0.46** a household, **$0.93** in fast mode.
3. **One enumerator, 1-hour cache (this change).** Every stretch restarts the hour. With no gap of an hour, the cache is written once in a working day: 6,112 × ($16 − $0.20) ÷ 1,000,000 = $0.097, shared by that day's houses. With 10 houses in a day, that is $0.01 each. So about **$0.41** a household, **$0.83** in fast mode.
4. **A gap of more than an hour** before a house costs $0.097 instead of $0.060 for that house: $0.04 more, $0.07 in fast mode.
5. **Many enumerators on one key.** The cache never goes cold, with either setting. That is the measured **$0.40**, **$0.81** in fast mode.

So this change saves one enumerator about $0.05 a household at standard speed, and $0.10 in fast mode. It changes nothing Claude reads or returns, so the measured answer quality still holds.
Claude also starts answering sooner when the instructions come from the cache. This was not measured. It helps only the first stretch at a house.

**Where the rest of the cost goes**, from the `RESEARCH.md` household's measured tokens at standard speed: output $0.346 (52%), new input $0.237 (36%), the one cache write $0.061 (9%), cache reads $0.020 (3%). Output includes Claude's thinking and the reply, which copies every turn of the stretch back word for word. An output token costs five times an input token. None of the output or new input can be cached.

## What was checked and left alone

- **`max_tokens: 16000`** is a ceiling, not a charge. Only the tokens Claude writes are billed. The `RESEARCH.md` household averaged 509 output tokens a stretch. A lower ceiling saves nothing, and could cut off a long reply, which counts Claude's thinking too.
- **Nothing is sent twice.** Screen-only parts of a person (`shown`, `linked`, `approved`, `clash`) are already left out. The quotes and checks behind each answer come back from Claude but are not kept on the person, so they are not sent again.
- **Keeping the cache warm with an empty call** is cheaper than the 1-hour setting on some models, but the API refuses an empty call (`max_tokens: 0`) that carries an answer format ([prompt caching page](https://platform.claude.com/docs/en/build-with-claude/prompt-caching)). So the 1-hour setting is the way to bridge the walk between houses.

## What would cost less, but would change answers or speed

None of these were made. Each needs the owner's choice, and the last two need the lab run again to measure answer quality.

- **Standard speed instead of fast mode** halves the cost: about $0.40 a household instead of $0.80. On one replayed visit a stretch took about 2.7 seconds at standard speed and 1.5 in fast mode (comment in `src/extract.js`). Over 15.4 stretches that is about 18 seconds more waiting per household (estimate).
- **A cheaper model.** `claude-opus-5-5` is half the price ($4 / $20), `claude-sonnet-5-5` a quarter ($2 / $10).
- **A shorter reply.** Dropping the word-for-word copy of the turns would cut the dearest tokens, but the app uses those turns to show who said what.

## At the scale of a census

Assumption: 25 crore households, rounded from the 24.9 crore (248.8 million) households counted in Census 2011 ([2011 census of India](https://en.wikipedia.org/wiki/2011_census_of_India), citing News18, 20 May 2016). At about $0.80 a household in fast mode, that is about **$200 million** of Claude for one count of every household; about $100 million at standard speed (estimates). With that many enumerators the cache is always warm, so the warm-cache figures are the right ones.
