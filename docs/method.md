# How FairPipeline works

This page sets out the rules the engine follows, so anyone can check them by hand. A second
implementation in `scripts/independent-model/` follows these rules without importing the engine, with
different ways of drawing random numbers. It is written by the same author, so it catches sampling and
coding mistakes, not a misreading of these rules that both share.

## The plan

A plan has a new bookings target (the first-year value of new deals won in the period; renewals and
expansion are not counted), a start month, a length of up to 36 months and a list of channels. Each
channel has a low, a likely and a high value for:

| Input | Unit |
| --- | --- |
| Spend per month | money |
| New leads per month | leads |
| Lead to opportunity | share of leads |
| Win rate | share of opportunities |
| Deal size | money, first-year value of a won deal |
| Days to close | days from new lead to signed deal |

A channel can be marked "paid", which means its leads rise and fall with its spend. They follow spend
with diminishing returns: leads scale with spend to the power 0.7, so 20% less spend keeps about 86% of the
leads and double the spend brings about 1.6 times as many, since the cheapest clicks and the best events
are bought first. A channel can also grow: a monthly growth of 2% means each month of the period brings 2%
more leads than the month before, starting from the plan's own numbers in the first month. The sales team has a
number of reps, the new opportunities one rep can work in a month, and the months before a new rep works
a full load. Setting opportunities per rep to 0 leaves the team out.

## One scenario

FairPipeline is a Monte Carlo simulation: it draws random values from your ranges, plays the year out, and
repeats that 4,000 times. The chance is a count, not a formula. This section is one of those 4,000 scenarios.

Each scenario picks one value for every input of every channel from its range, using a triangular spread: the
likely value is the most common, and nothing falls outside low and high, which are the lowest and highest values you think are possible. Those values hold for the whole
scenario, the way a real year has one win rate, not a new one each month.

**The market.** A bad year rarely hits one channel alone. Each scenario also draws one shared market value m
from the normal curve. With the plan's market setting r (0, 0.5 by default, or 0.8), each channel's win
rate, lead to opportunity and deal size are read at the share `Phi(r x m + sqrt(1 - r^2) x z)` of their
range, where z is that input's own normal draw, and days to close at `Phi(-r x m + sqrt(1 - r^2) x z)`,
so a bad market means lower rates, smaller deals and longer cycles everywhere at once. Each input keeps
its own range; only how the inputs move together changes. Leads and spend are not tied to the market.
The market draw comes from its own random stream, so a plan with the setting at 0 gives the same scenarios as
before it existed.

For each month the channel brings leads, the month's expected wins are:

```
leads x lead-to-opportunity x worked share x min(1, win rate x win change)
```

The number of wins that month is then drawn from a Poisson count around that average, so small channels
are lumpier than big ones. Each win is worth that year's deal size. It lands this many months later:

```
lag = floor(0.5 + days to close / 30.4375)
```

Revenue that lands after the last month of the period does not count towards the target.

**Team limit.** In a month where the expected opportunities across all channels are more than reps x
opportunities per rep, every channel's opportunities are worked at the same share (capacity divided by
opportunities), and the rest are lost. This is cautious: some teams would work them a month later. When
more than a quarter of months are over the limit, the odds step says so first. Extra reps from a what-if
count from their ramp month on; reps who leave (a negative number) are gone from the first month.

**Deals in progress.** When the plan says the channels were already running, leads from months before the
start count too, as long as their deals would land inside the period. They use the plan's own values, and
the team in place works the same share of them as of a steady month, so a short team never closes more of
them than it could have worked and a longer cycle never raises the total by reaching further back. Only a
longer cycle (or a slower channel) moves them. A shorter cycle speeds up new
deals only: a deal already in progress keeps its own pace, so a what-if can never pile the whole pipeline
into the first month.

**Large counts.** When a month's expected wins are above 30, the Poisson count is read from the normal
curve and rounded, which is close enough at that size.

