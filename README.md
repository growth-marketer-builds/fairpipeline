# FairPipeline

[![Tests](https://github.com/growth-marketer-builds/fairpipeline/actions/workflows/ci.yml/badge.svg)](https://github.com/growth-marketer-builds/fairpipeline/actions/workflows/ci.yml) [![Licence: PolyForm Shield 1.0.0](https://img.shields.io/badge/licence-PolyForm%20Shield%201.0.0-1f3a8a)](LICENSE)

**How likely are you to hit your new bookings target?** FairPipeline puts your plan through a Monte Carlo
simulation: it plays out 4,000 scenarios for your year from your own numbers and counts how many get there.
Then a simulated CFO, CEO and CRO pull the plan apart before the real ones do, and you walk in with a one-page
plan for the board.

| | |
| --- | --- |
| **Who it is for** | CMOs, CROs, CFOs, CEOs and founders who set a new bookings target and have to defend it. |
| **The job** | Turn the plan into odds, show which assumption moves them most, and challenge the plan with your own deals file before the board does. |
| **The proof** | Two separate simulations that tests require to agree, and the headline numbers in this README are checked by tests. |
| **What it does not do** | It shows what your assumptions add up to, not a forecast. It does not read your open pipeline stage by stage, has no seasonality, and treats currency as a label ([known simplifications](#known-simplifications)). |

_The company and deals in the examples are invented, so no real company's plan is shown._

**In 30 seconds, with an example software company:**

1. **The plan.** Orrinvale wants $7.2M of new bookings next year from five channels. Each number gets a
   lowest possible, a likely and a highest possible value, not one guess.
2. **The odds.** A Monte Carlo simulation plays out 4,000 scenarios for next year, each with every number
   picked from its range. 75% of those 4,000 scenarios hit $7.2M, a bad year (P10) brings $6.4M, and the middle year
   passes the target in November.
3. **The challenge.** The CFO reads Orrinvale's own deals file: "You plan 80 days to close Partners deals.
   Your won deals took 115 days in the middle." One click runs the plan at 115 days and shows the chance
   before and after. Replace every assumption the deals file contradicts (Partners' cycle, the Events
   win rate and new opportunities a month in four channels) and the plan reads 18%, not 75%.

![The board room for Orrinvale. The CFO's first challenge, marked From your numbers, reads: You plan 80 days to close Partners deals. Your won deals took 115 days in the middle. Below it, the check against the file and the button Use your history: 115 days, which runs the plan again and shows the chance before and after](docs/images/board-room.png)

**[Try the live demo](https://growth-marketer-builds.github.io/fairpipeline/)**. No sign-up, and nothing
you type leaves your browser unless you choose to use your own Anthropic key for the board room.

**Why Monte Carlo, and why 4,000.** A plan with one number per line gives one answer, and it hides how easily
you could miss. In a real year, win rates, deal sizes and sales cycles all move at once. So FairPipeline picks
a value for each one from your range (more often near the likely one), adds up what lands month by month, and
does that 4,000 times. Your chance is the share of those scenarios that hit the target.

That is a Monte Carlo simulation. It was [first conceived at Los Alamos in
1946](https://www.lanl.gov/media/publications/actinide-research-quarterly/1123-hitting-the-jackpot-the-birth-of-the-monte-carlo-method),
[global banking rules](https://www.bis.org/committees/bcbs/basel-framework/standard/mar/33/inforce/2023-01-01/published/2020-06-05)
allow it for measuring a bank's market risk, and the US Government Accountability Office covers it in [its guide to
costing government programs](https://gaoinnovations.gov/cost-guide/conducting-a-cost-risk-and-uncertainty-analysis.html).
FairPipeline points it at the number you take to your board. It stops at 4,000 because more would barely move
the answer: for Orrinvale, 40,000 scenarios read 74% where 4,000 read 75%. And 4,000 stays quick on a phone.

![FairPipeline's cover: the headline, four features (the odds not one number, your plan against your history, a board room that shows its working, one page for the meeting) and the real tool stepping through an example company: the 75% chance of hitting its target with a bad year, the middle and a good year, a bar chart of the 4,000 Monte Carlo scenarios behind it, its channels, when the money lands, what moves the odds most, two what-ifs, a board room challenge and the board page. Along the bottom, the CRMs it reads deals from and what it shows](docs/images/showcase.gif)

- **The odds, not one number.** Give each channel a lowest possible, likely and highest possible value.
  The simulation gives each scenario one shared market mood, so a bad year hits every channel at once, and
  shows the chance of hitting the target, a bad year (P10), the middle (P50), a good year (P90) and when
  the money lands.
- **The assumption that matters most.** Each input is held at the P10 of its range, then its P90, and
  the longest bars are the ones to check before anyone else does. What-ifs stack: budget cut, best
  channel dries up, two more reps, slower deals, smaller deals, a price rise, or your own.
- **A board room that has to show its working.** The CFO, the CEO, the CRO, a sceptical investor
  and a buyer challenge the plan from your own numbers and your deals file, and every challenge carries
  the change it implies, such as "Use your history: 115 days", with the chance before and after.
- **One page for the meeting.** A commit number (80% of the 4,000 scenarios reach it), the target and a stretch, the
  decision you need, and the questions to expect. Print it or save it as a PDF.

**P10, P50 and P90 in plain words.** Sort the 4,000 yearly totals from worst to best. P10 is a bad year:
1 scenario in 10 comes in lower than this. P50 is the middle: half are lower and half are higher.
P90 is a good year: only 1 scenario in 10 comes in higher.

Built in TypeScript with no framework (esbuild, Vitest, Playwright and axe). The board room can use Claude
for sharper challenges, and the code decides which of its numbers can be shown.

FairPipeline shows what your own assumptions add up to. It is not a forecast of what will happen, and its
odds are only as good as the ranges you give it. It plans new business: renewals and expansion are not
counted.

It is free to use and change under the [PolyForm Shield License](LICENSE), which only rules out building a
competing product with it.

**On this page:** [What is different](#what-is-different) · [Who it is for](#who-it-is-for) · [Try it](#try-it) · [The board room](#the-board-room) · [How it works](#how-it-works) · [Known simplifications](#known-simplifications) · [Tests](#tests) · [Privacy](#privacy)

## What is different

Most revenue forecasting tools sit inside a paid CRM, and the free simulators I found explain little of what
their odds mean. FairPipeline is built for the person who has to stand behind the number:

- **Every number says what it means.** The chance is the share of 4,000 scenarios that hit the target,
  and P10, P50 and P90 are spelled out as a bad year, the middle and a good year.
- **It names the assumption that matters most.** Each input is moved from the low end of its range to the
  high end, and the ones that swing the odds most are listed first, so you know which number to defend.
- **Your own history argues back.** Load a deals export and the board room points to where your plan and
  your past disagree, such as days to close, then runs the plan again on your history with one click.
- **The AI has to show its working.** When Claude writes the board room's challenges, the code checks every
  number it quotes against your plan, and only a number that matches gets a tick.
- **Free, with no sign-up.** It runs in your browser, and your plan stays there unless you use your own Anthropic key.

## Who it is for

Anyone who plans next year's pipeline in a spreadsheet and gets asked "how sure are you?". It plans the
pipeline you already have channels for.

| Your seat | What you walk in with |
| --- | --- |
| **CMO** | The channel number that moves your odds most, so you know which one to defend |
| **CRO** | Whether your reps can work the opportunities, and what two more reps or a slower cycle do to the odds |
| **CFO** | A commit number that 80% of scenarios reach, and the spend behind every won deal |
| **CEO or founder** | One page with the target, the commit, the stretch and the questions to expect |
| **Investor or board member** | What the odds become when the company's own deals history replaces the plan |

It is not a lead generation tool, an account-based marketing tool or an outreach CRM. It does not find
contacts, send anything or connect to your CRM; you export a file and it reads that file in your browser.

## Try it

1. **Start.** Open the example company, type your own numbers into five common channels, or start from a
   CRM export.
2. **Channels.** Lowest possible, likely and highest possible for each input; your sales team (reps, the opportunities one rep can
   work a month, the months a new rep takes to ramp, and if you like what a rep costs and your gross
   margin); and the market (how much a bad year moves every channel together, and how many wins a price
   rise costs).
3. **Odds.** The chance of hitting the target, P10, P50 and P90, what each channel returns (with payback
   when you give a margin), when the money lands as a running total against the target, how the scenarios
   spread around the target, and what moves the odds most. If the team cannot work the
   opportunities in more than a quarter of months, it says so first.
4. **What-if.** Six ready-made what-ifs and your own. Each shows the chance and the middle result before
   and after, and they stack.
5. **Board room.** Five personas, each with challenges tied to your numbers, plus a sceptical CFO read:
   the riskiest assumptions, your plan against your own history, the channel to fix first, and three
   questions the board will ask with answers.
6. **Board page.** The one-page summary to print.

Save the plan as a JSON file at any point and open it again later. Nothing is kept on a server.

![The same odds on a phone: the chance of hitting $7.2M, with a bad year, the middle and a good year stacked underneath](docs/images/screenshot-phone.png)

## The board room

AI personas tend to flatter, and they make numbers up. Here each line is held to what the code can check:

| Label | What it means |
| --- | --- |
| From your numbers | Written by the page from your plan, so its numbers are yours by design |
| AI's view, with a ticked number | Written by the AI. When the check passes, the line names what was checked (the channel and input, or the result), and quotes the checked number as that kind of figure, that number alone is marked "✓ matches your plan". The tick sits on the number, not the sentence |
| Opinion | Nothing the code could check. Weigh it yourself |

The check reads every number the AI quotes, in digits or in words, and ticks it only when it matches the
same figure in your plan. A number about something the plan does not have gets the line dropped. The tick
covers that number, not the words around it, and a chance must be a chance of hitting the target, so "a 75%
chance of missing" loses it. The check uses lists of known words, so a fresh wording can still slip past; the
rules are in [docs/method.md](docs/method.md#the-board-room) and the counts in [docs/results.md](docs/results.md).

Without a key, the challenges are written by the page from your numbers. With your own Anthropic key,
Claude writes sharper ones and every line goes through the same checks. You can answer back to any
challenge; the reply is checked the same way.

Your key is held in memory for this visit and goes only to Anthropic. Tick "Remember my key on this device" to
keep it in this browser's storage; "Forget my key" removes it. The default model is Claude Opus 5.5, and
Claude Haiku 5.5 is there as a cheaper option.

## CSV import

The import matches column headers by name, using the names that HubSpot, Salesforce, Pipedrive and Close
exports use, and spreadsheets with similar columns. It has been tested on example files written to match those exports, not on real
exports from those tools. It copes with messy files: currency signs, thousands written as `4,500` or `4.500`, `12k` and
`1.2M`, amounts in brackets, day-first or month-first dates, Excel date numbers, blank rows and rows with
gaps. Each source maps to a channel on the confirm screen. A total contract value or ARR column is
marked "Please check", because the target counts first-year value only, and the screen says how many deals
are still open: they count toward opportunities a month, not win rates. A file cannot set the target or the
team, so after an import the Channels step offers last year's won bookings from the file as a starting
target. The example deals file for Orrinvale is in
[`examples/orrinvale-deals-2026.csv`](examples/orrinvale-deals-2026.csv), and the demo can open it for
you.

## How it works

[The guide](docs/guide.md) walks through a plan from the first range to the board page, and
[the results](docs/results.md) show the hand-worked plans and the second implementation side by side.
The rules are in [docs/method.md](docs/method.md): how the Monte Carlo simulation picks values, when deals land, the team
limit, deals already in progress, how the what-ifs change the plan, how the board room checks each line,
and how a CSV becomes ranges. The research behind the design is in [docs/research.md](docs/research.md).

## Known simplifications

These are choices the model makes to stay simple. Each one can make the odds look better or worse than real
life, so know them before you rely on the number. The rules are in [docs/method.md](docs/method.md).

- Opportunities your team cannot work are lost; there is no backlog that carries into the next month.
- Deals already open when the period starts use the plan's steady-state values, not the open deals in your file. They are counted at the first month's lead level, so with growth on, a channel with a slower cycle can read a little higher than it should (under half a point in our tests).
- Each simulated year draws one value per input, so a win rate or deal size holds for the whole year.
- There is one market factor, and it moves win rate, lead to opportunity, deal size and days to close together.
- Currency is a label only. Nothing is converted, and a file with mixed currencies is not flagged.
- CSV headers are matched by name and tested on example files written to match them, not on real exports.
- There is no seasonality: a month is not busier or slower because of the time of year.
- Dates written like "5th Jan 2026" are skipped, and the import says why and shows formats that work.

## What I decided, and why

- **Ranges, not one number.** A plan with one number per input has one answer and no odds. Three numbers
  per input are quick to fill in, and the spread between them is the honest part of the plan.
- **One market mood per scenario.** A bad year rarely hits one channel alone, so every channel shares one draw
  per scenario. Without it the channels would cancel each other out and the odds would look safer than they
  are.
- **The board room has to show its working.** AI personas flatter and make numbers up, so the numbers in
  a challenge are read back and checked against your plan, and a line that quotes a number the plan does
  not have is dropped and listed. The wording around the numbers is not checked. Without a key, the page writes the challenges itself from your numbers.
- **Your own history beats a benchmark.** Industry averages are not your buyers. When you bring a deals
  file, the challenges compare the plan with it, and each one offers the change it implies.
- **Private by default.** No server, no account, no tracking. The plan lives in your browser and in the
  file you save.

## Tests

```bash
npm install
npm test               # engine, import and board room tests
npm run independent    # the engine next to a second implementation
npm run lint           # type check and the house style
npm run check:demo     # the demo in a real browser (needs Playwright with Chromium; takes a few minutes)
```

- **Hand-worked plans.** A one-channel plan with no randomness whose totals are worked out on paper
  ($550,000 from a standing start, $600,000 with deals in progress, a team limit working 75% of
  opportunities), each what-if on that plan, and targets that are always or never hit.
- **A second implementation.** A second simulator in plain JavaScript, written from the method page
  without importing the engine, with different ways of drawing random numbers, and an exact average for
  plans with no team limit. It covers 33 plans and what-ifs, including the market and price loss, and the
  tests require the two to agree within 2.5 points on the chance, and on P10, P50 and P90 within 3% of the
  middle result (P50). The same
  author wrote both, so it catches coding and sampling mistakes, not a rule written down wrongly in the
  method; the exact averages and hand-worked cases cover that.
- **CSV reading.** Column names from HubSpot, Salesforce, Pipedrive and Close, a home-made sheet, messy
  amounts and dates, a messy Salesforce-style file end to end, and the example file read with no rows
  skipped and all five sources found. A seeded test builds 120 invented sources with known win rates and
  checks the file's reading has no lean either way.
- **The number check and the board room.** Every built-in challenge passes, a stand-in AI reply with a
  number that is not in the plan has that line dropped, a true number borrowed for a measure or channel the line does not
  name is not marked (one borrowed in other words can still pass), lines the reviewers in each round wrote by hand are tests (a false line loses the tick when the words touching
  its number are not ones the check knows or make it another kind of figure, and keeps it on the number
  alone when the false words sit further away; honest lines keep it; the counts are in
  [docs/results.md](docs/results.md)), numbers in words are read, and every fix runs. The number-check and CSV cases are the cases the rules
  were written against, so they show the rules do what they say, not how often a new AI line slips past.
- **The demo.** `npm run check:demo` walks every step at desktop, laptop and phone sizes in light and dark,
  imports the example file and a messy export, tries the fixes and the AI board room against a stand-in
  reply, and runs axe on every step. It fails on console errors, outside calls, sideways scrolling or any
  axe violation. CI runs it on every push.

These tests check that the sums follow the stated rules. They say nothing about whether a plan's ranges
are right; only your own history can do that.

## Accessibility and reading settings

Checked with axe (its WCAG 2.2 A and AA rules) on every step at desktop, laptop and phone sizes in light and
dark, with no violations found. That is an automated check, not a manual audit with assistive technology,
which has not been done yet. Larger text, a dark background, an easy-reading font and calm
colours are one click away and remembered on this device. Every chart has a plain-words summary for screen
readers, the month chart has a table view, and what moves the odds is a list with the numbers written
out. Nothing moves on its own.

## Run it locally

```bash
npm install
npm run demo        # builds the page and serves it at http://localhost:4173
```

## Project files

| Path | What it holds |
| --- | --- |
| `src/engine/` | The simulation, what-ifs, what moves the odds, plan files and number formats |
| `src/csv/` | Reading CSV files and turning deals into ranges |
| `src/board/` | The board room: facts, the number check, evidence checks, fixes, built-in challenges and the AI call |
| `src/samples/` | Orrinvale, the example company (invented, so no real firm is shown), and its example deals |
| `site/` | The demo page |
| `scripts/independent-model/` | The independent second model and its cases |
| `tests/` | The tests |
| `docs/` | The guide, the method, the results, the research and the pictures |

Every company and deal in the examples is invented, so no real company's plan is shown.

## How it was built

Built with [Claude Code](https://claude.com/claude-code) in December 2026. I set the problem, the method
and the bar for every claim, and reviewed each change; Claude Code wrote most of the code and first drafts.
AI reviewers playing a CFO, a CRO, a senior engineer and a sceptic read every round, and I fixed what they
raised. Those reviews ran inside this project, so they are not an independent audit. No finance
professional has reviewed the method yet.

## Privacy

The demo runs entirely in your browser. There is no server, no account, no analytics and no tracking. The
page's content security policy stops it loading anything from anywhere else, and lets it connect only to
Anthropic, only when you use your own key in the board room. Your plan is kept only in the file you save;
the browser remembers your reading settings and, if you tick the box, your key.

## Disclaimer

FairPipeline is a planning aid, not financial advice. It shows what your assumptions add up to; it does not
predict what will happen, and no finance professional has reviewed the method yet. Check any number
before you commit to it. The software is provided as is, without warranty, under the PolyForm Shield
License 1.0.0.

## Roadmap

1. **A finance review of the method** by someone who builds revenue plans for a living, with the findings
   published here.
2. **Open deals from the file as the pipeline in progress,** instead of the plan's averages.
3. **Renewals and expansion,** so a plan can cover the whole of next year's revenue, not only new business.
4. **Quarter view and a CRM refresh:** read a new export each month and show the plan against what landed.
5. **Multi-year plans** with hiring over time.

## Licence

FairPipeline is source-available. It is free to use, change and share under the
[PolyForm Shield License 1.0.0](LICENSE), which only rules out using it to build a competing product. See
[NOTICE](NOTICE) and [CONTRIBUTING.md](CONTRIBUTING.md).
