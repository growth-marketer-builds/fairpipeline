# Contributing

Thank you for helping. The most useful contributions are CRM exports FairPipeline reads wrongly (with the
private parts made up), plans where a number looks wrong, and challenges in the board room that miss
what a real board would ask.

## Reporting a problem

Open a discussion with the plan file (save it from the page), what you expected and what you saw. For an
import problem, send the header row and a few rows with made-up company names and amounts.

## Changing the engine

1. Write down the rule in `docs/method.md` first.
2. Add a test in `tests/` worked by hand where you can.
3. Make the same change in `scripts/independent-model/model.mjs` without copying code from the engine,
   and run `npm run independent`. The two must still agree.
4. Run `npm test` and `npm run lint`.
5. Run `npm run check:demo` if you changed the demo page. It needs Playwright with Chromium.

## Changing the board room

Every challenge must point at one number and pass a check before it is shown. A new kind of challenge
needs a new kind of check in `src/board/evidence.ts`, and a test that shows it dropping a line with a
made-up number.

## House style

Plain, warm and specific. No em dashes, no hype words, and never call a plan a forecast or say how
accurate it is: FairPipeline shows what the visitor's own assumptions add up to. `npm run lint` checks
the words.

## Before you push

Run `npm run scan`. It blocks keys, tokens, personal emails and phone numbers. Never put real company
names or real people in a sample, a test or an example file, and never put contact details or anyone's
private information anywhere. The one place real names appear is `docs/research.md`, which cites public
pages and projects by name so readers can check them.

## Licence of contributions

FairPipeline is released under the PolyForm Shield License 1.0.0, and contributions come in under the
same licence. Sign off each commit (`git commit -s`) to confirm you wrote the change and have the right
to give it, as set out in the Developer Certificate of Origin (https://developercertificate.org).