**Totals.** A scenario's total is the sum of every month's landed new bookings. The engine plays 4,000 scenarios with a
fixed seed, so the same plan always shows the same answer. A different seed would move the chance a little:
the page shows the 95% sampling margin under it, 1.96 x the square root of p(1 - p) / 4,000, which is under
2 points at any chance. The seed is the number 20270101, set once when the engine was written and never
tuned to a result. For the Orrinvale example it reads 75%; 40,000 scenarios with other seeds read 74% (a test checks both), inside
that margin. More scenarios would narrow it, but "What moves the odds" reruns the plan dozens of times
with the same scenarios, and 4,000 keeps the page quick on a phone.

## What the page shows

- **Chance of hitting the target:** the share of scenarios whose total is at or above the target.
- **A bad year, the middle, a good year:** P10, P50 and P90 of the yearly totals, read between neighbours
  at (n - 1) x q in the sorted list.
- **When the money lands:** a running total. The line is the P50 of what has landed by the end of each
  month, across scenarios, and the band runs from the P10 to the P90 of the same running totals, so the last
  point of each matches the P10, P50 and P90 of the totals. The bars underneath are each month on its own
  (its P50). Monthly middles do not add up to exactly the middle of the totals, because a bad month and a
  good month rarely come in the same scenario, which is why the line is worked out from the running totals and
  not by adding up the bars. "Passes the target" is the first month the middle line is at or above it.
- **What each channel returns:** average new bookings, spend, won deals, spend per won deal (the
  marketing cost to win a customer, before sales salaries) and new bookings per 1 of spend. When the
  channels were already running, some of the period's wins come from deals in progress, whose spend fell
  before the period, so spend per won deal reads a little low, by about the share of wins that were in
  progress. A plan from a standing start has no such wins. With a gross margin set, payback is 12 x spend /
  (new bookings x margin): the months of gross profit the new deals take to cover the spend that won them,
  taking deal size as first-year value. With a cost per rep set, cost per won deal adds the team's cost.
- **What moves the odds most:** each input is held at the P10 of its range, then its P90 (not at low and
  high, which the triangular spread almost never picks), with everything else still ranging and the same
  random numbers, and the chance of hitting the target is read each time. For days to close, the P90 is
  the worse one. The team is tried with one rep fewer and one more. This list uses the same 4,000 scenarios
  and seed as the main odds and the board room's fixes, so their numbers line up. The list is sorted by
  how far the chance moves.
- **The board page:** commit is the amount 80% of scenarios reach (P20 of the totals), stretch the amount 20%
  of scenarios reach (P80). The three are listed in order of size, so a target below the commit or above the
  stretch shows where it falls, and a chance under 0.5% or over 99.5% is said as "No scenario reaches it" or "Every scenario reaches it". The decision line names the assumption whose fix moves the odds most.

## What-ifs

| What-if | What changes |
| --- | --- |
| Budget cut 20% | Spend falls 20% on every channel; leads from paid channels fall with it, to about 86% (0.8 to the power 0.7) |
| Best channel dries up for a quarter | The channel with the highest average leads x lead-to-opp x win rate x deal size brings no leads and spends nothing for the first three months |
| Hire two more sales reps | Two reps join at the start and work a full load after the ramp months |
| Sales cycle 30 days longer | Every deal takes 30 more days, including deals in progress |
| Deal size down 15% | Deal size x 0.85 |
| Price up 10% | Deal size x 1.1, and win rate x (1 - loss x 0.1), where the loss is drawn once per scenario from the plan's price loss range (by default 50% / 100% / 150%, so on average 10% dearer means about 10% fewer wins and bookings about 1% lower) |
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

Lines the page writes itself are labelled "From your numbers": their numbers come from the plan by
construction, so a tick would add nothing. Lines an AI writes are labelled "AI's view", and the checked
number inside one is marked with a tick and "matches your plan" only when three things hold: the check passes, the line names what was checked (the channel and the input, or the
result, such as the chance or P10), and the line quotes the number that was checked. Otherwise the line is
an "Opinion". A line that quotes a number the plan does not have for what the line talks about is dropped
and listed under "Lines we dropped". Each challenge is shown once: a second line with the same check is
left out. The tick sits on the number, not on the sentence, so a true number never lends it to the words
around it.

