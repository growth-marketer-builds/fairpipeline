# How FairPipeline works

This page sets out the rules the engine follows, so anyone can check them by hand. The independent
second model in `scripts/independent-model/` was written from these rules without importing the engine.

## The plan

A plan has a revenue target, a start month, a length of up to 36 months and a list of channels. Each
channel has a low, a likely and a high value for:

| Input | Unit |
| --- | --- |
| Spend per month | money |
| New leads per month | leads |
| Lead to opportunity | share of leads |
| Win rate | share of opportunities |
| Deal size | money, first-year value of a won deal |
| Days to close | days from new lead to signed deal |

A channel can be marked "paid", which means its leads rise and fall with its spend. The sales team has a
number of reps, the new opportunities one rep can work in a month, and the months before a new rep works
a full load. Setting opportunities per rep to 0 leaves the team out.

## One run

Each run picks one value for every input of every channel from its range, using a triangular spread: the
likely value is the most common, and nothing falls outside low and high. Those values hold for the whole
run, the way a real year has one win rate, not a new one each month.

For each month the channel brings leads, the month's expected wins are:

```
leads x lead-to-opportunity x worked share x min(1, win rate x win change)
```

The number of wins that month is then drawn from a Poisson count around that average, so small channels
are lumpier than big ones. Each win is worth the run's deal size. It lands this many months later:

```
lag = floor(0.5 + days to close / 30.4375)
```

Revenue that lands after the last month of the period does not count towards the target.

**Team limit.** In a month where the expected opportunities across all channels are more than reps x
opportunities per rep, every channel's opportunities are worked at the same share (capacity divided by
opportunities), and the rest are lost. Extra reps from a what-if count from their ramp month on.

**Deals in progress.** When the plan says the channels were already running, leads from months before the
start count too, as long as their deals would land inside the period. They use the plan's own values and
are always worked; only a longer cycle (or a slower channel) moves them.

**Totals.** A run's total is the sum of every month's landed revenue. The engine does 4,000 runs with a
fixed seed, so the same plan always shows the same answer.

## What the page shows

- **Chance of hitting the target:** the share of runs whose total is at or above the target.
- **A bad year, the middle, a good year:** P10, P50 and P90 of the run totals, read between neighbours
  at (n - 1) x q in the sorted list.
- **When the money lands:** P10, P50 and P90 for each month on its own. Monthly middles do not add up to
  exactly the middle of the totals, because a bad month and a good month rarely come in the same run.
- **What moves the odds most:** each input is held at its worse end, then its better end, with everything
  else still ranging and the same random numbers, and the chance of hitting the target is read each time.
  For days to close, the high end is the worse one. The team is tried with one rep fewer and one more. The
  list is sorted by how far the chance moves.

## What-ifs

| What-if | What changes |
| --- | --- |
| Budget cut 20% | Spend falls 20% on every channel; leads from paid channels fall with it |
| Best channel dries up for a quarter | The channel with the highest average leads x lead-to-opp x win rate x deal size brings no leads and spends nothing for the first three months |
| Hire two more sales reps | Two reps join at the start and work a full load after the ramp months |
| Sales cycle 30 days longer | Every deal takes 30 more days, including deals in progress |
| Deal size down 15% | Deal size x 0.85 |
| Price up 10% | Deal size x 1.1, and win rate x 0.95 (half the price rise is assumed to come back as lost deals) |
| Your own | Any mix of spend, leads, deal size, win rate, days, reps and pausing a channel |

What-ifs stack: shares multiply, days and reps add up. Every what-if uses the same random numbers as the
plan, so the difference you see comes from the change, not from luck.

## The board room

Every challenge, whether written by the page or by an AI model, has to point at one number, and the page
checks it before showing it:

| Check | How it is checked |
| --- | --- |
| An input | The plan's low, likely or high for that channel and input matches the number quoted |
| History | Your own CRM file shows that number for that channel: win rate, deal size or days to close |
| A what-if | The what-if is run again and its chance matches |
| A result | The plan's chance, P10, P50, P90, average, spend, wins or share of months over team capacity matches |
| A driver | The input is in the top three of what moves the odds |

A challenge that passes is shown with "Checked" and the check beside it. A challenge with no number to
check is greyed out and labelled "Opinion". A challenge that quotes a number that is not in the plan, or
fails its check, is dropped and listed under "Lines we dropped".

**The number check.** Every number in an AI line is read with its unit (money, percent, points, days,
months or a plain count) and compared with a list of every number the page knows about the plan. Money
may be off by rounding (up to 2.5%), percents and points by 1. Labels such as P10, Q3, FY27 and years are
not counted as quoted numbers. A line with any number that does not match is dropped.

**Try the fix.** Each challenge carries the change it implies: a new range for one input (for example the
win rate your own file shows), a new number of reps, a new target, or a what-if to run. Pressing "Try the
fix" runs the plan again with that change and the same random numbers, and shows the chance before and
after. You can keep the change in your plan or add it to your what-ifs.

## CSV history

A deals export is read in the browser. The columns are matched by name to source, created date, close
date, stage, amount and won or lost; anything unsure is marked "Please check" on the confirm screen.
Dates are read month-first or day-first; a file with a day over 12 settles it, otherwise you choose.
Amounts with currency signs, thousands in either style, k and M, and brackets are read. Rows with no
created date are skipped and listed; an amount that is not a number is left out of deal sizes and noted.

Per source, the file gives:

- **Win rate:** won deals over closed deals, with a range of plus or minus 1.28 standard errors.
- **Deal size and days to close:** from won deals, the 20th, 50th and 80th percentiles when there are at
  least five, otherwise the smallest, middle and largest.

"Fill my plan from this history" puts those ranges into the matching channels. "Only compare with my plan"
leaves your numbers as they are and shows the file's number beside each one.

## The independent model

`scripts/independent-model/model.mjs` follows the same rules with its own random number generator
(sfc32), triangular values by rejection sampling and Poisson counts by Knuth's method. For plans with no
team limit it also works out the exact average with no random numbers at all. `npm run independent`
compares the two on 24 plans and what-ifs; the tests require the chance to agree within 2.5 points and
P10, P50 and P90 within 3% of the middle result.
