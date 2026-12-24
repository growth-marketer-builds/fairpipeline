# FairPipeline guide

How to get a plan you can defend out of FairPipeline in about half an hour: what to type, how to read the
odds, and what to take into the meeting. The rules behind every number are in [the method](method.md).

## Before you start

You need three things, and a fourth makes it much better:

1. **The target.** New bookings for the period: the first-year value of new deals won. Renewals and
   expansion are not counted.
2. **Your channels.** For each one, a rough monthly spend and lead count, and what share of leads turn
   into opportunities and wins.
3. **Your sales team.** How many reps, how many new opportunities one rep can work a month, and how long a
   new rep takes to ramp.
4. **A deals file (optional).** An export of last year's deals from HubSpot, Salesforce, Pipedrive, Close
   or a spreadsheet. With it, the ranges start from your own history and the board room checks the plan
   against it.

## Filling in the ranges

Each input takes a low, a likely and a high. The low is the lowest value you think is possible and the
high is the highest value you think is possible. They are hard edges: the plan never picks a number
outside them, and it picks most often near the likely value. So do not type a "bad month" and a "good
month" here. If you do, the plan will look more certain than you are. Give the full spread you would not
be shocked to see over the whole period.

- **Start from what happened.** Last year's numbers are the likely value unless something real has
  changed, such as a new channel, a price change or a bigger team.
- **A wide range is honest.** If you do not know a number, say so with a wide range. FairPipeline will
  show whether it matters; most inputs do not.
- **Days to close runs from new lead to signed deal,** not from first meeting. A short figure here makes the odds look better than they are.
- **Growth is optional.** A channel you are scaling can grow its leads a set share each month.
- **Already running** is on by default: deals started before the period still close in it. Turn it off
  for a new company or a new channel.

## Starting from a deals file

1. On the Start step, choose "Start from a CRM export" and pick the file.
2. Check the columns. Anything marked "Please check" is a guess; fix it with the dropdown. A total contract
   value or ARR column is always marked, because the target counts first-year value only.
3. Map each source in the file to a channel, or leave it out.
4. Fill the channel ranges from the file, or keep your own and only compare with it. After a fill, the
   Channels step asks for the two numbers a file cannot give you, the target and the team, and offers last
   year's won bookings as a starting target.

Open deals in the file count toward opportunities a month, not win rates, deal sizes or days to close.

## Reading the odds

- **The chance of hitting the target** is the share of 4,000 scenarios that reach it. Each scenario is one
  way next year could go: every number picked from its range, the bookings added up month by month. Playing
  out thousands of them and counting is a Monte Carlo simulation, and it is there because win rates, deal
  sizes and sales cycles all move at once, which a plan with one number per line can't show. Under the big number,
  the page says how far a fresh set of random draws could move it: under 2 points.
- **A bad year, the middle and a good year** are the P10, P50 and P90 of those scenarios. Line the 4,000
  totals up from worst to best: P10 is the one a tenth of the way up, so 1 scenario in 10 is lower; P50 is
  the middle; P90 is the one nine tenths of the way up, so only 1 scenario in 10 is higher.
- **When the money lands** is a running total. The line is the middle year, the band the bad to good years,
  and the green marker the month the middle year passes the target. Bars underneath show each month on
  its own.
- **What moves the odds most** holds each input at the worse and better end of its range. The longest
  bars are the numbers to check before anyone else does.
  Two notes. The market setting is a big driver of the odds: it is how much a good or bad year moves
  every channel together (0, 0.5 or 0.8, with 0.5 as the default). The 0.5 is a judgement, not a measured
  number, so try the other settings. And spend changes cost only, not bookings, unless a what-if moves it.
- **What each channel returns** gives spend per won deal and bookings per 1 of spend. Add a rep's cost to
  see the cost with the team, and a gross margin to see payback in months.

If the page says your team is the limit, more opportunities arrive than the reps can work in over a
quarter of months, and an opportunity nobody works counts as lost.

## Stress-testing it

The What-if step has six ready-made changes: a 20% budget cut, the best channel drying up for a quarter,
two more reps, a 30-day longer cycle, deals 15% smaller and a 10% price rise. Tick several to stack them, or build
your own. Each shows the chance and the middle result before and after.

## The board room

Five personas push on the plan: the CFO, the CEO, the CRO, a sceptical investor and a buyer.
Every challenge is tied to your numbers and carries a button that runs the change it implies, with the
chance before and after.

- **Without a key,** the page writes the challenges from your numbers. You can answer back, and the page
  checks the numbers in your answer against the plan. The wording is not checked.
- **With your own Anthropic key,** Claude writes sharper challenges and replies, and every line goes
  through the same number check. A line that quotes a number from outside your plan is dropped and listed
  under "Lines we dropped".

The tags say who wrote a line: "From your numbers" was written by the page, "AI's view" by the AI, and
"Opinion" is a line with nothing the code could check. On an AI line, only the number that matches your plan
is marked with a tick and "matches your plan". The tick is for that number, not for the sentence.

## Taking it to the board

The Board page is one sheet:

- **Commit:** the amount 80% of the scenarios reach. A number you can promise.
- **Target:** your number, with its chance, and on your own history when you brought a file.
- **Stretch:** the amount 20% of the scenarios reach.
- **The decision you need,** the riskiest assumptions, the two what-ifs that hurt most, three questions to
  expect with answers, and the assumptions table.

Print it or save it as a PDF from the browser. Save the plan as a file too, so you can open it again next
quarter and see what changed.

## What it will not do

It does not connect to your CRM, send anything, find leads or forecast what will happen. It shows what
your assumptions add up to, and it is only as good as the ranges you give it.