**The number check.** Every number in a line is read with its unit (money, percent, points, days, months
or a plain count), including numbers in words ("sixty-five percent", "ninety days", "two million"),
shares ("half of", "a third", "a fifth", "a tenth", "one in four", "three out of four", "3/4", "75 per cent",
"75 pct"), multiples ("double", "twice", "2x", "three times", read as a ratio or as a rise of 100% and 200%),
"a dozen", hundreds and decimals in words ("three hundred and twenty", "seventy-five point four percent") and
"mil" for million. A Roman numeral is not read at all, so it is neither checked nor dropped. Each must match a number the page knows about the
plan, and that number must be about the same thing the line talks about: both are read into topics (the
chance, P10, win rate, deal size, days, leads, spend, reps and so on, plus channel names), and they must
share one. A fact about one channel only counts when the line names that channel. So "Paid search wins
60% of deals" cannot borrow the 60% chance of hitting the target. To count as the plan's number at all, money
may be off by 1%, or by its rounding as written up to 2.5%; percents and points by 1; counts and days by 1%
or half a unit.
To keep the tick it must then round to the plan's number, or to the figure the page shows, at the precision
it was written in (below). A trailing zero is rounding only for money ("$18,000", "$7M"): "100%" is not a
rounded 75%, "70%" is not a rounded 73% and "320" is not a rounded 323. Your target binds without the word
"target", since it is your own number ("a 75% chance of landing the $7.2M"). Labels such as P10, Q3, FY27 and years are not counted as quoted numbers,
and counts of one to three are allowed without a source ("two reps", "three channels").

**What takes the tick away.** The check reads numbers, not meaning, so it vouches for the number it marks
and for nothing else in the sentence. It also asks that the words touching the number be ones it knows.
Right before the number: nothing, a colon or a bracket, a label ("P10", "chance", "average"), a channel
name ("Paid search's 22% win rate"), or one linking verb or preposition the check knows ("is", "of", "at",
"to"). Verbs are read by the kind of figure: "brings", "earns" and "returns" go with bookings, never with
spend, and "spends", "costs", "pays" and "burns through" go with spend, never with bookings, a deal size or a
chance. Right after it: the figure's own noun ("chance", "of
the runs", "deals", "in new bookings", "days to close"), then the end of the clause or a frame word ("in the
plan", "if Events slips", "today", "against the target", "from Paid search", or a verb such as "is" or
"beats"). After a chance, a rate, a share of months or a cycle and its noun, other words may follow, but not a
bound, a period or a split ("at least", "each month", "per rep"). Every other word of the number's own clause
is read too, against an allow list for that kind of figure. Before the number each word must be a plain word
(an article, a pronoun, a common verb such as "is" or "shows", the plan and its period) or one said of that
figure ("bad year" and "downside" for the P10, "spend" and "budget" for spend, a channel and "win rate" for a
win rate); after it, the same, up to a condition, an aside or "or". A phrase in front that sets the scene
("With 11 reps", "If Events underdelivers") is skipped unless it names a period or a split ("Each quarter",
"In January"), and so is the cause of a chance ("Monthly leads give a 75% chance"). A chance must be a chance
of hitting the target: after "chance", "odds" or "probability" and "of", "to" or "that" come a hit
("hitting", "reaching", "making") and the target or its figure, and a share of runs needs a hit in its
sentence and no "not", "below", "under" or "short of". "Loses" and "lost" are on no list, so a number with
either in its own clause loses the tick, except in a what-if's own label ("lose your best channel"). So "Our
burn in a bad year is $6.4M", "Spend in January is $1.37M", "Spend falls to $1.37M" and "The chance of not
hitting the target is 75%" lose the tick. Some forms keep a reason of their own: missing the target ("a 75%
chance of missing", "you miss in 75% of runs"), months under capacity, a cycle to get paid or to ramp, deals
that churn or were lost, another target ("the stretch target"), the plan without one of its channels, and the
plan's own chance said to fall or rise to a level. A denied miss ("We do not miss the target in 75% of runs")
gets the neutral reason. When any
other word touches the number, the line becomes an "Opinion" with one reason: "The check could not read how
75% is used here, so it does not vouch for it." So "75% for the sales team alone", "$6.4M in profit",
"$1.37M on salaries" and "323 deals to break even" lose the tick, while "75% before any what-if is applied",
"$18,000 a deal" and "The chance of hitting the target is 75%, which is why the plan is safe" keep it on the
number alone. Within those rules, these forms get a reason of their own:

