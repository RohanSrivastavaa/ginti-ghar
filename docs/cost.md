# What a household costs

`extractChanges` in `src/extract.js` sends each stretch of the conversation to Claude.
In the lab, each stretch was one call: 6,358 stretches and 6,358 ledger lines. In the app a stretch can be sent more than once: again at standard speed when fast mode is turned away, and again with the next stretch when a call fails. How often that happens was not measured.
This note says what the calls cost and how long they take, per household.

**Measured** numbers come from the test lab's records, from `RESEARCH.md`, and from one live call.
**Estimates** apply Anthropic's published prices to measured token counts.
Every dollar figure here is worked out from token counts at published prices. None comes from an invoice.

## In short

- The app runs in fast mode, so a household costs **about $0.80 of Claude** on average (estimate: the lab's $0.40 at standard speed, doubled for fast mode).
- That figure already counts the prompt cache, which was on before this change. Without the cache it would be about $2.27.
- For one enumerator going from house to house, this change takes a household from about **$0.93 to $0.83** in fast mode (estimate). This assumes 10 houses a day, 5 to 60 minutes from the last stretch at one house to the first at the next, all calls from one API workspace, and fast mode all day. With the old 5-minute cache, the cache went cold between houses; with the 1-hour cache it stays warm.
- A large, talkative household costs more. The 5-person household in `RESEARCH.md` comes to $1.40 in fast mode with this change, when its one cold write is a 1-hour write.
- Claude time per household: 64 seconds at standard speed (measured in the lab). The lab did not measure fast mode.

## Three figures, and which one is right

| Figure | Where it came from | Speed | What it is |
| --- | --- | --- | --- |
| $0.40 to $0.50 (old deck notes) | The lab ledger: 413 visits, 6,358 calls (below) | Standard | Right for standard speed. $0.40 with a warm cache; $0.46 when each house starts with a cold 5-minute write. |
| $0.66 and $1.33 (`RESEARCH.md`) | One scripted household in `test/scripted-visit.js`, its token counts priced at published prices | Standard, then fast | The old estimate for that household, with one cold write at the 5-minute price. With this change that write is a 1-hour write: **$0.701** standard, **$1.40** fast. |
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
| Cost a stretch, standard speed, 5-minute write | $0.66 ÷ 17 = $0.039 | $0.026 |
| Cache writes and reads | 1 write, 16 reads | at most 102 writes, at least 6,256 reads (below) |

So $0.80 is the fair average for the app as it runs. $1.40 is a fair figure for a large family with a lot to say, when the cache is cold at the start.
If the app ever runs at standard speed, the right figure is $0.40.

Both figures already include the cache. The app has cached its instructions since before this change. The only change here is how long the cache lasts.

## What is sent on every call

Counted from the request `extractChanges` builds, with the library stubbed so nothing was sent.

| Part | Size | Changes between calls? |
| --- | --- | --- |
| The instructions (`SYSTEM`, with the 47 fields) | 20,301 characters | No. A test checks they are byte for byte the same at two stretches. |
| The answer format (the schema Claude fills) | 1,772 characters | No. |
| The message: household so far, last 700 characters heard, the new stretch | 412 characters at the first stretch; 4,114 on average at the last stretch of a lab visit (largest 6,291) | Yes, every call. |

**Measured:** the part Claude keeps in its cache is **6,112 tokens**. `RESEARCH.md` records 6,112 tokens written to the cache once and 97,792 read from it, and 97,792 is exactly 16 × 6,112: one write and 16 reads over 17 stretches.
The instructions sit first in the request and are marked for caching, so they are read back from the cache.
The message changes every call, so caching it would cost a write each time and never be read back.

## Measured in the lab

The lab's ledger files are **not in this repository**. `lab/runs/` is never committed. The numbers below were read from the owner's copy of `lab/runs/ledger.jsonl`, `results.jsonl` and `summary.md`, from the lab run of 9 December 2026.
Each ledger line holds only a time, who called, the model and a dollar amount. `lab/ledger.js` worked out that amount from the token counts the API reported, at published prices. The ledger keeps no token counts.
The lab runs the app's own `src/extract.js` unchanged, except that it takes fast mode out.

- Ledger lines with `who` = `extract`: **6,358 calls**, all on `claude-fable-5-2`, costing **$166.63** in all.
- `results.jsonl`: **413 visits**. That is 142 made-up households, each heard in up to 7 versions (script 142, script-nolabels 141, and 26 each for scribe-clean, scribe-home, scribe-far, scribe-home-nolabels and local-home).
- The `stretches` of those 413 visits add up to 6,358, the same as the ledger. So every extract call belongs to a scored visit.

Arithmetic:

- Per household (one visit): $166.63 ÷ 413 = **$0.403**.
- Per call: $166.63 ÷ 6,358 = **$0.0262**. Half the calls cost under $0.0243; nine in ten under $0.0398; the dearest $0.102.
- Calls per household: 6,358 ÷ 413 = **15.4**.
- Claude time per household: the per-call times in the 413 saved sheets add up to 26,471 seconds. 26,471 ÷ 413 = **64 seconds**. A call takes 4.2 seconds on average, 3.4 seconds at the median, and 39 seconds at the slowest.

**Gaps, writes and reads.**

- Gaps: between one extract call and the next, the longest gap in the ledger is 44.8 seconds. **No gap reached 5 minutes**, so the 5-minute cache never had a chance to lapse.
- Writes: writing the 6,112 cached tokens costs at least 6,112 × $10 ÷ 1,000,000 = $0.0611 by itself. Only **102 of the 6,358 calls** cost that much or more. So **at most 102 calls** wrote the cache, and **at least 6,256** read it. The ledger keeps no token counts, so the exact split cannot be had from it.
- So $0.40 is the cost with a warm cache.

The lab only made 5-minute writes. Before this PR, `lab/ledger.js` would have priced 1-hour writes at the 5-minute rate. It now prices each kind at its own rate (`test/ledger.test.js`). The run's dollars above are unaffected.

## Measured in one live call

On 12 December 2026 one call was sent with the request `extractChanges` builds: `claude-fable-5-2`, fast mode, the same answer format and the same 1-hour cache mark. To keep it under $0.10, the instructions were cut to their first 2,930 characters and `max_tokens` to 400.
The API accepted it. It reported 1 write of 2,171 tokens to the 1-hour cache (`ephemeral_1h_input_tokens`), none to the 5-minute cache, and no reads. Priced at published prices, it cost $0.081.

## Estimates from the published prices

Prices for `claude-fable-5-2`, per million tokens, from the [pricing page](https://platform.claude.com/docs/en/about-claude/pricing) and the [prompt caching page](https://platform.claude.com/docs/en/build-with-claude/prompt-caching), read on 12 December 2026:

- Input $8. Output $40.
- Writing to the cache: $10 for a 5-minute entry, $16 for a 1-hour entry.
- Reading from the cache: $0.20. Each read restarts the entry's clock at no cost.
- Fast mode: $16 input and $80 output, and the cache prices are multiplied the same way. So fast mode doubles every part of the bill.
- Switching between fast and standard speed starts a new cache. Caches are kept per API workspace.

The `RESEARCH.md` figures, recomputed from its token counts: 29,670 × $8 + 6,112 × $10 + 97,792 × $0.20 + 8,655 × $40, all ÷ 1,000,000 = $0.664, or $1.33 in fast mode. With the one write at the 1-hour price instead ($16): $0.701, or $1.40 in fast mode.

With 6,112 cached tokens and 15.4 calls per household, at standard speed (double each for fast mode):

1. **No cache at all.** Each call pays full price for the 6,112 tokens: 6,112 × ($8 − $0.20) ÷ 1,000,000 = $0.048 more per call. × 15.4 = $0.73 more. So about **$1.14** a household, **$2.27** in fast mode. The cache saves about two thirds.
2. **One enumerator, 5-minute cache (before this change).** Houses are more than 5 minutes apart, so the first stretch at each house writes the cache again: 6,112 × ($10 − $0.20) ÷ 1,000,000 = $0.060. So about **$0.46** a household, **$0.93** in fast mode.
3. **One enumerator, 1-hour cache (this change).** Every stretch restarts the hour. With no gap of an hour, the cache is written once in a working day: 6,112 × ($16 − $0.20) ÷ 1,000,000 = $0.097, shared by that day's houses. With 10 houses in a day, that is $0.01 each. So about **$0.41** a household, **$0.83** in fast mode.
4. **A gap of more than an hour** before a house costs $0.097 instead of $0.060 for that house: $0.04 more, $0.07 in fast mode.
5. **Many enumerators on one key.** The cache never goes cold, with either setting. That is the lab's **$0.40**, **$0.81** in fast mode.

Lines 2 and 3 assume one enumerator, 10 houses a day, 5 to 60 minutes between houses, all calls from one API workspace, and one speed all day. Fewer houses a day, a second workspace, or a switch of speed each add a write.

So this change saves one enumerator about $0.05 a household at standard speed, and $0.10 in fast mode. It changes nothing Claude reads or returns, so the measured answer quality still holds.
Whether reading the instructions from the cache shortens the wait was not measured, so this note claims no time saving from it.

**Where the rest of the cost goes**, from the `RESEARCH.md` household's measured tokens at standard speed, with its write at the 5-minute price: output $0.346 (52%), new input $0.237 (36%), the one cache write $0.061 (9%), cache reads $0.020 (3%). Output includes Claude's thinking and the reply, which copies every turn of the stretch back word for word. An output token costs five times an input token. None of the output or new input can be cached.

## What was checked and left alone

- **`max_tokens: 16000`** is a ceiling, not a charge. Only the tokens Claude writes are billed. The `RESEARCH.md` household averaged 509 output tokens a stretch. A lower ceiling saves nothing, and could cut off a long reply, which counts Claude's thinking too.
- **The household goes without its screen-only parts.** `shown`, `linked`, `approved` and `clash` are left out of each person (a test checks this for `shown` and `approved`). The quotes and checks behind each answer come back from Claude but are not stored on the person (`applyUpdates` in `public/schema.js`), so they are not sent back. The last 700 characters heard are sent again on purpose, as `earlier`, so Claude can follow the thread.
- **Keeping the cache warm with an empty call** is cheaper than the 1-hour setting on some models, but the API refuses an empty call (`max_tokens: 0`) that carries an answer format ([prompt caching page](https://platform.claude.com/docs/en/build-with-claude/prompt-caching)). So the 1-hour setting is the way to bridge the walk between houses.

## What would cost less, but would change answers or speed

None of these were made. Each needs the owner's choice, and the last two need the lab run again to measure answer quality.

- **Standard speed instead of fast mode** halves the cost: about $0.40 a household instead of $0.80. On one replayed visit a stretch took about 2.7 seconds at standard speed and 1.5 in fast mode (comment in `src/extract.js`). Over 15.4 stretches that is about 18 seconds more waiting per household (estimate).
- **A cheaper model.** `claude-opus-5-5` is half the price ($4 / $20), `claude-sonnet-5-5` a quarter ($2 / $10).
- **A shorter reply.** Dropping the word-for-word copy of the turns would cut the dearest tokens, but the app uses those turns to show who said what.

## At the scale of a census

Census 2011 counted about 24.9 crore (249 million) households, as reported by [Statista](https://statista.com/statistics/1370941/india-number-of-households-by-region) ("over 249 million") and by [Wikipedia](https://en.wikipedia.org/wiki/2011_census_of_India) (248.8 million, citing News18). The exact official figure was not checked: the [Census of India tables](https://censusindia.gov.in/census.website/data/census-tables) could not be read for an all-India total.
If every one of about 249 million households were visited once with the app in fast mode, and each cost the lab's average, Claude would cost about **$200 million**; at standard speed, about $100 million (estimates). The lab's households are made up, so this is a scale, not a budget.
