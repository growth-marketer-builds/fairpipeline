# Results

What the tests show, and what they do not. Run them yourself with `npm test` and `npm run independent`.

## Hand-worked plans

A one-channel plan with no randomness, worked out on paper: $50,000 of new bookings a month, a 30-day cycle,
12 months. Every what-if on it has an answer you can check with a pencil, and the engine and the second
model both land on it exactly.

| Case | What it tests | Worked by hand | Engine | Second model |
| --- | --- | ---: | ---: | ---: |
| `one-cold` | 5 wins x $10,000 a month; a 30-day cycle lands one month later, so 11 of 12 months count | $550,000 | $550,000 | $550,000 |
| `one-warm` | already running, so deals from December land in January: 12 months count | $600,000 | $600,000 | $600,000 |
| `one-warm-longer` | cycle grows to two months; December deals slip to February, so January is empty | $550,000 | $550,000 | $550,000 |
| `one-cut` | paid channel, so leads follow spend with diminishing returns: 550,000 x 0.8^0.7 | $470,463 | $470,463 | $470,463 |
| `one-sooner` | deals now close in the month they start, and the deal in progress from December keeps its own pace and closes in January: 13 months of deals | $650,000 | $650,000 | $650,000 |
| `one-growing` | leads grow 2% a month; the first 11 months of deals land | $608,436 | $608,436 | $608,436 |
| `one-dry` | no leads in January to March; deals already in progress still land in January | $450,000 | $450,000 | $450,000 |
| `one-price` | deals worth 10% more, 5% fewer won | $574,750 | $574,750 | $574,750 |
| `one-price-loss` | price up 10% with a break-even loss: 10% fewer won | $544,500 | $544,500 | $544,500 |
| `one-slower` | one channel 30 days slower acts like a longer cycle for that channel | $550,000 | $550,000 | $550,000 |

## A second implementation

A second simulator in plain JavaScript (`scripts/independent-model/`), written from [the method](method.md)
without importing the engine, with its own random numbers, its own normal curve and its own triangular
draws. Both run 20,000 times per case with different seeds. The tests require them to agree within 2.5
points on the chance, and on P10, P50 and P90 within 3% of the middle result (P50).