- the figure is not the plan's: a sign ("-75%", "- 75%", "minus 75%", "a loss of $6.4M", "75% negative",
  "$8.2M in the red", "a $6.4M loss", "the plan loses $6.4M", "$8.2M in debt", an en dash used as a minus,
  or a figure in brackets after a verb such as "is (75%)" or "wins (323) deals"; a bracket after a noun is
  an aside, so "Spend ($1.37M) is fixed" keeps the tick, and "lost 110 deals" is a count, not a sign); a
  currency other than the plan's (only the plan's own sign, or none, after a space, a bracket or the line
  start passes: "£6.4M", "¥6.4M", "₩6.4M", "HK$6.4M", "R$6.4M", "kr6.4M", "R6.4M", "Fr. 6.4M", "SEK 6.4M",
  "Rs 6.4M", "$6.4M AUD", "$6.4M (CAD)", "$6.4M Canadian", "6.4M euros", "$6.4M in euros" and "6.4M
  sterling" in a dollar plan do not); a bigger figure after it
  ("323 billion", "323 thousand", "$18,000 billion"); points for a level ("climbs 75 points"); money with no
  currency sign followed by anything but a money word, punctuation or a linking word ("6.4M impressions",
  "6.4M of your best customers"; "6.4M in new customer bookings" keeps the tick); won deals followed by
  anything but deals, wins, customers, logos or a linking word ("323 leads", "323 opportunities"); days not
  said as days or weeks and followed by a noun ("95 hrs", "95 working days", "90 follow-ups"; "Content closes
  in 60." keeps the tick); a win rate given as a share of something other than opportunities ("22% of its
  leads", "22% of its clicks"); leads given per anything but a month ("320 leads per campaign"); a deal size
  per seat or per year; a near miss ("74%" or "75.4%" when the plan says 74.9%, "$6.42M" for $6.40M,
  "$18,050" for $18,000, "320" for 323: the quote must round to the plan's number, or to the figure the page
  shows, at the precision it was written in); or the other side of a share in digits ("25%, so three years in
  four you miss");
- a word right before the number denies it: "not 75%", "isn't 75%", "cannot be 75%", "nothing like 75%",
  "nowhere near 75%", "never won 20%", "not, I repeat not, 75%" ("do not read 75% as safe", "do not mistake 75% for a sure thing" and "I
  would never call 75% safe" deny a reading, not the number, and keep the tick). A number the line denies is
  not one it quotes, so "not 100%; it is 75%" is checked on the 75%;
- a word or sign touching the number makes it a bound: "more than", "under", "at least", "up to", "higher
  than", "north of", "capped at", "tops out at", "a minimum of", "as much as", "upward of", ">75%", "75%+",
  "75% or higher", "75%, tops", "75% in the best case", "more than a 75% chance", "75% and rising", "75% as a
  minimum" ("adds up to 323" is a sum and keeps the tick);
- the number is written as a change or a gap when the check is of a level: "falls by 75%", "down 22%",
  "the chance falls 62%", "has increased 75%", "+75%", "grew $8.2M", "sheds 57%", "an extra 115 days", "an
  added 115 days", "115 additional days", "115 days beyond the 80 planned", "115 days early", "22% lower",
  "a 62% drop", "62% down", "57% of what it was", "75% of last year", "$8.2M below last year's", "$6.4M adrift
  of the target", "$6.4M short", "a $6.4M hole", "a shortfall of $6.4M", "$1.37M over budget", "75% at
  best", "erodes the chance 57%", "a 57% hit to the chance", or as the size of a what-if ("a 62% budget cut") ("$8.2M or more" is how a P50 is read,
  so it passes; "22% more or less", "75% or so", "I stand by 75%" and "with the budget cut 62% of runs" keep the
  tick). "75% of the time", "22% of its pipeline", "115 days against the 80 in the plan" and "75% over the
  plan's twelve months" are levels and keep the tick;
- the number is given for another period, part of the period, or per person, in the words touching it: "75%
  per quarter", "323 deals a month", "323 deals before the first quarter is out", "323 deals in Q1", "$1.37M
  in January", "320 leads by March", "Every month there is a 75% chance", "Your monthly spend is $1.37M",
  "$18,000 a month", "$18,000 per annum" or "$18,000 per seat" for a deal size, "320 leads across the whole
  year" (the plan's leads are per month), "$6.4M a rep", "323 deals per channel", "for each of the 11 reps",
  "Each rep has a 75% chance", "Reps each win 323 deals", "The average deal is $8.22M", "A rep's average
  result is $8.22M", "323 deals this quarter", "Wins per month: 323". A period said
  anywhere else in the sentence is the AI's words and does not count: "Monthly leads give a 75% chance",
  "Adding up each month gives 323 won deals", "75% chance of hitting the target in every single quarter" and
  "Losing the best channel for a quarter gives a 58% chance" keep the tick;
- a number for the whole plan is pinned on one channel: the channel is the number's subject, up to five
  words before it with no "to" or "than" between ("Events alone has a 75% chance", "Events' P10 is $6.4M",
  "Outbound's share of the plan is 323 won deals"), the sentence opens on it ("For Events, the P10 is
  $6.4M"), it is joined to the figure's name ("The Events-only P10 is $6.4M"), or it is named right after
  the number behind "from", "on", "to", "if", "when" and the like, up to four words on ("$6.4M from Events",
  "All 323 wins come from Events", "75% if Partners stops", "323 deals, all of them through Outbound",
  "323 wins are Outbound's"). A channel named elsewhere in the sentence does not count, a channel the
  number leans on is not its owner, and a sentence that names several channels is about the plan: "Your
  75% chance leans hardest on Events leads", "The plan leans on Events yet wins 323 deals" and "Paid search,
  Events and Partners together give a 75% chance" keep the tick;
- a count of one to three is about customers, clients, accounts, deals or partners and is not in the plan
  ("you lost 3 of your top 3 customers");
- it leans on an amount with no number: "hundreds", "thousands", "most firms", "the majority", "nearly all",
  "several", "many", "a few" ("Most of the runs hit the target: 75% of them" puts a number on "most", so it
  keeps the tick, and "how many" asks a question rather than claiming an amount).

Each reason has its own list of forms. A word in the number's own clause that is not on the allow list for
its kind gets the neutral reason, so within that clause a wording the check has not met loses the tick rather
than keeping it. The allow lists were built from lines reviewers wrote, so they are known forms too: a fresh
wording can still pass when every word in it is on the list, and an honest one loses the tick when one word is
not. Words outside the number's own clause are not read: a sentence can still say something false around a true number, which is why the tick covers the
number alone and the words stay the AI's.

The mark goes on the checked number written in digits where the line has one, at the place it was read,
and never on the far side of a phrase like "one run in four" (which is read as 25% and as 75%). When the same
figure appears twice, or two figures both pass, it goes on the copy that is the exact value, then the one
whose words say where it comes from ("in the plan", "in your file"), then the one said of the checked
channel (the channel named last before it), then the one said of what was checked: "Content wins 25% in
the plan and 26% in your file" marks 26% for the file's win rate, and "A 20% budget cut matters less than
this: Events wins 20% of deals" marks the second 20%.

A what-if line binds to its check when it names the chance, the what-if itself or a word of the what-if's
own label, so "A 20% budget cut takes you to 62%" and "Best channel dries up for a quarter: 58%" keep the
tick. A line about the chance binds when it names the chance or the target, so
"You hit the target 75% of the time" does too.

Up to the seventh review the check also read the rest of the sentence: directions, conditions, ranks,
comparisons and certainty words. An eighth reviewer showed those rules greyed three in ten honest lines and
printed reasons that were themselves wrong ("not a sure thing" read as a certainty, "your best channel dries
up" read as a rank), so they were taken out. A sentence can say something false around a true number, and
the page says so next to every AI line: the tick is for the number, not for the words around it.

The page's own lines are held to the same rules.

**The button under a challenge.** Each challenge carries the change it implies, and the button says what
that is, such as "Use your history: 19%" or "Run it: 30 days longer": a new range for one input, a new
number of reps, a new target, or a what-if to run. Pressing it runs the plan again with that change and
the same random numbers, and shows the chance before and after. You can keep the change in your plan or
add it to your what-ifs.

## CSV history

A deals export is read in the browser. The columns are matched by name to source, created date, close
date, stage, amount and won or lost; anything unsure is marked "Please check" on the confirm screen.
Dates are read month-first or day-first; a file with a day over 12 settles it, otherwise you choose.
Amounts with currency signs, thousands in either style, k and M, and brackets are read. Rows with no
created date are skipped and listed; an amount that is not a number is left out of deal sizes and noted.

Per source, the file gives:

- **Which deals count for win rate and cycle length:** only deals created long enough before the file ends
  for nearly all of them to have closed: the 95th percentile of that source's own won cycles, so a slow
  source such as partners waits longer than a quick one. A source with fewer than five won deals uses the
  95th percentile of every won cycle in the file, or 90 days when the file has fewer than five. Newer deals
  are left out and counted as "too recent", because lost deals tend to go quiet sooner than won ones
  close, so in recent months the losses show and the slow wins do not yet. A seeded test in
  `tests/csv.test.ts` builds 120 invented sources whose true win rates are known: this reading is off by 0.2
  points on average, where counting every closed deal reads about 1.3 points low.
- **Win rate:** won deals over closed deals, with an 80% Wilson interval as the range, which stays sensible
  with few deals (3 won of 3 gives about 65% to 100%, not 100% to 100%).
- **Deal size:** the average of every won deal, with a range of plus or minus 1.28 standard errors of that
  average. The simulation draws one deal size for the whole year, so it needs the uncertainty of the
  year's average, not the spread of single deals.
- **Days to close:** from won deals, the 20th, 50th and 80th percentiles when there are at least five,
  otherwise the smallest, middle and largest. This keeps the spread of single deals on purpose: the
  simulation gives a channel one cycle per scenario, so the spread stands in for deals landing in different
  months.
- **Opportunities per month:** the average monthly count, with plus or minus 1.28 standard errors, leaving
  out the last month in the file because it may be cut short.

"Fill my plan from this history" puts those ranges into the matching channels. The win rate, deal size and
opportunities are 80% bands, so they become the P10 and P90 of the plan's range, not its ends: the low and
high are set wider, so one scenario in ten still falls below the band and one in ten above it. "Only compare with my plan"
leaves your numbers as they are and shows the file's number beside each one.

## The second implementation

`scripts/independent-model/model.mjs` follows the same rules with its own random number generator
(sfc32), triangular values by rejection sampling, Poisson counts by Knuth's method, and, for the market,
normal draws by Box-Muller, the normal curve from a series and triangular values by bisection. For plans
with no team limit and the market at 0 it also works out the exact average with no random numbers at all.
`npm run independent` compares the two on 33 plans and what-ifs; the tests require the chance to agree
within 2.5 points and P10, P50 and P90 within 3% of the middle result.

It shares no code with the engine, but one author wrote both from this page, so it would not catch a rule
written down wrongly here. The exact averages and the hand-worked cases are the checks that do not depend
on either simulation.
