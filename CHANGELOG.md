# Changelog

There are no tagged releases yet. Everything below is unreleased.

## Unreleased

- The Monte Carlo simulation behind the odds is named and explained on the start page, the odds step, the board
  page and the README, with the reason for using it.
- Fixes from the final review: deals already in progress are worked by the same share of the team as a steady
  month, so a longer sales cycle no longer raises the total of a short team (with growth on, a small effect under half a point can remain); the board room leaves out a line that repeats a number
  another seat already checked, and says how many; the board page prints on one A4 or Letter page; a plan with
  no spend says so instead of showing $0 per deal; a 150,000-row deals file reads in about a second; a file that
  is not a CSV gets a plain message; AI errors read as one plain sentence; the currency note is visible; and
  counts read "1 month", not "1 months".
- The CFO now also checks new opportunities a month against your deals file, and offers fewer leads as the fix. On the Orrinvale example, every number set to its history reads 18%, not 75%.
- Contributions now come in under the project licence with a sign-off.
- Deals files can say won and lost in German, Spanish, French, Portuguese, Italian or Dutch.
- Billions are written $1B everywhere, the board room included, and read back by the number check.
- The simulation engine: ranges for every input, a Monte Carlo simulation of 4,000 scenarios per plan, the chance of hitting the
  target, P10, P50 and P90, the team limit, deals already in progress, and what-ifs that stack.
- A second, independent implementation of the simulation, and tests that require the two to agree.
- One shared market mood per scenario, so a bad year hits every channel at once.
- CSV import for deals files, with a confirm screen, and a plan-against-history check in the board room.
- The board room: five personas and a sceptical CFO read, with every number in a line checked against the
  plan, and a tick on the checked number only.
- The one-page board page, with commit, target and stretch numbers.
- A demo site that runs in the browser, with reading settings, charts with plain-words summaries, and a
  browser check that runs axe on every step.
- A guide, a method page, a results page and a research page.
- Fixes from a pre-launch review: the board page leaves "What are you doing about it?" for you to write,
  the Head of Sales line follows the share of months over capacity, "Leads" is no longer read as ads,
  import messages say what was skipped and why, exact duplicate rows are flagged, an invalid target clears
  the result, low and high are described as the lowest and highest you think possible, and the README lists
  its known simplifications.