| Case | What it tests | Chance: engine | Chance: second model | P50: engine | P50: second model |
| --- | --- | ---: | ---: | ---: | ---: |
| `one-cold` | 5 wins x $10,000 a month; a 30-day cycle lands one month later, so 11 of 12 months count | 0.0% | 0.0% | $550K | $550K |
| `one-warm` | already running, so deals from December land in January: 12 months count | 100.0% | 100.0% | $600K | $600K |
| `one-warm-longer` | cycle grows to two months; December deals slip to February, so January is empty | 0.0% | 0.0% | $550K | $550K |
| `one-cut` | paid channel, so leads follow spend with diminishing returns: 550,000 x 0.8^0.7 | 0.0% | 0.0% | $470K | $470K |
| `one-sooner` | deals now close in the month they start, and the deal in progress from December keeps its own pace and closes in January: 13 months of deals | 100.0% | 100.0% | $650K | $650K |
| `one-growing` | leads grow 2% a month; the first 11 months of deals land | 100.0% | 100.0% | $608K | $608K |
| `one-dry` | no leads in January to March; deals already in progress still land in January | 0.0% | 0.0% | $450K | $450K |
| `one-price` | deals worth 10% more, 5% fewer won | 100.0% | 100.0% | $575K | $575K |
| `one-price-loss` | price up 10% with a break-even loss: 10% fewer won | 0.0% | 0.0% | $544K | $544K |
| `one-slower` | one channel 30 days slower acts like a longer cycle for that channel | 0.0% | 0.0% | $550K | $550K |
| `orrinvale` |  | 73.7% | 74.2% | $8.15M | $8.13M |
| `orrinvale-cut` |  | 62.0% | 62.3% | $7.64M | $7.63M |
| `orrinvale-dry` |  | 58.2% | 58.1% | $7.49M | $7.48M |
| `orrinvale-reps` |  | 73.7% | 73.7% | $8.16M | $8.15M |
| `orrinvale-longer` |  | 57.0% | 57.4% | $7.43M | $7.45M |
| `orrinvale-smaller` |  | 49.9% | 49.4% | $7.20M | $7.18M |
| `orrinvale-price` |  | 79.1% | 79.3% | $8.43M | $8.41M |
| `orrinvale-stacked` |  | 43.6% | 43.5% | $6.98M | $6.99M |
| `no-limit` |  | 84.0% | 84.2% | $8.15M | $8.14M |
| `no-limit-longer` |  | 60.6% | 60.9% | $7.44M | $7.45M |
| `no-limit-stacked` |  | 13.1% | 13.5% | $6.29M | $6.30M |
| `quarter` |  | 91.6% | 91.5% | $599K | $595K |
| `quarter-longer` |  | 45.4% | 45.2% | $281K | $279K |
| `no-limit-slower` |  | 78.8% | 79.5% | $7.95M | $7.97M |
| `orrinvale-sooner` | a shorter cycle speeds up new deals only; deals in progress keep their pace | 86.0% | 86.4% | $8.86M | $8.86M |
| `no-limit-growing` |  | 74.6% | 75.2% | $7.82M | $7.83M |
| `orrinvale-slower` |  | 69.2% | 69.3% | $7.93M | $7.92M |
| `tight-team` |  | 20.8% | 20.0% | $4.45M | $4.44M |
| `tight-team-reps` |  | 75.3% | 75.0% | $5.53M | $5.53M |
| `tight-team-lose-reps` | two reps leave at the start | 0.0% | 0.0% | $3.08M | $3.07M |
| `orrinvale-price-rise` | the price loss is drawn once per possible year | 72.2% | 73.1% | $8.08M | $8.10M |
| `orrinvale-no-market` | channels move on their own | 84.0% | 84.1% | $8.14M | $8.14M |
| `orrinvale-strong-market` | one market moves every channel together | 67.1% | 67.5% | $8.13M | $8.13M |

Why `orrinvale` reads 73.7% here and 75% in the demo: the demo plays the plan out as 4,000 possible years with its one fixed
seed, and this table plays out 20,000 with other seeds. The gap is the sampling margin the odds step and
the board page show under the chance, which is under 2 points at 4,000 possible years.

The same author wrote both models, so they catch coding and sampling mistakes, not a rule written down
wrongly in the method. The hand-worked plans and the exact averages cover that.

## Reviews

Fourteen rounds of review by AI agents playing a recruiter, a head of growth, a CRO, a senior engineer and a
sceptic on X, each scoring out of 10 and quoting the line behind every point lost. Each round's findings
were fixed before the next. What they changed, among other things:

- The board room's number check, so a true number cannot be borrowed for a different claim.
- A shared market mood per possible year, so a bad year hits every channel at once.
- The running-total chart of when the money lands, and payback with a gross margin.
- No change is ever written as "100% to 100%": when no possible year or every possible year hits, the middle result carries it.
- A shorter cycle speeds up new deals only, so a what-if cannot pile the pipeline into the first month.
- For two rounds the number check read the words around a number, checked stated directions and
  comparisons against the plan, and treated conditions and ranks as opinions, using lines a sixth and a
  seventh reviewer wrote (`tests/board-reading.test.ts`, `tests/board-reading-round7.test.ts`). Those
  rules were later taken out (below); the same lines are still tests, now held to the rule that the tick
  sits on the number alone.
- The tick moved from the sentence to the number. An AI line is labelled "AI's view", and only the number
  that matches the plan is marked "✓ matches your plan", so a true number never vouches for the words
  around it.
- An AI reply that names an input or result the plan does not have, such as "spend" or "winRate", is no
  check at all, rather than an error on the page.
