# Research notes

Short desk research, done before building, on how marketing and revenue leads plan pipeline today and
what goes wrong. Sources are public pages; quotes are short. Nothing here is a claim about how well
FairPipeline works.

## What people complain about

### Spreadsheets

- **One number, no odds.** A plan in a spreadsheet gives a single revenue figure. Boards and finance
  teams then ask "how sure are you?", and the honest answer lives in the planner's head. Recast puts
  it plainly for marketing forecasts: a point estimate creates "a false sense of precision", and a
  midpoint can hide a range wide enough to change the decision.
  ([Recast](https://getrecast.com/why-you-should-use-forecast-ranges-in-media-mix-modeling-not-single-point-predictions))
- **Stage odds that nobody checks.** Practitioners on r/RevOps describe CRM stage probabilities as
  "fiction": the default percentages are rarely compared with what really closed. (From a vendor's
  summary of Reddit threads, a secondary source: see below.)
- **Coverage rules of thumb.** Teams are asked for "3:1 pipeline" whatever their win rate or sales
  cycle, which pushes people to pad the pipeline rather than plan it.
  ([Forrester](https://www.forrester.com/blogs/the-elephant-in-the-pipeline))
- **Timing is left out.** Most simple templates multiply leads by rates and stop. They do not say
  which month the money lands, so a plan can "hit" a yearly number with deals that close next year.

### Paid forecasting tools

Three of the four points below, and the stage-odds point above, come from one secondary source: a
forecasting vendor's summary of Reddit threads
([coffee.ai](https://www.coffee.ai/articles/pipeline-forecasting-ai-reviews-reddit)). We did not trace
each thread, so read them as leads, not as counted evidence.

- **Cost and fit.** The most repeated complaint about the big revenue platforms on Reddit is price,
  especially for mid-sized teams, and that they mainly serve sales managers calling a quarter, not a
  marketer planning next year's budget.
- **Bad CRM data in, bad forecast out.** Teams who bought a forecasting tool still got poor forecasts
  because the CRM data under it stayed wrong.
- **Setup and mapping.** Capterra reviewers of smaller forecasting tools mention set-up "trial and
  error", limited mapping to custom fields, and the struggle of "having our Sales team keep it
  updated". ([Capterra reviews of one forecasting tool](https://www.capterra.com/p/186616/QuarterOne/reviews/))
- **Quarter-end swings.** Forecasts move late because buyers go quiet and procurement steps show up
  late.

## Open source and free options found

| Project | What it is | What it does not cover for a marketing lead |
| --- | --- | --- |
| RevEngine ([GitHub](https://github.com/cabyz/RevEngine)) | A Streamlit app that models the whole customer journey with Monte Carlo runs, MIT licence | Needs Python or a hosted app; broad unit-economics model rather than a channel plan with ranges and a board page |
| b2b-revenue-forecasting ([PyPI](https://pypi.org/project/b2b-revenue-forecasting/0.32.0/)) | A Python library for quota cascades and pipeline coverage checks, MIT licence | For analysts in Python; no simulation, no screens |
| Spreadsheet templates from CRM vendors | Free sheets that multiply leads by rates | One number, no ranges, no timing, no odds |

We found no free, in-browser tool that lets a marketer put low, likely and high values per channel,
see the chance of hitting a target, see when the money lands, and test what-ifs in one place.

## What this means for FairPipeline

1. **Ranges, not single numbers.** Every input takes low, likely and high, and the answer is a chance
   ("64% chance of hitting $4.8M") plus a range (P10, P50, P90).
2. **Show the month the money lands.** Sales cycle length is an input per channel, and the chart shows
   revenue by month, so a long cycle visibly pushes money out of the period.
3. **Check the plan against history.** A CRM export (HubSpot, Salesforce, Pipedrive, Close) can fill
   win rates, deal sizes and cycle lengths from what really happened, and the sceptical CFO read
   compares the plan with that history.
4. **Name the assumption that matters.** A "what moves the odds most" list points at the one or two
   inputs worth checking, instead of asking people to defend all of them.
5. **No set-up, no sign-up, nothing to keep updated.** Everything runs in the browser and a plan is a
   file you keep.
6. **Plain words.** No stats terms without a plain line beside them; P10 and P90 are explained where
   they appear.
