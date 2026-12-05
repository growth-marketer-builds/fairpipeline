# FairPipeline

See the odds of hitting your new bookings target, find the assumption that matters most, and take a
one-page plan to the board.

Built in TypeScript with no framework (esbuild, Vitest, Playwright and axe), with an optional board room
where Claude writes challenges and the code decides which of its numbers can be shown.

**[Try the live demo](https://growth-marketer-builds.github.io/fairpipeline/)**. No sign-up, and nothing
you type leaves your browser unless you choose to use your own Anthropic key for the board room.

![The odds step for Orrinvale, a made-up software company: a 68% chance of hitting a $7.2M new bookings target, a bad year of $6.17M, a middle of $7.86M and a good year of $9.89M, then a table of what each channel returns: new bookings, spend, won deals, spend per won deal and bookings per $1 spent](docs/images/screenshot-desktop.png)

- **Ranges, not one number.** Every channel gets a low, a likely and a high value for spend, leads, lead
  to opportunity, win rate, deal size and days to close. FairPipeline runs the plan 4,000 times and shows
  the chance of hitting the target, a bad year (P10), the middle (P50) and a good year (P90).
- **A bad year hits every channel.** One shared market draw per run moves win rates, deal sizes and cycle
  lengths in every channel together, so five channels do not quietly cancel each other out.
- **When the money lands.** Days to close push deals into later months, so a plan that only "hits" with
  deals signed next year shows it.
- **What each channel returns.** New bookings, spend per won deal (CAC before sales salaries) and new
  bookings per $1 of spend, per channel.
- **What moves the odds most.** Each input is held at the P10 of its range, then its P90, and the plan runs
  again. The longest bars are the assumptions worth checking before anyone else does.
- **What-ifs that stack.** Budget cut 20%, best channel dries up for a quarter, two more reps, a sales cycle
  30 days longer, deal size down 15%, price up 10% (with a price loss you set), or your own.
- **A board room that has to show its working.** The CFO, the CEO, the Head of Sales, a sceptical investor
  and a buyer challenge the plan, and every challenge carries the change it implies, such as "Use your
  history: 115 days", with the chance before and after.
- **Your own history.** Read a deals export from HubSpot, Salesforce, Pipedrive, Close or a spreadsheet.
  A confirm screen shows how each column and date was read before anything changes.
- **One page for the meeting.** A commit number (80% of runs reach it), the target and a stretch, the
  decision you need, what could knock it off course, and the questions to expect. Print it or save it as a
  PDF.

FairPipeline shows what your own assumptions add up to. It is not a forecast of what will happen, and its
odds are only as good as the ranges you give it. It plans new business: renewals and expansion are not
counted.

## Who it is for

Marketing leads, founders and revenue teams who plan next year's pipeline in a spreadsheet and get asked
"how sure are you?". It plans the pipeline you already have channels for.

It is not a lead generation tool, an account-based marketing tool or an outreach CRM. It does not find
contacts, send anything or connect to your CRM; you export a file and it reads that file in your browser.

## Try it

1. **Start.** Open the example company, type your own numbers into five common channels, or start from a
   CRM export.
2. **Channels.** Low, likely and high for each input; your sales team (reps, the opportunities one rep can
   work a month, the months a new rep takes to ramp); and the market (how much a bad year moves every
   channel together, and how many wins a price rise costs).
3. **Odds.** The chance of hitting the target, P10, P50 and P90, what each channel returns, when the money
   lands, how the runs spread around the target, and what moves the odds most. If the team cannot work the
   opportunities in more than a quarter of months, it says so first.
4. **What-if.** Six ready-made what-ifs and your own. Each shows the chance before and after.
5. **Board room.** Five personas, each with challenges tied to your numbers, plus a sceptical CFO read:
   the riskiest assumptions, your plan against your own history, the channel to fix first, and three
   questions the board will ask with answers.
6. **Board page.** The one-page summary to print.

Save the plan as a JSON file at any point and open it again later. Nothing is kept on a server.

![The same odds on a phone: 68% chance of hitting $7.2M, with a bad year, the middle and a good year stacked underneath](docs/images/screenshot-phone.png)

## The board room

AI personas tend to flatter, and they make numbers up. Here each line is held to what the code can check:

![The board room for Orrinvale. The CFO's first challenge, marked From your numbers, reads: You plan 80 days to close Partners deals. Your won deals took 115 days in the middle. Below it, checked against the file across 18 won Partners deals, and the button Use your history: 115 days, which moves the chance from 68% to 63%](docs/images/board-room.png)

| Label | What it means |
| --- | --- |
| From your numbers | Written by the page from your plan, so its numbers are yours by design |
| Number checked | Written by the AI. The check passed, the line names what was checked (the channel and input, or the result), and it quotes the checked number. The rest of the sentence is the AI's view |
| Opinion | Nothing the code could check. Weigh it yourself |

The check reads numbers in digits and in words ("sixty-five percent", "two million", "double", "a third",
"a fifth", "2x", "a dozen"), and each must match a number in your plan about the same thing the line talks
about. A number written some other way can slip past it, so the tag vouches for the numbers it read. "Paid search wins 60% of
deals" cannot borrow the 60% chance of hitting the target, and a number about something outside the plan
("competitors grow 87% a year") gets the line dropped. Dropped lines are listed under "Lines we dropped".
The checks are in [docs/method.md](docs/method.md#the-board-room).

Without a key, the challenges are written by the page from your numbers. With your own Anthropic key,
Claude writes sharper ones and every line goes through the same checks. You can answer back to any
challenge; the reply is checked the same way.

Your key is held in memory for this visit and goes only to Anthropic. Tick "Remember my key on this device" to
keep it in this browser's storage; "Forget my key" removes it. The default model is Claude Opus 5.5, and
Claude Haiku 5.5 is there as a cheaper option.

## CSV import

The import reads exports from HubSpot, Salesforce, Pipedrive and Close, and spreadsheets with similar
columns. It copes with messy files: currency signs, thousands written as `4,500` or `4.500`, `12k` and
`1.2M`, amounts in brackets, day-first or month-first dates, Excel date numbers, blank rows and rows with
gaps. Each source maps to a channel on the confirm screen. The example deals file for Orrinvale is in
[`examples/orrinvale-deals-2026.csv`](examples/orrinvale-deals-2026.csv), and the demo can open it for
you.

## How it works

The rules are in [docs/method.md](docs/method.md): how a run picks values, when deals land, the team
limit, deals already in progress, how the what-ifs change the plan, how the board room checks each line,
and how a CSV becomes ranges. The research behind the design is in [docs/research.md](docs/research.md).

## Tests

```bash
npm install
npm test               # engine, import and board room tests
npm run independent    # the engine next to a second implementation
npm run lint           # type check and the house style
npm run check:demo     # the demo in a real browser (needs Playwright with Chromium)
```

- **Hand-worked plans.** A one-channel plan with no randomness whose totals are worked out on paper
  ($550,000 from a standing start, $600,000 with deals in progress, a team limit working 75% of
  opportunities), each what-if on that plan, and targets that are always or never hit.
- **A second implementation.** A second simulator in plain JavaScript, written from the method page
  without importing the engine, with different ways of drawing random numbers, and an exact average for
  plans with no team limit. It covers 29 plans and what-ifs, including the market and price loss, and the
  tests require the two to agree within 2.5 points on the chance and within 3% on P10, P50 and P90. The same
  author wrote both, so it catches coding and sampling mistakes, not a rule written down wrongly in the
  method; the exact averages and hand-worked cases cover that.
- **CSV reading.** Column names from HubSpot, Salesforce, Pipedrive and Close, a home-made sheet, messy
  amounts and dates, a messy Salesforce-style file end to end, and the example file read with no rows
  skipped and all five sources found.
- **The number check and the board room.** Every built-in challenge passes, a stand-in AI reply with a
  made-up number has that line dropped, a true number borrowed for a different claim is never marked
  checked, numbers in words are read, and every fix runs.
- **The demo.** `npm run check:demo` walks every step at desktop, laptop and phone sizes in light and dark,
  imports the example file and a messy export, tries the fixes and the AI board room against a stand-in
  reply, and runs axe on every step. It fails on console errors, outside calls, sideways scrolling or any
  axe violation. CI runs it on every push.

These tests check that the sums follow the stated rules. They say nothing about whether a plan's ranges
are right; only your own history can do that.

## Accessibility and reading settings

Built to WCAG 2.2 AA, with no axe violations on any step at desktop, laptop and phone sizes in light and
dark. That is an automated check, not a manual audit with assistive technology, which has not been done
yet. Larger text, a dark background, an easy-reading font and calm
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
| `src/samples/` | Orrinvale, the made-up example company, and its made-up deals |
| `site/` | The demo page |
| `scripts/independent-model/` | The independent second model and its cases |
| `tests/` | The tests |
| `docs/` | The method, the research and the pictures |

Every company and deal in the examples is made up.

## How it was built

Built with [Claude Code](https://claude.com/claude-code) in December 2026. The maintainer set the problem,
the method and the bar for every claim, and reviewed each change; Claude Code wrote most of the code and
first drafts. Reviews by AI agents playing a recruiter, a head of growth, a CRO, a senior engineer and a
sceptic found the gaps fixed since the first version. No finance professional has reviewed the method yet.

## Licence

FairPipeline is source-available, not open source: it is free to use, change and share under the
[PolyForm Shield License 1.0.0](LICENSE), which only rules out using it to build a competing product. See
[NOTICE](NOTICE) and [CONTRIBUTING.md](CONTRIBUTING.md).