- The tick vouches for the number and nothing else. An eighth reviewer found the sentence-reading rules
  greyed 31 of 105 honest lines, often with a reason that was itself wrong, so they were taken out. A line
  now loses the tick only when the number is not in the plan, the line does not name what was checked, or
  the number is quoted as a different kind of figure: denied, a bound, a change, a gap, another period, per
  person, or a whole-plan number pinned on one channel. Of that reviewer's lines, 29 honest ones keep the
  tick (two more are dropped by design: a new sum, and a bad year that does not name P10), and on the 102
  false lines that keep it the mark covers the number alone (`tests/board-reading-round8.test.ts`). These are
  the lines the check was fixed against, so they show it works on them, not how often a new line slips past.
- The mark lands on the right copy of a figure, and only words touching the number count. A ninth reviewer
  found 22 of 122 honest lines greyed for a wrong reason by rules that read the whole clause ("You hit the
  target 75% of the time", "A 20% budget cut takes you to 62%"), the mark landing on the first copy of the
  same digits ("$35 ✓ matches your plan,000"), and a minus sign, another currency, points for a level and
  near misses marked as matching ("-75%", "£6.4M", "climbs 75 points", "74%" for 75%). Now each quote
  carries the place it was read, a minus sign, another currency and points for a level lose the mark in the
  forms that were tested, and the clause-wide rules were narrowed. Of that reviewer's 29 greyed honest
  lines, 21 keep the tick and 8 stay opinions because the number really is bounded or hedged ("at least
  $6.4M", "barely 50%", "several what-ifs"); the 6 wrong-place marks now sit on the checked copy; the 12
  lines with a different figure lose the tick; of a sample of 20 false lines that kept it, 9 now lose it
  (such as "Every month there is a 75% chance" and "capped at 75%") and 11 keep it on the number alone.
  Fifteen honest lines and nine false ones written after the review in other words behave the same way
  (`tests/board-reading-round9.test.ts`). These are the lines the check was fixed against, so they show it
  works on them, not how often a new line slips past.
- Words that touch the number, and figures that are not the plan's in more written forms. A tenth reviewer
  sent 326 fresh lines. Of 192 honest ones, 46 lost the tick, 34 with an untrue reason: period, per-person
  and channel rules still read a few words past the number ("Losing the best channel for a quarter gives a
  58% chance" read as per quarter, "adds up to 323" as a bound), the mark sat on the first of two copies,
  and "one month in five", "$6.4MM", "32,000 dollars" and "worth $35,000" were not read. Of 70 lines with a
  figure that is not the plan's, 32 were marked as matching ("minus 75%", "($6.4M)", "¥6.4M", "6.4M
  euros", "90 calls" for a days check, "$6.43M" for $6.4M). Now a period, a per-person split or a channel
  counts only when it is the number's own ("323 deals a month", "Each rep has a 75% chance", "Events alone
  has"), the copy marked is the exact value said of the checked source, channel and measure, sign and
  currency words before or after a figure are read, a noun after a number of days or an amount is read,
  and a near miss must round to the plan's figure at the precision written. Of the 34, 33 keep the tick
  and one is dropped because it never says what its numbers measure, which the reason now says; the 6
  marks sit on the checked copy; none of the 70 is marked; and the 12 false lines that quoted the true
  number as another kind of figure ("the chance falls 62%", "an extra 115 days", "$1.37M over budget")
  lose the tick. Seventeen honest lines and 22 wrong ones written after the review in other words behave
  the same way (`tests/board-reading-round10.test.ts`). These are the lines the check was fixed against,
  so they show it works on them, not how often a new line slips past.
- Allow lists for the figure, and no rules that read past the number. An eleventh reviewer sent 489 fresh
  lines. Of 279 honest ones, 42 lost the tick, 35 with an untrue reason ("a 75% chance of landing the
  $7.2M" dropped for want of the word "target", "Spend ($1.37M) is fixed" read as a negative, "Monthly leads
  give a 75% chance" read as per month). Of 117 lines with a figure that is not the plan's, 66 were marked as
  matching: a trailing zero was read as rounding, so "100%" and "70%" passed for 75% and "320" for 323, and
  sign, currency and unit were block lists ("(75%)", "HK$6.4M", "$6.4M AUD", "95 years", "323 leads").
  Now a trailing zero is rounding only for money; a near miss must round to the plan's number or the figure
  the page shows; only the plan's currency sign, or none, passes; money with no sign, won deals and days
  are marked only before words on a short list; a bracket after a verb is a sign and after a noun an aside;
  the period rules that read the clause are gone; and your target binds without its name. The 447 of the
  489 lines that the page decides now read as the reviewer expected (the other 42 are hedged honestly or
  false in the words only, which the page leaves to the reader), as do 60 more written after the review in
  other words (`tests/board-reading-round11.test.ts`). These are the lines the check was fixed against, so they show it
  works on them, not how often a new line slips past.
- The words touching the number must be ones the check knows. A twelfth reviewer sent 575 fresh lines. Of
  264 honest ones, 63 lost the tick, 55 with an untrue reason: a what-if named by its own label, "closed 27
  of 137 deals, which is 20%" and "top-3 driver" were dropped on topic words; and 7 more kept the tick
  with the mark on the wrong copy, because brackets and colons hid the words beside a figure. Of 184 lines with a figure that is not
  the plan's, 54 were marked as matching ("a $6.4M loss", "$6.4M Canadian", "kr6.4M", "only 10% of $6.4M").
  Of 99 true numbers quoted as another kind of figure, 89 kept the tick ("There is not a 75% chance", "more
  than a 75% chance", "Spend is $1.37M/month", "323 deals this quarter"), as in the round before, so more
  entries on block lists were not closing the gap. Now the tick needs words the check knows right before
  and right after the number, and anything else gets one plain reason ("The check could not read how 75%
  is used here"); a currency or sign must be the plan's and touch the figure; loss words are signs for
  money only; a channel the number leans on is not its owner; and a line the check cannot tie is dropped
  with that reason, not with a claim about what it talks about. Of the 539 lines the page decides (36 are
  hedged honestly or false in the words only), 537 read as the reviewer expected: all 283 with another
  figure or kind lose the tick, and 254 of 256 honest lines keep it, with the mark on the right copy. The
  two left are dropped by design, because a figure in brackets after a verb reads as a sign ("brings
  ($6.4M)"). Seventeen older test lines that were false in the words touching the number used to keep the
  tick and now lose it (`tests/board-reading-round12.test.ts`). These are the lines the check was fixed
  against, so they show it works on them, not how often a new line slips past.
- Words in the number's own clause must not make it another figure. A thirteenth reviewer sent 742 fresh
  lines: 213 honest, 224 with a figure that is not the plan's, and 305 that quote a true number as another
  kind of figure. 82 of those 305 kept the tick. The check knew which words could touch a number, but not
  which kind of figure they belonged to: "The bad year costs $6.4M" passed for bookings, "Spend brings in
  $1.37M" for spend, "a 75% chance of missing the target" for the chance of hitting it, and after "chance"
  or "of months" any words at all could follow ("in 21% of months at least"). Two honest lines got a reason
  that was not true of them ("talks about something else"), and one loss ("A bad year wipes out $6.4M")
  was marked as matching. Now the verb before a figure is read by kind; words of missing the target in the
  number's clause take a chance's tick; a bound, a period or a split after a chance, a rate or a share of
  months takes it too; months under capacity, a cycle to get paid, deals that churn, another target and a
  plan without one of its channels each get a reason of their own; a line whose figures are all plan
  numbers it does not name is greyed rather than dropped; and a line the check cannot bind says what was
  checked ("The line does not name what was checked (the bad year (P10))"). 194 of the 213 honest lines
  keep the tick (184 before), no line with another figure is marked, and 1 of the 305 other-kind lines
  keeps it ("The chance of hitting the target next year is 75%", true when the plan is for next year).
  Twelve older test lines kept the tick on the number alone and now lose it. Of 51 other honest lines in
  other words, not used to tune the check, 49 keep the tick; the two that do not lost it before these fixes
  too (`tests/board-reading-round13.test.ts`). These are the lines the check was fixed against, so they show it
  works on them, not how often a new line slips past.
- Every word in the number's own clause must belong to its kind of figure. A fourteenth reviewer ran 629 checks
  on 618 fresh sentences: 179 honest, 202 with a figure that is not the plan's, and 228 that quote a true number
  as another kind of figure. 100 of those 228 kept the tick, 81 of them with the giveaway in the number's own
  clause, because the clause rules were block lists: "Our burn in a bad year is $6.4M" passed because "is" is a
  known word, and "The odds are 75% against hitting the target" because "against" was not on the list of
  misses. Five lines with another figure were marked as matching, with a sign or a currency the check did not
  read ("a negative result of $6.4M", "$6.4M, in euros"), and two honest lines with a denied miss ("We do not
  miss the target in 75% of runs") were told they tie 75% to missing. Now every word of the number's clause is
  read against an allow list for its kind; a chance must be a chance of hitting the target; a currency named
  after a comma or in the next sentence counts; a denied miss gets the neutral reason; and the plan's own
  chance is marked on the copy said "today". On the reviewer's lines, 165 of the 179 honest checks keep the
  tick (165 before) and none of the 14 greyed has an untrue reason, no line with another figure is marked, and
  none of the 81 other-kind lines with the giveaway in the clause keeps it; 18 of the 19 with it in another
  clause still do, as the page says. These lines were used to make the change, so no rate is claimed from
  them. Of 40 lines written after the change and not used to make it, 14 of 20 honest lines keep the tick (18
  on the round 13 code) and none of 20 other-kind lines does (11 on the round 13 code). Fifteen older test
  lines kept the tick on the number alone and now lose it (`tests/board-reading-round14.test.ts`).

How often fresh lines found a fault, round by round, before that round's fixes. Each reviewer wrote new
lines aimed at the rules then in place, so these rates are higher than a real AI's would be, and they fall
only as far as the next fresh set shows:

| Review | Honest lines | Greyed with an untrue reason | Lines with a figure that is not the plan's | Marked as matching | True numbers quoted as another kind | Kept the tick |
| --- | --- | --- | --- | --- | --- | --- |
| Ninth | 122 | 22 (18%) | not counted apart | not counted apart | not counted apart | not counted apart |
| Tenth | 192 | 34 (18%) | 70 | 32 (46%) | not counted apart | not counted apart |
| Eleventh | 279 | 35 (13%) | 117 | 66 (56%) | 58 | 52 (90%) |
| Twelfth | 264 | 55 (21%) | 184 | 54 (29%) | 99 | 89 (90%) |
| Thirteenth | 213 | 2 (1%) | 224 | 1 (0.4%) | 305 | 82 (27%) |
| Fourteenth | 179 | 2 (1%) | 202 | 5 (2.5%) | 228 | 100 (44%) |

## A frozen set from a session that never saw the rules

On 5 December 2026 a separate session wrote a set of honest lines and lines about other figures without seeing
the code, and the file was locked before any fix. It found kinds the reviews had missed: a figure said of a
rival, the industry or the market; a currency named earlier in the sentence ("In pounds, the typical year is
8.2M"); a channel named in the singular ("Partner deals"); and "one year in ten books $10.2M or more" for the
P90. The final review then found a rival named beside the figure ("Acme, our rival") and a rival as the sentence's
subject ("A competitor lifted prices and lost 73%"), which still passed. Each is now read by kind, and `tests/board-reading-kinds.test.ts` checks fresh wordings of each rather than
the set's own lines.

## What these results do not show

- **Whether your ranges are right.** Only your own history can tell you that.
- **A finance professional's view.** Nobody who builds revenue plans for a living has reviewed the method
  yet. That review is first on the roadmap.
- **Accuracy against real outcomes.** No plan made with FairPipeline has been checked against what then
  landed. It shows what a plan's assumptions add up to; it is not a forecast.
