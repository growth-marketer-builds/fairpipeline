# FairPipeline

See the odds of hitting your revenue target, find the assumption that matters most, and take a one-page
plan to the board.

**[Try the live demo](https://growth-marketer-builds.github.io/fairpipeline/)**. No sign-up, and nothing
you type leaves your browser unless you choose to use your own Anthropic key for the board room.

![The odds step for Orrinvale, a made-up software company: a 60% chance of hitting a $7.2M target, a bad year of $6.46M, a middle of $7.39M and a good year of $8.44M, with a bar chart of revenue landing by month underneath](docs/images/screenshot-desktop.png)

- **Ranges, not one number.** Every channel gets a low, a likely and a high value for spend, leads, lead
  to opportunity, win rate, deal size and days to close. FairPipeline runs the plan 4,000 times and shows
  the chance of hitting the target, a bad year (P10), the middle (P50) and a good year (P90).
- **When the money lands.** Days to close push revenue into later months, so a plan that only "hits" with
  deals signed next year shows it.
- **What moves the odds most.** Each input is held at its low end, then its high end, and the plan runs
  again. The longest bars are the assumptions worth checking before anyone else does.
- **What-ifs that stack.** Budget cut 20%, best channel dries up for a quarter, two more reps, a sales cycle
  30 days longer, deal size down 15%, price up 10%, or your own. Pick several to see them together.
- **A board room that has to show its working.** The CFO, the CEO, the Head of Sales, a sceptical investor
  and a buyer challenge the plan. Every challenge points at one number in your plan, and the page checks it
  by recomputing it, comparing it with your own CRM history or running the what-if again. Anything it
  cannot check is greyed out and labelled "Opinion". "Try the fix" changes the assumption the challenge
  targets and shows your chance before and after.
- **Your own history.** Read a deals export from HubSpot, Salesforce, Pipedrive, Close or a spreadsheet.
  A confirm screen shows how each column and date was read before anything changes. Fill the plan from
  what really closed, or just compare.
- **One page for the meeting.** Your plan next to the two what-ifs that hurt it most, the month-by-month
  landing, what moves the odds and the questions to expect. Print it or save it as a PDF.

FairPipeline shows what your own assumptions add up to. It is not a forecast of what will happen, and its
odds are only as good as the ranges you give it.

## Who it is for

Marketing leads, founders and revenue teams who plan next year's pipeline in a spreadsheet and get asked
"how sure are you?". It plans the pipeline you already have channels for.

It is not a lead generation tool, an account-based marketing tool or an outreach CRM. It does not find
contacts, send anything or connect to your CRM; you export a file and it reads that file in your browser.

## Try it

1. **Start.** Open the example company, type your own numbers into five common channels, or start from a
   CRM export.
2. **Channels.** Low, likely and high for each input, plus your sales team: reps, the opportunities one
   rep can work a month, and the months a new rep takes to ramp. Deals the team cannot work are lost.
3. **Odds.** The chance of hitting the target, P10, P50 and P90, when the money lands, how the runs spread
   around the target, and what moves the odds most.
4. **What-if.** Six ready-made what-ifs and your own. Each shows the chance before and after.
5. **Board room.** Five personas, each with challenges tied to your numbers, plus a sceptical CFO read:
   the riskiest assumptions, your plan against your own history, the channel to fix first, and three
   questions the board will ask with answers.
6. **Board page.** The one-page summary to print.

Save the plan as a JSON file at any point and open it again later. Nothing is kept on a server.

![The same odds on a phone: 60% chance of hitting $7.2M, with a bad year, the middle and a good year stacked underneath](docs/images/screenshot-phone.png)

## The board room

Personas built from an AI model tend to flatter. These are bound to evidence instead:

![The board room for Orrinvale. The CFO's first challenge reads: You plan a 28% win rate for Events, but your own file shows 19% across 177 closed deals. It is marked Checked, with the check beside it, and Try the fix shows the chance going from 60% to 20%](docs/images/board-room.png)

| Check | What the page does |
| --- | --- |
| An input | Confirms the plan really has that number for that channel |
| History | Confirms your CRM file shows that win rate, deal size or cycle length |
| A what-if | Runs the what-if again and confirms the chance |
| A result | Confirms the chance, P10, P50, P90, spend, wins or months over team capacity |
| A driver | Confirms the input is in the top three of what moves the odds |

Without a key, the challenges are written by the page from your numbers, and all of them are checked.
With your own Anthropic key, Claude writes sharper ones and every line goes through the same checks. A
line that quotes a number that is not in your plan is dropped and listed under "Lines we dropped", so a
made-up figure never reaches the page. You can answer back to any challenge; the reply is checked the same
way.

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
npm test               # 152 tests
npm run independent    # the engine next to an independent second model
npm run lint           # type check and the house style
npm run check:demo     # the demo in a real browser (needs Playwright with Chromium)
```

- **Hand-worked plans.** A one-channel plan with no randomness whose totals are worked out on paper
  ($550,000 from a standing start, $600,000 with deals in progress, a team limit working 75% of
  opportunities), each what-if on that plan, and targets that are always or never hit.
- **An independent model.** A second simulator in plain JavaScript, written from the method page without
  importing the engine, with its own random numbers and an exact average for plans with no team limit. It
  covers 24 plans and what-ifs, and the tests require the two to agree within 2.5 points on the chance and
  within 3% on P10, P50 and P90.
- **CSV reading.** Column names from HubSpot, Salesforce, Pipedrive and Close, a home-made sheet, messy
  amounts and dates, a messy Salesforce-style file end to end, and the example file read with no rows
  skipped and all five sources found.
- **The number check and the board room.** Every built-in challenge is checked, a stand-in AI reply with a
  made-up number has that line dropped, an opinion is greyed out, and every fix runs.
- **The demo.** `npm run check:demo` walks every step at desktop, laptop and phone sizes in light and dark,
  imports the example file and a messy export, tries the fixes and the AI board room against a stand-in
  reply, and runs axe for WCAG 2.2 AA. It fails on console errors, outside calls or sideways scrolling.

These tests check that the sums follow the stated rules. They say nothing about whether a plan's ranges
are right; only your own history can do that.

## Accessibility and reading settings

WCAG 2.2 AA, checked with axe on every step. Larger text, a dark background, an easy-reading font and calm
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

## Licence

FairPipeline is free to use under the [PolyForm Shield License 1.0.0](LICENSE). See
[NOTICE](NOTICE) and [CONTRIBUTING.md](CONTRIBUTING.md).
