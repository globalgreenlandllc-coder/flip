# flip (RenoFlip)

Address in. **GO / TIGHT / NO GO** out, with the numbers that back it up.

(The deal math's own name for the third is PASS, as an investor passes on a deal; it is kept with a deal and in the
code under that name. On every screen, in the reasons' first line and in the downloaded file it is shown as NO GO,
since "PASS" on a deal that loses money read as its opposite: `lib/engine/verdict-words.ts`, 2026-12-02.)

The product is called **RenoFlip** (one word, capital R and F; renoflip.app) since 2026-11-27; the repository, the
code, the settings (`FLIP_*`) and this README still say flip. Every word a person reads in the app says RenoFlip. Its
look is the owner's dark orange/ink design of 2026-11-27: colours in `app/globals.css`, the mark in
`components/ui/logo.tsx`, picture credits in `public/brand/CREDITS.md`.

flip is a deal evaluator for people who buy houses, renovate them, and sell
them: contractors, small investors, and the agents and lenders who serve
them. It answers five questions about any listing:

1. **What's the ceiling here?** The top of this neighborhood's market. No
   finish level pushes a house past it.
2. **What does the finished version sell for?** ARV from comps matched on
   sqft, beds, baths, age, lot and condition, adjusted for differences and time.
3. **What does it need?** Condition assessment mapped to a scope of work.
4. **What does that cost?** Rehab low / likely / high, plus a reserve for
   what photos cannot show.
5. **Does the money work?** ARV minus purchase, rehab, holding, financing and
   closing on both ends. Profit, ROI, and the max you can pay.

## Quick start

```bash
npm install                      # also runs prisma generate
npx clerk@latest init --framework next -y   # dev auth keys, no Clerk account needed
npx prisma migrate dev           # local SQLite for saved deals
npm run dev                      # http://localhost:3000
```

Put an Anthropic key in `.env.local` as `ANTHROPIC_API_KEY` for the photo
assessment, and a RentCast key as `RENTCAST_API_KEY` for real sold prices.
Without the second, every result is a demo built on made-up sales, and says
so.

Other commands:

```bash
npm test            # engine, data provider and its budget, listing reader and form, safe fetching, usage limits, photo reading, both API routes
npm run demo        # end-to-end report on synthetic data, in the terminal
npm run backtest    # accuracy harness (synthetic until real CSVs exist)
npm run rentcast:check -- "street, city, ST zip"   # what RentCast says of a real house (spends real requests; see the script)
npm run typecheck && npm run lint
```

### Auth

Sign-in is Clerk. `clerk init` provisions a development instance and writes
`NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` and `CLERK_SECRET_KEY` to `.env.local`;
run `npx clerk@latest auth login` later to claim it into your Clerk account.
Route protection lives in `proxy.ts`: `/app` redirects to sign-in, `/api/v1`
returns a JSON 401.

**RenoFlip's own sign-in and sign-up forms** (2026-12-03, the owner: "the clerk signs is no good, we need to do the
custom ones"). The accounts, the passwords and the codes are still Clerk's; the forms are not. `/sign-in` and
`/sign-up` are one white card on the landing page's dark green (`components/auth/auth-page.tsx`, the owner's choice of
layout) holding RenoFlip's own form (`sign-in-form.tsx`, `sign-up-form.tsx`), which talks to the service through
Clerk's own objects (`useSignIn`, `useSignUp`): no Clerk component is drawn, so none of its look and no badge.
What is not a screen is in `lib/auth/flow.ts`: the steps, where each answer of the service leads, what a field may
hold, and every error said in RenoFlip's words under the field it belongs to, with the way on that fits it.

- Sign in: Continue with Google, or the email and the password; "Email me a code instead"; "Forgot password?" (a code
  by email, then a new password); a second check where the account has one or the device is new to it. A way in the
  account does not have (a password to reset on one made with Google) is said before it is asked for.
- Sign up (the owner's choice): Google, or an email and a password (`PASSWORD_MIN`, the service's own minimum), then
  the six-digit code sent to the address. No phone number, no name. The service's own settings agree since
  2026-12-03 (a phone number not required, a password of 8 or more); were one asked for again, the form says it
  cannot finish and hands over to the plain form's own "finish it" step (`/sign-up/basic/continue`). A reload on the
  code step comes back to the code step.
- Back from Google: `/sign-in/sso-callback` and `/sign-up/sso-callback` (`sso-callback.tsx`, Clerk's own
  `HandleSSOCallback`). Someone with an account never sees them: the service sends them straight on. What that helper
  has no ending for is said by the page: Google cancelled, and the "are you a robot" check waiting for its tick.
- Never left looking busy with nothing going on (the independent review of 2026-12-03): a call that throws still
  frees the form; Google that never opened, or was left with the Back button, frees it too (`google-watch.ts`);
  "signed in already on this browser" goes on to the app; an error that belongs under a field the step does not show
  is said over the form (`placed`); only sentences written here, or the service's own about what was typed, reach
  the page.
- A link of the service's own making (`?__clerk_ticket=`: an invitation, "sign in as this user") goes to its own form.
- The plain form: Clerk's own, kept at `/sign-in/basic` and `/sign-up/basic` (`components/app/auth-shell.tsx`) as the
  way out for anything RenoFlip's forms do not do. Linked only from those states, never from a menu. An address of the
  old form (`/sign-in/factor-one`, a bookmark) opens the new one.
- While the service's script loads, or cannot (`auth-gate.tsx`): the heading and the form's shapes, or a plain message.
- `<div id="clerk-captcha">` in the sign-up form is where the service's "are you a robot" check is drawn when it is on.

### Routes

| Route | What |
|---|---|
| `/` | Landing page: what RenoFlip is, the two ways in, a sample result to play with, the pricing (see "The landing page") |
| `/sign-in`, `/sign-up` | RenoFlip's own forms on Clerk's accounts (see "Auth"); `/sso-callback` under each for the way back from Google, `/basic` for Clerk's own form |
| `/terms`, `/privacy`, `/refunds` | The Terms of Service, Privacy Policy and Refund Policy, public (see "The policy pages") |
| `/pricing` | What RenoFlip costs, on a page of its own: the home page's cards from the same settings, the fold open, the paid terms (see "Search engines") |
| `/sample-property-analysis` | One complete analysis of the made-up sample house, readable without an account (see "Search engines") |
| `/house-flipping-calculator` | A working flip calculator on a visitor's own numbers, no account (see "Search engines": the public tools and guides) |
| `/renovation-cost-estimator` | The price list as a working estimator: a level of work for each part of a house, priced job by job, no account |
| `/guides/maximum-allowable-offer` | A guide: the maximum allowable offer, the 70% rule against itemised costs, a worked example |
| `/methodology` | How a result's numbers are got, and what has not been measured |
| `/robots.txt`, `/sitemap.xml` | What crawlers may read, and the public pages by their canonical addresses (see "Search engines") |
| `/app` | Home: the two ways to bring a house in, the four steps with the person's own progress, their deals, their month (see "Home") |
| `/app/analyze` | Check a house: listing link + photos → verdict, remodel plan, report |
| `/app/deals`, `/app/deals/[id]` | Saved deals per user: cards with search and verdict filters; one deal's result |
| `/app/find` | Deal finder; `?zips=98103,98117` fills in the zip codes (the landing page's box) and searches nothing |
| `/app/quick` | Deal math without photos |
| `/app/numbers` | My numbers: how the person pays for a flip and what buying, holding and selling cost them (see "My numbers") |
| `/app/extension` | The Chrome extension and the bookmark. Not in the menu since 2026-12-08 (the owner: "no need browser button"; a pasted link gives its result without it); the page stays for those who have it |
| `/app/contact` | Contact us: write to RenoFlip from inside the app (each message is a ticket), RenoFlip's address, and the person's own messages with the answers (see "Contact us and tickets") |
| `/app/billing`, `/app/billing/done` | Plan & billing: the plan, the free first analysis, single analyses bought, buying ("Choose how to continue"); the page Stripe's checkout returns to (it grants nothing) |
| `/app/admin/traffic` | Admins only. Who is on the site now, on a map with a pin for each visitor, refreshed every 15 seconds. The sidebar's Admin opens it |
| `/app/admin` | Admins only. The statistics (visitors, sign-ups, use), the second tab of the same switch |
| `/app/admin/money` | Admins only: Users & money. One short page: how many signed up, used RenoFlip and paid; every user with their analyses (which kind, worked or failed), what else they did and what they paid; and whether the money has come (see "Users & money") |
| `/app/admin/signups` | Admins only: Sign-ups. Every account with where it came from, its first analysis, analyses, deals, plan and last visit, sortable; and the funnel (visitors → reached sign-up → signed up → first analysis → saved a deal → paying) by source and by ad campaign, for 7, 30 or 90 days (see "Sign-ups"). The third tab of the same switch |
| `/app/admin/payments`, `/app/admin/plans` | Admins only: Stripe and Square connection and the Selling switch; prices and quotas. The third and fourth tabs of the same switch |
| `/app/admin/support` | Admins only: Messages. Every ticket from Contact us, what waits first, with the AI's summary and draft, the answer box and the ticket's state (see "Contact us and tickets") |
| `/app/admin/sources` | Admins only: Listing sources. Which listing sites besides Estately RenoFlip's own server can read a home's listing from, by its address (see "Listing sources"). The last tab of the same switch |
| `POST /api/v1/analyze` | Listing URL and/or photos → assessment, plan, report |
| `POST /api/v1/evaluate` | Facts + deal terms → report |
| `GET`, `PUT`, `DELETE /api/v1/numbers` | The person's own numbers: read, save, back to typical |
| `POST /api/v1/deals/find`, `/check`, `/compare` | The deal finder: a search, a closer look at a few homes, up to three setups of the same ZIP codes worked out together |
| `PUT /api/v1/deals/setups` | The person's three Find deals setups, saved as the form changes |
| `POST /api/v1/support`, `/support/seen` | A signed-in person's message from Contact us, kept as a ticket; the person has seen their answers |
| `POST /api/v1/billing/checkout`, `/portal`, `GET /status` | Start a Stripe checkout, open Stripe's billing portal, ask whether a payment is recorded |
| `POST /api/billing/stripe-webhook` | Stripe's signed events: the only place access is given or taken away |

Links made before the analysis had its own address (the extension's button, the bookmark, the deal finder) carry
their listing in the query string to `/app`; `/app` forwards any such link to `/app/analyze` with the same query.

### Home

The workspace's start page (`app/app/page.tsx`, 2026-11-30: the owner found the old Overview's flow hard to follow).
Top to bottom:

1. One line of what RenoFlip is. A site without sold prices connected says "check", not "find".
2. For someone with a saved deal, that deal first: "Continue where you left off" (`components/app/mini-deal.tsx`),
   with three of the deal line's numbers (for sale at, offer up to, you make about), where it stands in words, and
   its mark: DEMO on made-up sales, **est.** on real sold prices, "by your resale value" where none were found (a deal
   still waiting for that value shows the price only and says it needs one). They are the analysis' numbers, as the
   Deal table keeps them, with the verdict as it reads today (`lib/deal-scenarios.ts` `verdictsToday`: a deal saved
   before 2026-11-30 under the old rule). No banners: where a demo deal is shown, one small line says what DEMO means;
   the marks stay on each figure.
3. "Start here": the two ways in, side by side (`components/app/home-start.tsx`). ZIP codes open Find deals with them
   filled in (`?zips=`), and nothing is searched until its own button is pressed. A listing link opens Check a house
   and starts the analysis, once: that press is the run (`lib/finder/hand-off.ts`), and the button says so.
4. The four steps a deal goes through (`lib/usage/progress.ts` `pathSteps`): find or bring a house, read the deal
   line, tune the plan (and see it renovated, where AI pictures are set up), save and compare. Each is marked from
   rows the app already keeps (`lib/usage/progress-store.ts`): a search of theirs in Find deals that was answered
   (noted per person when it is, `noteSearched`, whether the answer came from the provider or from what was kept;
   never for an estimate or a search where no zip code could be read; for searches made before that note was kept,
   a lookup of theirs for homes for sale that the provider answered), a finished analysis or Quick numbers run, a
   deal that holds a scenario or a picture made, a saved deal.
   The first step not done is the next one. Someone who has done all four gets them as one short row.
5. Their other deals, best first, up to three (`bestDeals`): real sold prices before demo, on target before the ones
   to check (CHECK THE COMPS, CHECK FIRST) before thin before a loss, then by profit; a deal still waiting for the
   person's resale value last. A demo's made-up profit never outranks a deal on real sold prices.
6. Their month in plain words with a bar (`monthWords`): the numbers the limits enforce, an admin's own included.
7. "To check", a plain list, only when there is something: a saved deal whose verdict (as it reads today) is CHECK
   THE COMPS or CHECK FIRST (saved before 28 November), one still waiting for the person's resale value, one whose
   own scenario comes to CHECK THE COMPS or CHECK FIRST, or one whose scenario changed the work and has not had its
   resale confirmed. A scenario's CHECK FIRST reads by today's rule too (`lib/deals.ts` `scenarioVerdictToday`): it
   stays CHECK FIRST for a resale the person typed above the fully renovated value (said so) or a deal saved before 28
   November; one the old rule gave reads as GO or CHECK THE COMPS. Where the reason cannot be known (a payload that
   does not read, a read that failed), the words give none: "open it to see why".

The scenarios are read in one question (`scenarioFacts`), asked beside the steps': for the deals Home reads (its
list, up to 200), so a deal shown or one "To check" looks at always has its own. Only the payloads that hold a
scenario are parsed, each once, and the database picks three small values out of them (a payload can be about
900,000 characters; none of it is read into the app). A payload that cannot be parsed (a NUL written into it from a
scraped description) is passed over; it no longer takes every other deal's scenario with it.

Opening Home runs nothing: no analysis, no lookup, no call to the app's API. What could not be read is said as
that, never as a zero. The sidebar follows the same order (`components/app/nav.tsx`): Home, Find deals, Check a
house, My deals, then Quick numbers and My numbers, and Admin for an admin. (The Browser button left the menu on
2026-12-08.)

### The admin's maps

**The Traffic map** (`components/admin/world-map.tsx`, its arithmetic in `lib/admin/world-map.ts`) is JobFlex's drawn
world map since 2026-11-30 (the owner: "same map in admin like JobFlex has for traffic stats"), in place of a street
map. The world is drawn in the Natural Earth projection from three files kept with the app in `public/maps`
(countries from Natural Earth, public domain; a finer layer once zoomed in; the US states from us-atlas, Census
outlines): no map service, no key, nothing fetched from anyone else, and only this page loads them.

- **A pin per visitor** at their town (Vercel's reading of the internet address), in the list's stage colours, a
  violet ring for one from an ad, a pulse while they are on the site. Pins and labels keep one size on the screen at
  any zoom and on any width; visitors of one town stand in a ring around it; towns too close together at this zoom
  are one numbered bubble, which zooms to them when pressed. A country and a US state are shaded by their visitors,
  and a state with a visitor lights up red or blue by its 2024 presidential vote (`lib/admin/us-politics.ts`; the
  half-circle button turns that off).
- **It stays where it is put.** It shows everyone when it opens and when the time or the filter changes (also back to
  one it was moved on before), and follows new visitors until the owner moves it (wheel, drag, pinch, a button, a
  bubble, a place chip); after that a refresh adds and removes pins and never moves it, and ◎ shows everyone again.
  A move of the owner's stops any move the page itself was making.
- **A visitor's card.** Pressing a pin or a row of the list opens their card on the map (where they came from, the
  page they are on, how many pages, the device) and brings their town into view once, zoomed in until the nearest
  other town stands apart; their town is never inside a bubble. That is not the owner moving the map: closed, the map
  shows everyone again. A choice the map cannot show (a member's row on Prospects, a visitor without a place, one gone
  on a refresh) opens no card and does not hold the map still.
- **Every string from the data is text** (React's own text and attributes, never markup); a name shows only for
  someone signed in, from the list the page already has.
- **The wheel zooms the map** wherever the pointer is over it (as on JobFlex); a sideways swipe does nothing. On a phone
  one finger moves the map and two zoom it; a pinch that ends with one finger lifted goes on as a drag; a tap that
  wobbles a few pixels is still a tap. The mouse's other buttons are left to the browser.
- **The keyboard:** the pins and bubbles are one tab stop; the arrow keys, Home and End go between them, a pin out of
  view is brought into it, Enter opens a pin or a bubble. Full screen fills the window (the card stays over the map),
  Escape gives the page back.

**The Statistics map** (`components/admin/visit-map.tsx`) is a Leaflet street map on `components/admin/map-kit.ts`:

- **The background by value.** A map is made again only when its background's address or credit changes, not when
  the page is rendered again with an equal object; a map that is made again gets its pins. (With a background on, as
  in production, it once came back empty after a range link: `walk-maps` checks it with the tiles answered by the walk
  itself.)
- **Every string from the data is text.** Places reach a tooltip or a card through an element builder, never as a
  string, which Leaflet would make markup of.
- **The wheel zooms only with ⌘ or Ctrl held** (a trackpad pinch arrives that way by itself); without it the page
  scrolls and the map says how to zoom. On a phone one finger scrolls the page and two move the map.
- **Smooth zooming is on, except under reduced motion.** It was off since PR #9 because leaving the page while a zoom
  was easing threw. `removeMap` marks an eased zoom as finished, clears the wheel's own timer and cancels a pinch in
  flight before the map is removed, and a drag has no glide. Leaving the map up to 260 ms after a +, a double click or
  a Ctrl-wheel zoom was tried in a test harness and by `walk-maps` with no error; that is what is proven.

The Find deals map (`components/finder/deal-map.tsx`) is MapLibre's, not on these rules: it fits to the homes whenever
they change, so a closer look ("Check the hot ones") takes back a map that was dragged. The Statistics map's credit
names Leaflet as a plain link (its default one carries a small flag the owner took for the map's own).

### The look

The green design of 2026-11-27 (the owner's, made outside this repo): deep green `#153D35`, ink `#162E28`, lime
`#E2F5B1`, canvas `#F5F7F6`, lines `#E4E9E6`, and Plus Jakarta Sans, kept with the app in `app/fonts/` (SIL Open
Font License, `app/fonts/OFL.txt`) so nothing is fetched to build or show it. The colours are the theme tokens in
`app/globals.css`, under the names the screens already used (`ink-*`, `brand-*`, `go`, `tight`, `pass`); line icons
are `components/ui/icon.tsx`. The landing and sign-in photos are Unsplash photos (`public/brand/CREDITS.md`). A
result reads the same wherever it is shown (`components/report/result-view.tsx`): the house, its photos (the
person's own uploads; the listing's are shown room by room, see "Room by room"), the decision card with the deal in one
line (see "Deal Studio"), the price to work with, then Renovation budget, Resale & comps, Deal math and Property checks. Every mark (DEMO on made-up sales, est. on an
estimate from real sold prices) and every line saying where a fact came from is where the report had it. Under the title a
bar of the result's parts stays in view while the page scrolls (Deal · Comps · Renovation · Rooms & pictures · Deal math ·
Checks: `components/report/comps-summary.tsx` SectionBar; four of them open the result's own tabs, which stay the one
system), and right under the deal stand the comparable sales its resale rests on (CompsSummary: how many, how near, how
recent, what they sold for, how solid that makes the resale value (the confidence mark: High, Medium or Low, the reason, the range), the three nearest, and a button to the full list; where there are none, that and why).
The way through a result is the design's three steps (2026-12-01): "Your next 3 steps" above the deal card (Check the
deal, Plan the renovation, Review & save), Back / Next at the foot of each tab, and "Review & save your deal" at the
foot of the page (Resale & comps, Test the downside, Property checks, then the scenario bar and its save). The step or
part on screen is kept in the address (#check-the-deal, #plan-the-renovation, #review-and-save, #renovation-budget,
#resale-and-comps, #deal-math, #test-the-downside, #property-checks, #see-the-renovation), replaced rather than pushed
and handed to Next's router, so a reload or a link opens there and a router.refresh() keeps it. Each name is followed
once per page load: a second result on the same page (a new analysis, a new Quick numbers run) opens at its own top.

### The landing page

`app/page.tsx` with `components/landing/` (2026-11-29; live with sign-ups, no longer a beta). Its first screen says
what RenoFlip is: it looks through the homes for sale in your zip codes or checks one house you bring, and tells you
what to offer, what to renovate, how much you put in and what you would make. Then:

- **The first screen's picture today** (2026-12-01, night, `components/landing/hero-art.tsx`): a house at dusk
  (`public/brand/hero-contemporary.webp`, an AI-generated illustration the owner chose; it says "AI illustration" on its
  face) that is part of the screen, not a card: it bleeds to the window's right edge and up under the bar, and fades
  into the page on the left and at the bottom (the masks are in `app/globals.css`, `.hero-art`); under 1,024 pixels it
  is a band across the top of the first screen, never taller than three tenths of the screen, so the orange button
  is on the first screen without scrolling (a phone held sideways has it beside the words). No figure stands on it. The design's before-and-after house, with the
  sample's three figures, is the first tab ("Whole house") of "See the work" (`before-after.tsx`). What follows
  describes the pictures the first screen had before.
- **The picture** (2026-11-30, `hero-house.tsx`, since removed): a made-up house in the first screen, beside the words from 1,024
  pixels up; on a narrower screen a band of it stands over the form (`hero-band.tsx`) and the picture follows the
  form. It is `public/brand/concept-exterior.jpg`, an AI-generated illustration, and says so on the picture; it is
  headed "A sample of what RenoFlip points out". Five spots on it are buttons: each opens a card (placed so it is
  always wholly inside the picture) with a sample reading (made up: RenoFlip did not read it), the work a plan does,
  the planner's reason and the cost. No cost is typed: `lib/engine/sample-house.ts` runs the planner a result runs on
  (`scopePlan` on its advised options) for the sample deal's house at the market-ready level, and a spot whose part
  has no line of its own (the front door) shows the line it is counted in. The costs are the planner's placeholder
  rates, and the caption says so (`SAMPLE_COST_WORDS`, one constant for the price list to replace). As in the kitchen
  comparison, "before" is on the left and "after" comes in from the right; the line moves by its handle or a slider,
  and once the "after" shows, the strip under it gives the sample deal's own line as it stands now (`useSampleNow`).
  The set is marked SAMPLE DATA, a screen reader gets every spot as text, a finger scrolling over the picture leaves
  an open card alone, and nothing moves under `prefers-reduced-motion`. A rule for whoever adds a picture: it is in `public/brand/CREDITS.md` with where it came
  from, it is labelled where it shows, and no number beside it is typed.
- **Two ways in** (`start-box.tsx`): a listing's link (`/app/analyze?link=`) or zip codes (`/app/find?zips=`,
  `lib/finder/start.ts`). Both only fill in a form; nothing is read or searched until the person presses the button
  there. A signed-out visitor signs in first and lands where they were going.
- **A sample result** (`sample-deal.tsx`), marked SAMPLE DATA, reading the way a result reads: For sale at → Offer
  up to → Put in → Sells for about → You make about. Nothing in it is worked out or worded a second way: the figures
  are the result screen's own (`liveNumbers`), the offer is `wholeOffer`, the gap to it `offerGap`, where the deal
  stands with its colour and words `dealStanding` / `toneOf` / `toneWords` with the result's chips
  (`components/ui/tone.tsx`: green only where the target is made and the downside holds, amber for a profit short of
  either, red for none), and the sentence under the line is `dealSentences`, the one a result says (see "The deal in
  one line"). As on a result, the first step is "Your price" once the price has left the asking price, and a figure
  is signed and worded by the dollars it rounds to. Under it the panel says what a real house's result carries
  besides: on real sold prices that it is an estimate and how solid its own comparable sales are (CHECK THE COMPS where they are weak); DEMO on demo sales. A
  bar shows where the sale price goes; a slider moves the price, three chips the renovation level.
- **How it works** (a drawing on each step) and the two ways in again in full (a drawn map on the one, an illustrated
  listing photo on the other): the drawings are `art.tsx`, SVG drawn here, with no map tiles and no numbers. Then a
  before-and-after of the AI-made kitchen concept (labelled as an illustration; the line can be dragged on the
  picture), with what the same planner prices that kitchen at on the sample house, a refresh and a full replace in
  the same layout, and which one it picks (`kitchenOptions`); then which level of work pays, what each verdict means.
- **Pricing** (2026-12-01): the first full analysis free, once per account, with the number the server enforces, then
  the single listing analysis and the monthly plan with their prices and what they give, all read from the plan
  settings (`lib/plans`, see "Payments and plans"). The two paid ones say "coming soon" and cannot be bought unless a live Stripe key is connected and the
  owner's Selling switch is on; only then do they carry a way to buy, and a line saying the estimate has not been
  measured against completed flips.

The page says only what this deployment does: the deal finder and "real sold prices" only when RentCast is connected
(without it the headline is "Check the flip", not "Find the flip": `lib/site.ts`, which the sign-in pages, the page
title and the share card use too), AI pictures only when they are set up (`picturesSetUp`) and as what they are (on
request, one room at a time, within the month's allowance), and what is not measured yet (a result on real sold prices
says it is an estimate and how solid its own comparable sales are; where no sold prices are found, nothing is made up). The free analysis card states the sold-price lookups from the budget the server enforces
(`lib/data/lookup-words.ts`): what everyone shares, one person's share of it where that is smaller (never more for one
person than for everyone), what an analysis, a search and a closer look use (from the code's own limits), and what
happens when they run out (an analysis makes nothing up: it shows the photo reading and the renovation's cost and asks
for the resale value; a search leaves the zip code unsearched and says so: one sentence, `WHEN_LOOKUPS_RUN_OUT`).

Try the API as a signed-in user (session token as a Bearer):

```bash
curl -s localhost:3000/api/v1/analyze \
  -H "Authorization: Bearer $SESSION_JWT" -H 'content-type: application/json' \
  -d '{"listingUrl":"https://www.zillow.com/homedetails/…","deal":{"askingPrice":599950}}'
```

## Deploy

Production runs on Vercel with a Neon Postgres from the Vercel marketplace.
The GitHub repo is connected, so every push to `main` deploys.

```bash
npx vercel link                       # once per machine
npx vercel env pull .env.vercel.local # Neon connection strings
npx vercel --prod                     # manual deploy
```

Environment variables on the project: the Clerk keys and URLs, `ANTHROPIC_API_KEY`,
`RENTCAST_API_KEY` (real sold prices; see below), and the Neon `DATABASE_URL` /
`DATABASE_URL_UNPOOLED` set by the integration. The build runs
`prisma migrate deploy` before `next build`. A setting changed on the project
takes hold with the next deployment.

Clerk is still the development instance. Before real customers sign up,
create a production instance in the Clerk dashboard and swap the two keys.

## Limits, safe fetching, and the DEMO label

**Usage limits** (`lib/usage/`). A full analysis costs AI money, so each
person has a monthly allowance and a short-window rate limit, and everyone
together has a daily ceiling. Quick Numbers costs nothing to run and only has
a rate limit. Every run is a row in `UsageRun` with its status, photo count,
model and token counts: that table is what the limits count and the record of
what an analysis costs. Only runs where the AI produced an answer count
against the month. An attempt that ends before the AI is asked (no photos, a
blocked link), or where the AI service never answered, does not. A run turned
away by a limit leaves no row, and a run that never reported how it ended
stops counting after 15 minutes, so neither a limit nor a database hiccup can
use up anyone's allowance.

| Setting | Default | What it limits |
|---|---|---|
| `FLIP_FREE_ANALYSES` | 1 | full analyses free for life, once per account, for someone with no plan (2026-12-01). `FLIP_MONTHLY_ANALYSES`, the free month until then (5; 40 while the site was a closed beta), is no longer read: there is no free month |
| `FLIP_ADMIN_MONTHLY_ANALYSES` | 200 | full analyses per calendar month (UTC) for an admin (`FLIP_ADMIN_EMAILS`), who has no free first analysis and never less than a plan's number |
| `FLIP_ANALYSES_PER_10_MIN` | 6 | analyses that reach the AI, per person per 10 minutes |
| `FLIP_ATTEMPTS_PER_10_MIN` | 30 | tries at an analysis of any kind, per person per 10 minutes |
| `FLIP_QUICK_PER_10_MIN` | 60 | Quick Numbers runs per person per 10 minutes |
| `FLIP_DAILY_ANALYSES_ALL` | 60 | full analyses per day (UTC), everyone together: with sign-ups open, this and the lookup budget are what bound a day's bill, however many accounts there are (150 until 2026-11-29) |

**What a full analysis runs on** (2026-12-01, the owner's "Use the design's pricing"), first that has room: the period's
own allowance (a subscriber's billing cycle, an admin's month); for someone with no plan, their free first analysis
(once per account, for life: the `FreeAnalysisUse` table, one row per run that took one, "reserved" while it runs,
"used" once it gives a result, deleted otherwise and with its run, and taken one person at a time under a lock so two
tabs never take it twice); then a single listing analysis bought (a report credit). With none of these, the run is
turned away and the answer says how to continue, with the prices, open to this person or not yet. Only a run that gives
a result uses any of it (`countsToward`: "ok", or still in flight): a run that fails after the AI answered is
RenoFlip's cost, not the person's, and trying again is not a second charge. The short window and the day's ceiling
still count every run that cost money (`paidFor`).

The number the landing page, the sign-up page and the pricing state is the free first analyses, read from the same
place: the plan settings (`lib/plans`), in which what an admin saved on Admin → Plans & limits wins over these project
settings, and these over the defaults (see "Payments and plans"). A subscriber of the monthly plan has the plan's numbers
in their own billing cycle instead (`lib/billing/allowance.ts`). The people who run the site (`lib/admin/who.ts`: a verified address in `FLIP_ADMIN_EMAILS`) have a
month of their own (`limitsFor`) and no share of their own in the sold-price lookups (`lib/data/rentcast-for.ts`); the
short-window limits and the daily ceiling are the same for them. Who the admins are is asked of the sign-in service at
most every ten minutes, one asking however many requests arrive at once, and for three seconds at most
(`lib/admin/admin-ids.ts`): when it cannot say, or not in time, an admin is treated as anyone else for a minute, and
no analysis waits longer than that. An answer that comes after the three seconds is still kept for whoever asks next
(a late failure is not), so a sign-in service that is only slow does not leave the owner without their own month. The
workspace header's "Admin" comes from the same answer as the limits.

"The first one free" is a number per account, and an account is easy to make: what bounds the bill is the daily ceiling
(`FLIP_DAILY_ANALYSES_ALL`, and `FLIP_DAILY_PICTURES_ALL` for AI pictures, 200) and the lookup budget, which count
everyone together.

Setting `FLIP_DAILY_ANALYSES_ALL` to `0` switches analyses off, for admins too (`FLIP_FREE_ANALYSES=0` only takes the
free first analysis away). Set a spend limit in the Anthropic console as well: these
limits bound the bill, that one stops it. If the count cannot be taken, a full
analysis is refused (503) and Quick Numbers, which costs nothing, runs anyway.

**Safe fetching** (`lib/net/safe-fetch.ts`). A listing link or photo link is
whatever a person pasted, so the server fetches it only through `safeFetch`:
http or https on the default port, no credentials, and every address the name
resolves to must be on the public internet. That is checked at connect time,
so a name that changes its answer gains nothing, and again on every redirect.
Bodies are capped after decompression (gzip and deflate only; brotli is
refused), and however an exchange ends its socket and decompressor are
destroyed at once. Uploaded and fetched photos must be real JPEG, PNG, WebP
or GIF files by their first bytes, whatever their label. The page reader
(`lib/listing/html.ts`) finds tags and text by scanning, one pass over the
page, so a page built to be slow to read is not (see below).

**Inputs** (`lib/api/inputs.ts`). Both routes check everything a caller sends
before a run is started. What a person typed (the deal's numbers) must be a
number inside a sane range, and a 400 names the field in plain words. What a
parser read off a page (a listing's facts, photo links) is kept when sane and
left out when not: nobody can fix a parser's mistake from the form.

**AI failures** (`lib/vision/analyze-photos.ts`). An answer that was generated
is paid for even when it cannot be used; a request that brought no answer
back is not. The person is told which of three things will help: wait, use
different photos, or nothing (it is ours to fix). The AI service's own error
text stays in the log.

**DEMO** (`lib/data/demo.ts`, `components/ui/demo.tsx`). A result built on
the made-up sales is a demo: the API says `demo: true`, the verdict badge
carries the word DEMO, and each number built on the made-up sales or the
made-up property record is tagged, risk flags included (the ones read off the
photos are real and are not). The AI is told only what the listing gave,
never a made-up year or neighbourhood. That is every result while no data
provider is connected, and nothing else: with one connected, a house real data
could not be had for gets no demo any more (see "No made-up numbers" below).
A saved deal keeps where its numbers came from in `Deal.provider`; deals saved
before that column existed have none and are shown as demos, and deals saved
as demos stay marked DEMO however they are opened (the list says a new
analysis of the house replaces them). Quick Numbers and
`POST /api/v1/evaluate` take no address: with no data provider they run on the
demo's house; with one, on the person's own numbers (below).

## Payments and plans

Since 2026-11-30 (the owner's choices: Stripe first, Square later; everything in TEST mode until he says go), repriced on
2026-12-01 (the owner's "Use the design's pricing": the first full analysis free once per account, a single listing
analysis and a monthly plan of 20 analyses each billing cycle; Browse by ZIP at $15 a search is a later part) and on
2026-12-02 (his prices: $10 a single listing analysis and, since his package of the same day, $129 a month; $99 for some hours before it, $12 and $79 the day before). Reviewed twice
on 2026-11-30; what both reviews changed is part of what follows.

**ZIP codes on sale** (2026-12-02, the owner: "$15 per zip code", asked because "there is no option to pay for it";
his choices that day: one ZIP code for 7 days, the first one free once per account, separate from the monthly plan;
since the $129 plan of the same day the plan includes five a billing cycle, see below).
Until then the ZIP-code search was a price on the pricing page and nothing more, and Find deals was free.

- A pass (`lib/billing/zip-pass.ts`, the `BillingZipPass` table) is one account, one ZIP code, from `startsAt` until
  `until` (7 days). The first is free (`source` "free", one per account by a unique key); the rest are bought. A ZIP
  code paid for again while it is open runs on from where the open one ends. A pass paid with a test key opens nothing
  where a live key is connected.
- The door (`lib/billing/zip-gate.ts`, asked by `POST /api/v1/deals/find`, `/check` and `/compare`; a comparison
  opens no ZIP code and takes none: the ZIP codes have to be open already): where buying is open to the
  public (a live key and the Selling switch) and the person is not an admin, every ZIP code of a search has to be open
  to them. One that is not answers 402 with `zipGate`: what each needs (the free one, or a purchase) and what it
  costs; nothing is estimated, searched, looked up or charged. The free one is taken only when the person says so
  (`freeZip` in the search), only for a search that needs nothing else, and only when the search really runs. With
  selling off, no key, or an admin: no door, and Find deals is free as it was.
- Bought in Find deals, for the ZIP codes named (`POST /api/v1/billing/checkout` `{ kind: "zip", zips }`): one Stripe
  price for a ZIP code, as many of it as there are ZIP codes, the ZIP codes kept with the payment. Stripe's signed
  notice opens them (`webhook.ts` onZipCheckout): a `BillingPurchase` of kind "zip" (all used at once; only kind
  "report" is ever an analysis credit) and one pass a ZIP code. A full refund or a dispute closes its passes.
- What an independent review changed before it shipped (2026-12-02):
  - nothing is sold, and the free one is not offered, while the search could not run for want of sold-price lookups
    (`lib/api/deals.ts` lookupsShort: the door's answer then carries `blocked`, and the box has nothing to press but OK);
    a free ZIP code taken for a search that then read nothing is given back (`zipSearched`);
  - a pass says when it was first searched (`searchedAt`, set when its area reads `ok`) and when a search of it last
    failed (`failedAt`). The owner's refund rule (2026-12-02: "if search worked but no deals still pays; if error then
    refund") is told from them (`refundOwed`: a search failed and none ever worked); Plan & billing shows both, and
    Admin → Payments marks "refund owed";
  - a pass runs from when it is recorded, never from before (a late notice costs no days); when a purchase's passes
    end, the ones that were to follow on the same ZIP code are pulled forward (`pulledForward`: the first of two
    payments refunded as a double charge no longer leaves the second a week away);
  - an admin, who has no door, can try the purchase itself from Find deals ("Try the ZIP-code purchase");
  - a part refund of a ZIP-code payment changes nothing, as for any payment, and the policy says a payment for several
    ZIP codes is refunded whole.
- The pages: Find deals says which ZIP codes are open and until when, and shows the door's box (free, pay, or both);
  the page after paying names the ZIP codes and links back to the search; Plan & billing lists them apart from single
  analyses; Admin → Payments counts them and lists the ones opened lately; the pricing card's button goes to Find
  deals. The Terms and the Refund Policy say what a ZIP code bought is: the search, not a result (a search that worked
  is paid for even with no deals found; one that failed by our error and never worked is refunded on request).

**The $129 monthly plan** (2026-12-02, the owner's package: "20 complete property analyses, 5 ZIP-code searches, one
Check homes batch per included ZIP search, up to 5 homes each, up to 40 renovation images"; standalone prices stay $10
an analysis and $15 a ZIP code; nothing is ever charged by itself). Four allowances, each kept on the server:

- Analyses and pictures: as before (`plan.analyses`, `plan.pictures`), counted over the subscriber's paid billing cycle.
- ZIP codes (`plan.zips`, 5): a pass with `source` "plan", open for the same 7 days as any other. Counted over the
  billing cycle the pass began in (`planZipsUsed`), so one opened late in a cycle stays open for its days and the next
  cycle starts at 5 again. The order of use is the account's free one, then the plan's, then a purchase
  (`searchNeeds`). One is taken only on the person's yes (`use` in the search, beside `freeZip`), only for a search
  that needs nothing bought, and only when the search really runs; under one lock a person, so searches that arrive
  together never open more than the plan includes (`takePlanZips`). One whose search read nothing is the plan's again
  (`zipSearched`). Past the allowance the door says what a ZIP code costs, as for anyone: an explicit purchase.
  The plan's cycle refunded in full or disputed closes the ZIP codes opened from that cycle's allowance (`endPlanZips`).
- Check homes (`zip.checks`, 5): every open ZIP code, however it was opened (the owner's choice: "one batch per opened
  ZIP"), lets five of its homes be looked at closer. The `BillingZipCheck` table keeps a row a home and pass: reserved
  before the look (`reserveZipChecks`, under the same lock), kept only when the look gave a result
  (`finishZipChecks`), so a home whose look failed can be tried again and one checked before goes again for nothing. A
  reservation a look never came back for is let go after ten minutes. A home past the allowance says so and is not
  looked up (`lib/data/deal-finder.ts` check, status "limit"). An admin, and a site that sells nothing, have no count.
- Sold-price lookups: what the plan includes needs more than one person's share of the budget, so a subscriber's own
  share is `plan.lookups` (300 in 31 days; `subscriberShare` in `lib/data/budget.ts`, applied by `rentcastForPerson`),
  never more than the whole budget (`FLIP_RENTCAST_REQUESTS`, which has to be large enough for the subscribers there are).
- The words: the monthly card as the owner worded it, with what full use saves against buying the same analyses and
  ZIP codes one by one, always with its condition ("when you use the full monthly allowance") and worked out from the
  prices in force (`lib/plans/offer.ts` `saving`); never a former price. The Terms and the Refund Policy say the
  allowances do not carry over and that nothing more is charged by itself.
- The plan's numbers are the settings in force for every subscriber (a quota change reaches everyone at once); each
  subscriber's price is their own (`priceCents` on the subscription), so a new price is for new subscribers only.
- What an independent review changed before it shipped (2026-12-02):
  - a duplicate plan's refund (the second of two, refunded by RenoFlip itself) closes no ZIP code: the plan that
    stands is the person's, and so is what its allowance opened (`webhook.ts` takeBack);
  - a search that fails after the door gives back what it took there, and a closer look that throws part-way settles
    its places first (`lib/api/deals.ts`, `deal-finder.ts` check): nothing stays spent or held for work that gave nothing;
  - a look gives back only the place it reserved itself (`CheckPlace.own`), and a result is written on the home's own
    pass even where the reservation it went ahead on is gone: two looks at one home never free a place that holds a
    result, and never leave a checked home without one;
  - Find deals shows the server's count of the plan's ZIP codes (`zipPlan` in the answer, `plan` in the door's), not
    one of its own; a home told "limit" stays told so until a place of its ZIP code is free again;
  - a plan that includes no ZIP codes says nothing of them.

**The plans, in one place** (`lib/plans/settings.ts`, read through `lib/plans/store.ts`). The free first analyses (once
per account) and the monthly pictures without a plan, the monthly plan's price and what it gives, the single listing
analysis's price and what it gives, the two ceilings on one day, and the Selling switch. Where a number comes from, first
that has it: what an admin saved on Admin → Plans & limits (the `PlanSetting` table), else the project's setting
(`FLIP_FREE_ANALYSES`, `FLIP_MONTHLY_PICTURES`, `FLIP_MONTHLY_STAGING`, `FLIP_DAILY_ANALYSES_ALL`,
`FLIP_DAILY_PICTURES_ALL`), else the default. The migration of 2026-12-01 removed the saved `free.analyses` (the free
month) and the two old prices where they were saved at exactly $39 and $9, each with a line of history; a price saved
at any other amount was an admin's own choice and stays. Each copy of the server remembers the answer for half a minute (the Selling switch is read fresh when someone
buys), so a change is in force everywhere within a minute. Every number has bounds (no negative, no free paid item, an
upper end that stops a slip of the keyboard), the paid plan never gives fewer pictures than a person has without one
(checked on save, and enforced on read too: a project setting that raises them lifts the paid plan with it, and the
admin page says so), and every change is written with who made it, when, what it was and what it became (`PlanSettingChange`). A quota
reaches everyone on the plan at once; a price reaches new purchases only. Admins keep their own allowance (`limitsFor`).

**What is sold** (`lib/billing/`). A single listing analysis (one card payment; "report" in the code and the records)
gives report credits: full analyses used after a plan's own are spent (or, without a plan, after the free first one),
the oldest purchase first, good for twelve months. The monthly plan (a Stripe subscription) gives the plan's numbers in
each billing cycle, the period Stripe bills, not the calendar month, with no rollover. Checkout
takes cards only (Apple Pay and Google Pay are cards): a bank debit that settles days later could make a plan active
before the money arrives. A checkout page stops taking payment a little over half an hour on (32 minutes from the
start of the minute: never under Stripe's shortest, however late in the minute it is asked). A billing month opens
its quota only once it is paid: at a renewal Stripe moves the plan to the new month while it is still `active` and
takes the money about an hour later, so until that month's `invoice.paid` is recorded (or Stripe, asked, says its
latest invoice is paid) the person keeps what was left of the month before, and Plan & billing says the payment is
being taken (`rules.ts periodPaid`, `allowance.ts periodOf`). A plan's first month counts as paid: Stripe makes a plan
`active` only once its first payment went through.

| Setting | What |
|---|---|
| `STRIPE_SECRET_KEY` | Stripe's standard secret key. Its prefix says the mode: `sk_test_` or `sk_live_`. Production only. A restricted key (`rk_`) is refused, and Admin → Payments says why: the webhook must read and change subscriptions, invoices, charges and refunds, and a restricted key without one of those would fail every event that needs it, for days. |
| `STRIPE_WEBHOOK_SECRET` | The signing secret of the webhook endpoint (`whsec_`). Without it a payment would be taken and never heard of: the admin page says so. Replace it together with the key when going live. |
| `FLIP_SITE_ORIGIN` | The address people use (`https://www.renoflip.app`). Used first for return addresses. The webhook address is shown to the owner only once this is set (it is built on it alone): Stripe does not follow a redirect, and without it the best guess, Vercel's production name, may be the bare domain that redirects. |
| `SQUARE_ACCESS_TOKEN`, `SQUARE_ENVIRONMENT` | Only checked ("Check connection": one read-only call). Nothing is sold through Square. |
| `FLIP_BILLING_ORIGINS` | Extra addresses of this site a checkout may return to, beyond Vercel's own names for the deployment and the www / bare-domain sibling of the production name. |
| `FLIP_CONTACT_EMAIL` | Optional, Production only. Overrides RenoFlip's built-in contact address, `info@renoflip.app` (`lib/legal.ts` `CONTACT_EMAIL`), wherever it is shown: the policy pages, the landing page's footer and FAQ, the workspace's foot, Plan & billing and the message after a dispute. Only a plain email address is taken; anything else leaves the built-in one. Admin → Payments shows which address is in use. |
| `FLIP_LEGAL_NAME` | Optional, Production only. The business behind RenoFlip, once there is one: each policy page then says "RenoFlip is operated by …". Unset, the pages speak as RenoFlip. |

Neither key is ever stored in the database, shown on a page or written to a log (any key-like text in Stripe's own
messages, shortened or not, is taken out).

**Who sees a way to buy** (`rules.ts buying`): nobody without a key; with a TEST key, admins only, marked "TEST MODE:
no real money", whatever the switch says; with a LIVE key, everyone once the owner's Selling switch (Admin →
Payments, default off) is on, and admins alone while it is off. The landing page's pricing follows the same rule, so
no sentence there promises what is switched off. Refused: a person with a disputed payment no admin has cleared
("contact RenoFlip"); the plan to someone who has it; and the plan while any earlier plan of theirs is still open at
Stripe: past due (even beyond its days of grace, since Stripe's next retry may still bring it back and both would
bill), its first payment open, unpaid, or being stopped by RenoFlip (`rules.ts planBlocker`). The way out is the billing
portal, and Plan & billing says so in place of "Start the plan". Checkout and the portal are limited per person (10
and 20 in ten minutes), counted in the database.

**Access is given and taken away in one place: the webhook** (`webhook.ts`, `POST /api/billing/stripe-webhook`). The
signature is checked against the exact bytes received, with Stripe's own five minutes of tolerance; each event is
applied once, by its id, in one transaction with what it changes (a second delivery, even at the same moment, changes
nothing; a failure keeps nothing, so Stripe's next try starts clean). The page a person returns to after paying
(`/app/billing/done`) waits for that very purchase and grants nothing itself.

- `customer.subscription.created / updated / deleted`: the event is the reason to ask Stripe what the plan is NOW
  (`subscriptions.retrieve`, with its latest invoice), and that is what is kept: under a lock on the subscription and
  then on its person (taken before anything is written, so no two changes ever wait on each other in a circle), and
  only if it is newer than what is kept. Two events handled at the same moment can no longer leave the older state (a paid plan left
  "incomplete"). Where Stripe cannot be asked the event is answered 500 and sent again; where it has no such plan, the
  event's own copy is used, and an event's copy of "created" never replaces a state of the same second. Nothing revives
  an ended plan. A plan still "incomplete" is asked about again (once a minute, for a day) when its person's plan is
  read or their page after paying asks; a plan past its paid month with no word of its renewal is asked about from the
  end of the month, and a renewal whose payment is not recorded two hours on is asked about too (`refresh.ts`). Those
  refreshes add no event row.
- The statuses that give the plan are `active`, `trialing` and `past_due`. Past due (a failed renewal): no new month
  opens; the person keeps what was left of the last month paid for, until three days after the FIRST failure of that
  month (Stripe's later retries do not start the three days again). The owner's
  steps set Stripe to cancel a plan when all retries fail. A plan cancelled at the end of its month ends there, with no
  days of grace.
- `invoice.paid`, `invoice.payment_failed`: the plan is asked of Stripe again, then the month the invoice paid for is
  recorded as paid (and its quota opens), or the first failure of the month is noted.
- `checkout.session.completed` (and `…async_payment_succeeded`): a paid report's credits, once per session. A session
  that cost nothing (a 100% code) grants nothing: every price RenoFlip sells is at least a dollar.
- `charge.refunded` (in full) and `charge.dispute.created`: a report's unused credit is taken back. A plan's payment is
  traced to its invoice and billing month (`invoicePayments`): only a refund or dispute of the month it is in now ends
  that month at once (an older month's refund changes nothing now), and the plan is stopped at Stripe. A part refund
  changes nothing. A full refund or dispute that arrives before its purchase is recorded is kept and applied the moment
  the purchase is (one such reversal per payment, however many arrive together: a unique key holds it).
- A dispute, of any month or of a report, is also kept as its own record (`BillingDispute`, one per dispute): nothing
  that happens to the plan afterwards clears it, and the person may not buy until an admin presses "Clear dispute" on
  Admin → Payments. The record stays, with who cleared it and when.
- Two plans of the same person that both give access (two checkouts paid, or an old plan whose retry went through after
  a new one was bought): the NEWER one, by when Stripe made it, gives nothing, and is cancelled at Stripe and its own
  first paid invoice refunded. Checked on every change that leaves a plan giving access, whatever order the events
  come in.

What must be done at Stripe after a change (stopping a plan, cancelling and refunding a second one) is a task
(`BillingTask`, `tasks.ts`) written in the same transaction as the change. Tasks run only AFTER an answer has gone: the
webhook answers Stripe, then runs them with Next's `after()`; and on an admin's "Try again now". Never while a page is
made. Only the tasks of the connected key's mode are run (a test-mode task cannot be done with a live key, and never
holds one up); one runner at a time per copy of the server, one per task (an atomic claim). A second plan is cancelled
before its payment is refunded, so a refund Stripe refuses never leaves it billing. A task that fails waits longer
before each try (a minute, doubling, six hours at most) and after ten tries is given up on. Admin → Payments lists under
"Needs your attention" the open disputes (with "Clear dispute") and the cleared ones, second plans and what became of
them, tasks that failed with Stripe's reason and their next try, tasks given up on (in either mode), the other mode's
tasks waiting for its key, and refunds of payments not recorded an hour later.

Every checkout RenoFlip starts carries `app: "renoflip"` and the person's account in its metadata. A Stripe account
shared with another product sends that product's events here too: anything not marked RenoFlip's, and not about a
customer or payment RenoFlip already knows, is ignored. Test and live records are kept apart (`mode` on every row):
what was bought with a test key does not exist once a live key is connected. A customer Stripe no longer has is
forgotten and made again, once.

**The billing portal** is RenoFlip's own configuration, made at Stripe through the API (once per mode): cancelling at
the end of the month paid for, the card, invoices; no plan switching, quantities, pausing or customer edits. That is
what makes "Cancel any time; the plan runs to the end of the month paid for" true.

**Counting** stays written-then-counted (`lib/usage/limits.ts admit`). A run past the period's own allowance is
settled under a lock that takes one person's runs one at a time (`prisma-store.ts settle`): it is within the allowance
after all, or takes a credit, or is turned away and taken off the record at once, so of a burst at the edge exactly as
many get in as there is room and credit for. A run uses an analysis, or a credit, when it gives a result (a house from Find deals, or one whose site refused its link, with no photos, worked from the repair choice, included) or once its photos are read; a run that ends before either (turned away, or stopped before the AI answered) gives its credit back.
After a plan ends within a calendar month, the free month counts from that moment: runs made on the plan do not use it
up (so a plan ending gives at most one fresh free allowance in that month). The daily ceiling for everyone together
stops paid analyses too: the pricing says so, and the owner's steps say to raise it before selling.

**Stripe prices are never edited.** A price changed on Admin → Plans & limits makes a new Stripe price the first time
it is sold (`checkout.ts priceFor`, one per mode, kind and amount); people already subscribed keep theirs. A double
click on Buy within the same minute gets the same checkout page (an idempotency key and a closing time fixed by the
minute); a 409 for a key still in use is asked again once.

**Tests never reach Stripe or Square.** `STRIPE_API_BASE` and `SQUARE_API_BASE` exist for a stand-in on the same
machine and are honoured only for a test key (Square: the sandbox) and an address that is this machine itself; with a
live key or any other address they are ignored, and Admin → Payments says in red that the setting is there.

Not built: paying through Square; sales tax (Stripe Tax); cancelling a person's plan when their account is deleted (turn
off self-service account deletion in Clerk before selling).

## The policy pages

`/terms` (Terms of Service), `/privacy` (Privacy Policy) and `/refunds` (Refund Policy), published 2026-11-30 at the
owner's ask, public and signed out, in the landing page's look (`components/legal/legal-page.tsx`, `lib/legal.ts`). They
are linked from the landing page's footer, the sign pages (sign-up: "By creating an account you agree to RenoFlip's Terms
of Service and Privacy Policy"; sign-in: the three links), the foot of every workspace page, Plan & billing and Admin →
Payments. The owner's choices: no company name yet (`FLIP_LEGAL_NAME` adds one), `info@renoflip.app` as the address to
write to, there and as RenoFlip's general "Contact" address (the landing page's footer and FAQ, the workspace's foot, Plan
& billing; `FLIP_CONTACT_EMAIL` overrides it), the "Standard" refunds (cancel any time, the plan runs to the end of the
paid billing cycle, no refund for a started one; an unused single listing analysis refunded on request within 14 days; billing mistakes
always refunded), and Washington law with King County courts.

Every line says what the code does, and each page names where (a comment at its top): who processes what (Clerk,
Anthropic, OpenAI, Vercel and its private Blob store, Neon, RentCast, listing sites and Estately, Stripe, OpenStreetMap or
CARTO's map pictures), what visits keep and for how long (`lib/visits`), what a refund or a dispute takes back
(`lib/billing/webhook.ts`), what counts as a used analysis. When the code changes any of these, change the page and its
"Last updated" date (`LEGAL_UPDATED`). An independent fact-check read every sentence against the code before they were
published (2026-11-30). They were written without a lawyer: have one read them before selling for real.

## Users & money

Added 2026-12-04 at the owner's ask ("add financial statistics: if people paid for something, that the money came
already … check if they were paying or not, if they were using something, a clear statistic of what they did, each
user … show what kind of analysis they did, and if it went through successfully … how many users, what they did, and
how much they pay. But it should be really short and understandable"). Admin → Users & money (`/app/admin/money`),
the fourth admin view. It changes nothing anywhere: every call it makes is a read.

**The page, top to bottom.**

- *One sentence that says it all*: "5 people signed up. 3 used RenoFlip. 3 paid: $184.00 in all, $167.46 kept after
  refunds and Stripe's fees." (`summaryWords`).
- *Six numbers*: Users, Used RenoFlip, Paid (people whose payment stayed: someone refunded in full is not counted),
  Paid in, Kept, and Every month as things stand (what the people on a paid monthly plan that goes on pay each month;
  a plan set to stop at the month's end is said apart).
- *Each user*: who, when they signed up, their full analyses and their Quick numbers each as "2 worked · 1 failed",
  what else they did (deals saved, ZIP codes searched, messages to us), what they paid and for what, whether they are
  on the monthly plan, and when they were last seen. Those who paid come first.
- *Their analyses, one by one* (the newest 50): what kind each was ("Full analysis · from zillow.com · 12 photos",
  "Quick numbers") and how it went: Worked, or Failed with **why**. Above the list the reasons are summed ("6 ×
  zillow.com would not let RenoFlip read the listing page…"), each with what would help where something can be done.
  Since 2026-12-05 (the owner, seeing "6 failed" for a new user: "why is it failed for users? Check what is wrong") a
  full analysis that gives no result keeps the reason with its run, as a short code (`UsageRun.why`,
  `lib/usage/why.ts`, set at every such exit of `lib/api/analyze.ts`): the listing site would not let the server read
  the page (and the link did not say the address, or the home was not found on the sites the server can read), no
  photos, no asking price, not a single home, no sold prices and no living area, no usable sold homes, the AI service
  did not answer, its answer could not be used, the report could not be kept, or a fault of RenoFlip's. Never the
  person's own text. A link its site refused is no longer a failure (the same day, "A link its site refuses is not a
  dead end" below): that step is listed as "Stopped to ask" and is not in the failed counts. A run from before that day says what its record still tells (whether any photo was read).
- *Has the money come?*: of what is kept (so after refunds and Stripe's fees), how much has reached the Stripe balance
  and how much is still on its way; the balance now; the last payouts to the bank.
- Folded away: *Every payment* (when, who, for what, the way it was paid, the amount, Stripe's fee, what is kept, its
  state, where the money is) and *How these numbers work*.

**Where the numbers come from.** The money is read from Stripe as the page opens (`lib/admin/money-read.ts`), since
Stripe is where a payment, a refund and a fee are real: each of RenoFlip's own customers' charges (`BillingCustomer`
says who they are; asked customer by customer, so nothing else on the Stripe account is read), each with its balance
transaction (the fee, and whether the money has reached the balance), then the balance and the payouts. A disputed
payment's outcome is asked for too, so one that was won is not shown as money lost. What a payment
bought comes from RenoFlip's records (`BillingPurchase` by its payment; else a month of the plan). What each user did
comes from `UsageRun` (by kind and by how it ended), `Deal`, `BillingZipPass`, `SupportTicket` and `Visit`. The
accounts come from the sign-in service (the newest 500). The rules are in `lib/admin/money.ts`, with tests.

**What is never counted or shown.** The admins' own accounts and payments are in none of the numbers (their payments
are listed under Every payment, marked). A card is named by its brand ("Visa card", "Apple Pay (Visa)"), never by its
digits, and none of Stripe's own ids is on the page. Nothing read from Stripe is kept.

**What cannot be read is said, never shown as a zero.** One customer whose payments cannot be read does not lose the
rest: the page says how many customers it is short of, before the numbers (a customer Stripe no longer has is nobody's
missing money, and is said under Every payment). Stripe not answering at all, the sign-in service not answering, or
the database: each is said where its numbers would be ("Not read"), and the rest of the page still shows. The limits
(the newest 500 accounts, the newest 300 customers, 2,000 payments, 35 seconds of reading) are said before the numbers
when one is reached.

## Contact us and tickets

Added 2026-12-03 at the owner's ask ("in accounts, for the user, a contact us with the email, and create a ticket if
something does not work, and make sure it is reflected in the admin panel. Make it smart."), with his choice that the AI
reads each message for the admins.

**For a person.** `/app/contact`, from the sidebar's Account links and the account menu: what the message is about
(something is not working, billing or payment, a question, an idea), the message, and RenoFlip's address beside it
(`lib/legal.ts legalContact`) for anyone who would rather email. Sending makes a ticket (`SupportTicket`) and the page
says its number. Under the form are the person's own messages, each with its state in their words and, once an admin has
answered, the answer; an answer not yet seen puts a dot on the account menu. A workspace page that falls over
(`app/app/error.tsx`) offers "Report this problem", which opens the form on "Something is not working".

**Smart, in four plain ways.**

- *What went wrong comes with it.* `components/support/trouble-watch.tsx` notes, in the tab only, a call to RenoFlip's own
  API that answered with an error or got no answer (its path and the answer's number: the page's requests pass
  through a watcher that looks at nothing else and changes nothing), a script error's first line, and a page that
  fell over. The form lists these, with the page
  the person was on, and sends them unless the person unticks it. The server adds what it knows itself: the plan, the
  browser and device, and the person's runs of the last two days that did not finish (`lib/support/server.ts`). A
  page and a request are kept as their path, with no query string; an error's line has any address in it cut at the
  question mark and a long quote cut short (`lib/support/context.ts`, which reads what the browser sends as a
  stranger's, on the server again).
- *A link that may answer it at once.* While the person writes, the form points to the page that most often answers
  those words (cancel → Plan & billing, refund → the Refund Policy, and so on: `lib/support/hints.ts`). By words, on the
  page; it never stands in the way of sending.
- *Sorted before anyone reads it.* `lib/support/ticket.ts urgencyByRules`: billing is urgent; a problem is urgent when
  the app itself saw something break, a run did not finish, or the person pays; an idea can wait.
- *Read by the AI for the admins.* After the ticket is kept and the person has their answer (`after()` in
  `app/api/v1/support/route.ts`), `lib/support/reading.ts` asks Anthropic (the service that reads the photos, with the
  project's `ANTHROPIC_API_KEY`; without the key nothing is read) for a summary, what the message is really about, its
  urgency (it can raise the rules' answer, never lower it), the likely cause where the details show one, and a draft
  answer. It is given the message, its kind and the details as lines: not the person's name, email or account id. The
  message and the details are treated as a stranger's text (the instructions say so; the message stands between two
  marker lines made for that reading, so nothing in it can end it early; the answer's shape is fixed, its choices the
  schema's own; and it is only ever shown to an admin). One try may take 45 seconds, with one more. A reading that
  fails loses nothing: the admin page has "Read with AI".

**For an admin.** Admin → Messages (`/app/admin/support`): what needs an answer first, the urgent ones on top, then
the longest waiting. Each ticket shows who wrote (name and address read from the sign-in service as the page is drawn:
no email address is kept in RenoFlip's database), their plan, the AI's summary, the message, what came with it, and the
answer box, which starts as the AI's draft, marked as one. Saving the answer shows it to the person on Contact us.
**RenoFlip sends no email itself**: "Save, mark Done and open in my email" is a link that opens the admin's own mail
app with the answer written (`answerMailto`), to press Send there, and keeps the answer as it is pressed. The number of
tickets that wait is on the sidebar's Admin link (as of the page's load; an admin page that reads a newer number has
the frame drawn again, `components/support/waiting.tsx`) and on the Messages view of every admin page. An admin can also keep a note of
their own on a ticket; the person never sees it, nor the urgency, the AI reading or the details kept.

**Limits.** Five messages an hour and fifteen a day for one person; the same words sent twice within ten minutes are
one ticket; a message is 10 to 4,000 characters. Every admin action checks who is asking (`lib/admin/me.ts`).

**Not there yet.** No email to the admins when a message arrives and none to the person when it is answered (that
needs a mail service, which RenoFlip does not have); no attached screenshot; one answer a ticket (a person who has more
to say writes again, and the admin page says how many messages a person has sent).

The Privacy Policy says all of the above that concerns a person's information ("Messages", Anthropic's line, the tab's
note, how long it is kept).

## Search engines

What search engines are told about RenoFlip, since 2026-12-02 (the owner's SEO brief of 2026-12-01). The rules live in
`lib/seo/` and are held by `lib/seo/site.test.mts`; `scripts/seo-check.mts <origin>` reads a running site the way a crawler
would and says what it finds (`npm run seo:check -- https://www.renoflip.app`).

**The address.** A public page is known by `https://www.renoflip.app` (`SITE_ORIGIN`), typed, never read off a request,
a preview's name or Vercel's guess of the production domain (which is the bare `renoflip.app`). Each public page names its
own canonical address (`pageMetadata` / `canonical`); the root layout names none, since a layout's would be inherited by
every page under it.

**Which deployment may be indexed.** Production only (`VERCEL_ENV`, `searchable`). Anywhere else a public page's head
says `noindex, nofollow` and `robots.txt` turns every crawler away (the sign pages and the workspace say
`noindex, follow` everywhere). On top of that, `next.config.ts` adds `X-Robots-Tag: noindex` to every answer served
under a host ending in `.vercel.app`: Vercel's own `flip-nu-five.vercel.app` serves the production build too, and must
not compete with the real pages. The rule matches those hosts (`has`); it is never "every host but ours", so nothing a
router makes of it can put `noindex` on `www.renoflip.app`.

**The bare domain.** `renoflip.app` answers by itself today (no redirect to www). It is left indexable, and every page
on it names its www address as canonical. Redirecting it is a hosting change (Vercel → Domains), to be made on its own
after checking the sign-in service's and Stripe's addresses: Stripe does not follow a redirect (its webhook is already on
www, `FLIP_SITE_ORIGIN`).

**What is and is not for search.**

| Pages | Indexing | How |
|---|---|---|
| The public pages (`PUBLIC_PAGES`): `/`, `/pricing`, `/sample-property-analysis`, the three policies | indexable, in the sitemap | their own title, description and canonical address |
| `/sign-in`, `/sign-up` | open to anyone, not indexed | `noindex, follow` in their own head; NOT turned away in `robots.txt`, since a crawler must read a page to see that line |
| `/app/**` | a person's own | behind sign-in (`proxy.ts`), which is what keeps it private; also `noindex` in the workspace layout and `Disallow: /app/` |
| `/api/**` | not pages | behind sign-in where it matters; `Disallow: /api/` |
| An address that does not exist | 404 | never the home page |

Neither `robots.txt` nor `noindex` keeps anything private: sign-in does.

**The sitemap** is the published entries of `PUBLIC_PAGES` and nothing else. It never reads the database, so no account,
deal or report can be in it. `changed` is the day a page's content last changed, set by hand, never the build's time.
**To add a public page:** add it to `PUBLIC_PAGES`, give its `page.tsx` a `pageMetadata(...)` and the guard
`if (!isPublished(PATH)) notFound()`. A page with `state: "draft"` is in the code but answers 404, is in no sitemap,
and the footer and the bar leave it out, until what it says can be stood behind. **To unpublish a page:** set it to
`"draft"` and take out the links other pages make to it in their own text (a test fails while one is left). The home
page and the three policies are the site itself and are never drafts. A test also fails when a page is added under
`app/` (outside the workspace and the sign pages) without being listed, since it would be indexable with no canonical
address.

**The words.** The home page's title and description are the owner's approved ones (`HOME_TITLE`, `homeDescription`);
"Try one listing free" follows the free analyses that are enforced (`lib/plans`), and is left out when there are none.
`/pricing` shows the same cards as the home page from the same function (`planOffer`), so a price, a count or "Planned"
cannot differ between them; its terms are the Terms of Service's and the Refund Policy's, from the same constants.
`/pricing` describes a payment only while one can be made (`onSale`); otherwise it says what will be sold.
`/sample-property-analysis` is the home page's sample house written out in full; every figure is the engine's
(`components/landing/sample-deal.tsx`), its assumptions are read from `TYPICAL_MONEY`, and it uses no analysis, no paid
service and no account. Every public page's footer, the policies' included, links the pages written for search.

**The public tools and guides** (2026-12-02, `lib/public/`). Each gives away arithmetic, never an analysis: none reads
a photo, looks up a sold price, asks a paid service, uses an analysis or needs an account, and none stores what is typed.

- `/house-flipping-calculator`: a visitor's own price, renovation, resale value, months and state, worked in the
  browser by the engine a result uses (`lib/public/flip-calc.ts` on `lib/engine/studio.ts` `liveNumbers`), on the
  typical numbers (`TYPICAL_MONEY`) and what the house's state changes in them (`lib/engine/states.ts`
  `stateCostsFor`, in the shape a result's house keeps), a few of which the visitor may change inside the engine's own
  bounds (`clampMoney`). It is what Quick numbers does in the workspace on a person's own figures. Its cost table is
  the app's own (`components/numbers/lines-table.tsx` `MoneyCostLines` and `MoneyPaidFor`, with `shownDeal`'s whole
  dollars), so every line is named, sourced and explained as on a result in each of the fifty-one states; where that
  table says a rate of one's own can be entered it names the calculator's fold (`ownRate="calculator"`,
  `CALCULATOR_RATES_FOLD`). A test works all fifty-one states to figures that add up, and holds Washington's example
  to the home page's sample. A link may hand it whole dollars, months and a state (`?renovation=58000&state=OH`).
- `/renovation-cost-estimator`: the price list in force (`lib/pricing`), opened up. The visitor says the living area,
  the bathrooms and a level of work for each of the twelve parts; `lib/public/estimator.ts` prices it by the list's own
  function (`priceHouse`). Its three starting points are `REPAIR_RECIPES` (a test holds them to the dollar). Which
  level a part needs is the visitor's to say here: that choice is what a full analysis reads from the photos. A mark
  of confidence (Sourced, Rough, A guess) is shown only for a price that is still the researched one: a row the owner
  has corrected, or any row once the region factor is not 1, says "RenoFlip's own figure" instead. An optional job
  that is the same work as a part set to Replace (`sameAs`: panel, repipe, furnace) is left off the "not in the
  total" list. The list handed to the page as data has its source notes blanked; the researched rows themselves,
  notes included, are in the app's code that the browser loads.
- `/guides/maximum-allowable-offer`: an article. Its three made-up houses are inputs (`GUIDE_HOUSES`); every figure
  in its tables, and which way the 70% rule misses on each, is worked by the calculator's function when the page is
  read (a test holds the directions the text states).
- `/methodology`: how a result's numbers are got, and what has not been measured. Each number in a sentence is read
  from where the code keeps it; the few the engine keeps inside a function are in `lib/public/method.ts`, which a test
  holds against those functions' own lines. What is true only with real sold prices connected is said only there.
  It describes the itemised deal math: a test fails if `TYPICAL_FOR_EVERYONE` is turned off, since that page, the
  calculator and the guide would then describe something a result does not do.
  **A change to how a result is worked (`lib/engine`, `lib/data`, `lib/vision`) is a change to this page**: change its
  words and its `changed` day. Its "Where it works" part states today's coverage (one region's prices, with
  area cost factors said only once `STATE_TABLES.area` holds any; each state's tax, insurance, property tax and title
  custom) and must follow when that changes.

**Structured data** (`lib/seo/json-ld.ts`): Organization, WebSite and WebApplication on the home page, a BreadcrumbList
on a page under it, an Article on the guide and the methodology (its author is RenoFlip the organisation: no person is
named, because none wrote it under a name). Prices are in it only while anyone can pay them (`buying(...).public`), at
the settings' prices; the free first analysis is never written as a price of 0. No address, founder, profile on another
site, rating or review: RenoFlip publishes none, so none is written (Google's software result asks for ratings or
reviews, so that result is not expected). The text is escaped so that no value can end the script.

**Not built yet** (the brief's later parts): the Washington guide and the audience pages (they wait for sources and
for what the product covers); the redirect of the bare domain; Bing; IndexNow; the search report by landing page.
Google Search Console is set up (a Domain property, the sitemap submitted).

## Real sold prices

With `RENTCAST_API_KEY` set, a full analysis is built on the house's own
public record and on real sold homes around it, read from RentCast
(`lib/data/`). Nothing else changes hands: the listing still comes from the
person, the photos still go to the AI.

**What is asked** (`rentcast.ts`, `house-data.ts`). Two questions: the
property record at the listing's address, and the single homes of similar
size that sold around it. One request returns at most 500 records and does
not say which 500 (asked for five miles around a house in Graham, the real
service left out nearly everything between one mile and three), so the
search widens in the engine's own steps, each small enough to come back
whole: a mile and a year; then, only if that leaves fewer than five
comparable sales, two and a half miles and eighteen months; then five miles
and two years. Where even one step matches more than 500, it is asked again
over the radius that would hold about 425 of them if they were spread
evenly. When that comes back whole, every sale within it has been read and
the result says so; when it does not (homes stand closer together near the
house), or cannot be asked, the result says that what it read is a part and
may not include the nearest. A house in a town costs two
requests and one further out three or four. Five is the most one run may
send: the record and four searches, each counted whether it was answered
from what was kept, by RentCast, or not at all, so that a later run for the
same house asks the same questions and stops in the same place. All the
asking for one house has 40 seconds.

**Is it the same house** (`address-match.ts`). An answer is not taken on
trust: a service that places addresses on a map can answer with the house
next door. Whether RentCast ever does has not been seen; the check does not
depend on it. Nor can two addresses be compared letter by letter (the listing
says "13013 224th Street East", the record "13013 224th St E"), so both are
taken apart the same way and compared part by part. The street number must
be the same, as written ("500-4" is not "5004"). A unit must be the same
unit, or absent on both sides: a unit is whatever follows "#", "Apt", "Unit"
and the like, whatever it is called ("4", "12-B", "PH1", "A-1"), and any
part of the address that stands between the street and the city
("Penthouse", "Rear"); a building, a floor or a room is not the unit of the
same number, and a hyphen between two numbers is part of a unit's name
("11-2" is not "1-12"). The street's own name must be the same ("N St" is not "North
St"). The kind of street ("St", "Ave", "St Ct") must be the same, or the one
kind left out on one side ("224th St E" is not "224th St Ct E"); the compass
words the same wherever they stand, or none on one side ("100 N Main St" is
not "100 Main St S"). And the place: the same zip code, or, where one side
gives no zip, the same city, and never two states. With neither to go by it
is not known to be the house.

A page often gives an address in two pieces, which arrive with no comma
between street and city ("1500 S 336th St Federal Way, WA 98003"), and
nothing in such a line says where the street ends: "Way" is a kind of
street. So the record's own city is looked for at its end. Where the line
names another city for the same zip code (a post office serves more than
one), it must begin with the record's whole street, kind and compass words
and all, and go on with one word that can only be a city's name: a city of
two words ("South Hill", "Des Moines") is not found that way, because two
words after a street may be more street ("5300 Lake St Clair Dr SE" is not
"5300 Lake St"). With its comma in place a line is read as the comma says.

The rule errs toward "not this house" on purpose: a wrong record would put
another house's facts and comps under a real result. It was built against
three tables of pairs (`address-match.test.mts`): 113 that are one house
written two ways, 88 that are two houses, and 12 that are one house as
likely as not and are turned away all the same, so that taking one of them
is a decision somebody makes. And against houses made from parts and written
every way a listing writes them (a spread of them in `npm test`;
`FLIP_ADDRESSES=full` reads forty times as many). A house it turns away gets
no sold prices (and nothing made up in their place), and is told which of two
things happened: the records have no such property, or they answered with a
record (its address is given) that could not be told to be the same home.

**What is kept** (`rentcast.ts` `PropertyRecord`). Of each record: where it
is, its size, rooms, year, lot, garage spaces when counted, its kind, and its
last sale. The owner's name and mailing address, the legal description and
the tax history are in RentCast's answer and are never read into a variable,
stored or logged. Every answer is kept in `DataCache`, already reduced (a
house's record for 30 days, a search for 7), so the same question is not
paid for twice: the same house, however its address is written ("Rd." or
"Road", "North Main" or "N Main", a comma more or less, the zip with its
four extra digits), with a size within the same hundred square feet. An
answer that holds another house's record is the answer to one writing of the
address and to no other ("Apt 4" may be found where "#4" was not). It is
kept for a day under the address exactly as it was written, so that the same
writing is not paid for twice in a sitting, and is never said of another
writing or served as the house's. "No such address" costs nothing and is not
kept at all. "No home sold that matched" is an answer and is kept like one,
so a house in the country, whose first mile is empty, does not need the
budget again to be told so. A second run
started while the first is still asking waits for its answer, for no longer
than its own time. Only an answer is shared: when a question is refused or
fails, the first of those waiting asks again and the rest wait for that one.
Another size is another search. What a later run does pay for is what an
earlier one asked and got no answer to.

All the asking for one house has 40 seconds, whatever the database and the
service do: past that the caller has its answer (no sold prices, with the reason),
a request already sent is still finished, recorded and kept for next time,
and a request not yet sent is not sent and comes off the record.

The sold homes are read as they stand today. A valuation dated another day
(the API takes `asOf`; the app never sends one) gets no sold prices and is told
why: a record keeps only a home's last sale, so what stood on record on
another day cannot be read now.

**What it costs, and the budget** (`budget.ts`). RentCast bills a request
answered 200; it has no hard cap, and every request past the plan's monthly
number is charged by itself (20 cents on the free plan, 6 on the $74 one); its
month runs from the day the plan was opened. So flip keeps its own count in
`DataRequest`: at most `FLIP_RENTCAST_REQUESTS` (default 40, for the free
plan's 50) in any 31 days in a row, and at most `FLIP_RENTCAST_PER_PERSON`
(default 30) of those caused by one person. The defaults are the safe numbers
on any plan: a larger budget is never something a deployment gets by itself.
For RentCast's Foundation plan (1,000 requests a month, $74), which the owner
chose for going live (2026-11-29), **set `FLIP_RENTCAST_REQUESTS=900` and
`FLIP_RENTCAST_PER_PERSON=50` on the project after the plan is upgraded**,
and redeploy. A person's 50 cover their free first analysis and several
paid ones (at most five requests each), and a deal-finder session beside
them. The admins test with a pool of their own (2026-11-30, the owner: "Get
unlimited for admin for testing", with a ceiling of 300):
`FLIP_RENTCAST_ADMIN_REQUESTS` (default 300) in any 31 days, all admins
together, no share of their own. Each request is written down under its pool
(`DataRequest.pool`, "customers" or "admins") and counted only there, so
testing never uses up what customers' results depend on, and an admin who is
no longer one (or an account made one) moves nothing already spent; a request
from before pools were kept is told by its account (`lib/data/rentcast-for.ts`;
Find deals and Admin → Statistics show the two counts apart). On the free plan
that pool may cost up to about $60 a month (20 cents each past the plan's 50);
within the Foundation plan's 1,000 it costs nothing more.
`FLIP_RENTCAST_ADMIN_REQUESTS=0` turns it off: from then on an admin's lookups
go into the customers' 40, with no share of their own; what the admins spent
before stays in their pool. When the admins cannot be read just now, the last
list read decides the pool; with none read yet, nobody is an admin and the
lookups go into the customers' 40 (the safe side for money). Requests made
before pools were kept (no pool on the row) are sorted by whether their account
is an admin's now, until they leave the 31 days. **Do not roll back past this
change** once the admins have used more than 40: the older code counts every
row in one budget, and customers would be refused until those rows age out;
fix forward instead. A request is written down before it is sent and
counted after, so a burst can be refused too eagerly, never let past the
budget; one that got no answer counts, because it may have been billed; one
answered with another status (an address that is not on record) does not.
If the count cannot be taken, nothing is sent. `FLIP_RENTCAST_REQUESTS=0`
switches real data off. Set the plan's own usage alerts in RentCast's
dashboard as well.

What that count does not see is everything asked with the same key from
somewhere else: `npm run rentcast:check` (which keeps a count of its own for
one run), a preview deployment with its own database, `npm run dev` with the
key. The plan's month is one, whoever asks. So the default leaves ten of the
fifty over (and 900 leaves a hundred of the thousand), the key belongs on
Production only, and checking twenty houses by hand (40 to 80 requests) needs
the paid plan or the site's budget set to 0 for that month.

A run that ends before the AI is asked does not count against a person's
month of analyses, and may still have spent data requests (a house with a
record and nothing to compare it with). What bounds that is the person's
share. On the free plan two accounts can use up everybody's real data for a
month; with 900 and 50 it takes eighteen that each use their whole share.
Nobody can make it cost money.

**When real data cannot be had** for a house (no address came with the
listing, no such record, the records around it give sale dates and no prices,
none of the sold homes around it can be compared with it, the budget or the
person's share used up, the service down or refusing flip's key), the
analysis still runs, and makes nothing up (2026-11-30, "No made-up numbers"
below): its note says first which of those it was, it shows the photo reading
and the renovation's cost, and it asks the person for the resale value they
expect. Until then such a house got the demo's made-up house and sales,
marked DEMO. Two more reasons are not about the house: an answer that could not be
told to be its record (said with the address that came back), and a
valuation dated another day than today. Where none of the sold homes can be
compared with the house, the note says how far the search really went, on
what day the records were read (an answer may have been kept for up to a
week), and which of three things it found: that no home of similar size sold
there, that homes sold and none has a price on record that can be used, or
that homes sold and none is close enough to this one to price it from. Which
of their differences leaves them out is not said, since no one of them is
known to be the reason. (Until 2026-11-30 that house ended before the AI was
asked, for free; it now gets the photo reading, which is what such a result
is, and the run counts.) Two cases still end before the photos are read, for
free: public records list the place as land, an apartment building or a
multi-family property (RenoFlip values single homes only; for an apartment
building the message says to include the unit number), and nobody gives the
living area (the renovation is priced by the square foot). Where the record
says land, an apartment building or a multi-family property but the listing
itself says a single home (a house, a condo, a townhouse, a manufactured
home: `lib/listing/listing-facts.ts` `propertyType`), the listing is gone by:
the analysis runs, its sold homes are looked for of the listing's kind, and
one line says the record's type differs (`RECORD_TYPE_DIFFERS`).

**An estimate, and confidence per house** (`lib/engine/gate.ts`,
`lib/engine/confidence.ts`). The sold prices are real. The method that turns
them into a resale value has not been measured against completed flips, and
its adjustment rates are placeholders. So every result built on real sales
carries a small **est.** on every figure that rests on that estimate (the
offer, the resale, the profit, the downside, a card's two figures;
`components/ui/demo.tsx` EstMark, whose title and screen-reader text say what
it means), shows where its numbers came from (which record, how many sold
homes within what distance, how fresh), says so when what it read was a part
(more homes matched than one request returns) or when the search could not be
taken as wide as it would have gone, and lists every sale used with its
address and date so it can be checked. The engine widens no further than the
search did: sales read within two and a half miles are never called "comps
within five".

What a result says of the estimate itself is how solid ITS OWN comparable
sales are (2026-11-30, the owner's decision "Confidence per house": "No box.
The resale value gets a small mark, High, Medium or Low, with one short reason
and a resale range. The verdict says GO when the numbers work and the comps
are solid. When they are weak, it says Check the comps, and the offer uses the
careful end of the range."). The mark stands on "Sells for about" in the deal
line and, in full, with the comparable sales under it
(`components/report/confidence.tsx`): the level in words with an icon, one
reason taken from the sales themselves, and the range. The level is the
engine's own and was not changed for this (`lib/engine/arv.ts`
`confidenceFor`):

| Level | The comparable sales |
| --- | --- |
| High | 8 or more; their adjusted prices within 10% of each other; found within the first two steps of the search (on real sold prices: a mile and nine months); and every one says the condition it sold in. Public records never say that, so **a result on real sold prices is Medium at most**: High is only ever reached on the demo's made-up sales. |
| Medium | 5 or more; within 18% of each other; found within the first three steps of the search (a mile and a year). |
| Low | anything less: fewer than 5 ("few"), 18% or more apart ("apart"), or found only by the wider steps (two and a half miles and eighteen months, five miles and two years: "wide"). Each reason that holds is kept (`ArvEstimate.lowBecause`) and said. |

"Within x% of each other" is the 80th percentile of the comps' adjusted
prices minus the 20th, by weight, as a share of the value (`spreadPct`). The
range shown is those two percentiles (`arv.low`, `arv.high`), held under the
block's ceiling where it caps the value. Nothing in the mark is a new number.

The verdict follows from it (`gate.ts`):

- **High or Medium**: the verdict is the numbers' own. GO is GO.
- **Low**: the deal is worked from the low end of the range, not from its
  middle (`evaluate`'s `careful`, `carefulResale`: `arv.low` wherever that is
  under what the deal would use anyway), the middle stays on the screen as
  what the deal was NOT worked from (`deal.careful`), and where the numbers
  still say GO the verdict is **CHECK THE COMPS**: amber, like TIGHT, with the
  reason that holds. Never a GO, and never the middle of the range.
- TIGHT and PASS stand as they are.
- No sold prices, the person's own resale value: no comps, so no confidence.
  Where the numbers say GO the verdict is worded as theirs, **WORKS BY YOUR
  RESALE VALUE** (`WORKS`), never a bare GO.
- Deal Studio, a resale typed above the fully renovated value: CHECK FIRST,
  as before, said in the sentence beside the verdict and in the advisor's
  review note.

The same rule everywhere a deal is worked: the analysis
(`lib/api/analyze.ts`), Deal Studio's live deal (`liveReport`), the advisor
(no scope sells for more than the low end, which stays with the deal as `deal.lowEnd` even where the
analysis' own plan reaches less than it; a scope held there says so: `AdvisorBase.cap`, `ScopeNotes.cappedFrom`), a kept
scenario, the finder's first look (`screenListing`, worked from the low end
too; its pin and row are amber, "Check the comps"), a deal's card, the
export (`resaleConfidence`, `workedFromLowEndOfRange`), and the numbers-only
API where a caller brings their own sales.

What is stored when a deal is saved is decided on the server
(`lib/deals.ts` `reportToStore`, from `app/app/deals/actions.ts`), from the
copy the browser sends back:

- **The deal must be the engine's own.** It is worked out again from its
  resale, price and terms (`dealHoldsTogether`, `evaluateDeal`): the verdict
  its numbers give, the profit and the most to offer must match within a
  dollar, or the save is refused with a plain message. A payload that does
  not read as a report is refused the same way.
- **On real sold prices the gate runs again** on the report's own comparable
  sales (`gatedToStore`, `solidByItsOwnFigures`): a search no wider than a mile
  and a year, five or more sales each carrying the figures the engine gives a
  sale (inside that search), no sale id and no address twice, their adjusted
  prices within 18% of each other by weight (recomputed from the prices), the
  value stated being the one they give, and the deal worked on no more than
  that. Where a check fails the deal is stored as CHECK THE COMPS.
- **A GO needs the analysis' seal.** The analysis seals each result on real
  sold prices it sends (`lib/api/result-seal.ts`): an HMAC, for that person,
  under a random key kept in `DataCache` (`deals:result-seal-key`,
  `lib/api/result-seal-store.ts`), of the comparable sales, the value, its
  range and confidence, and the deal's basis. The browser sends the seal back
  with the save; a GO is stored only where it checks out for that person, so a
  GO cannot be made in a browser, from sales the server never read, or for
  someone else's result. Without it (or without the key) the result is stored
  as CHECK THE COMPS. The seal is not kept with the deal.

A demo keeps its verdict and its DEMO marks; its sales say their condition,
so it can show High.

Before 2026-11-30 no result on real sold prices was a GO at all: CHECK FIRST
stood in its place, and a box under the verdict ("What would make this a GO")
named the area's accuracy test for every house alike. The owner had the box
and the rule removed ("don't show this banner and don't show anything like
that"). Nothing on a result speaks of an accuracy test now: that the estimate
has not been measured against completed flips is said here and in the
landing page's FAQ. A deal saved under the old rule keeps its numbers. Where it
was worked on today's resale basis (saved from 28 November on: it has
`deal.resaleBasis`) it reads by today's rule (`regated`, `lib/deals.ts`
`verdictToday`): GO where its comparable sales are solid by their own figures,
CHECK THE COMPS where they are weak (on the numbers it was saved with, which
were worked from the middle). An older one, worked on the fully renovated
value, keeps its CHECK FIRST and says only "Worked out before 28 November, on
the fully renovated value; analyse the house again for today's rule." Earlier the
same day the word UNTESTED on every figure, and ESTIMATE beside it, had given
way to the one small **est.** (the owner: "users will think its demo not real
just exsemple"). A program still gets `untested: true` (the API's answer, the
export's `flags.untested`).

**No made-up numbers** (2026-11-30; `lib/data/house-data.ts` `noSales`,
`lib/engine/own-resale.ts`, `components/report/own-result.tsx`). With a data
provider connected, a house no sold prices can be had for comes back with no
sold homes at all (`provider: "none"`, `noSales: true`, the reason in
`fallback`), and where the house's own record had been read before the search
failed, with what that record says of it. The analysis then answers with a
`base` in place of a `report`: the house, the asking price, the terms, the
flags the photos and the year raise, and a plan that prices what the photos
show each part needs and says nothing of what a part adds
(`lib/engine/renovation.ts` `costOnlyPlan`). If nobody gave the living area
either, it ends before the photos are read, free, and says so (the work is
priced by the square foot). The run counts toward the month: the photos were
read, and the note says so.

The screen shows what is real and no value: the price and the work as
figures, and "Need your resale value" where the offer, the resale and the
profit would stand; no verdict, no colour, no comparable sales (it says there
are none and why, in the card that holds the field). The person enters the
resale value they expect after the work. From then on the deal is worked on
that number by the engine's own function (`ownResaleReport`, the same in the
browser and on the server), it is called "your resale value" wherever it is
shown, and it is never a bare GO: where the numbers work the verdict says
WORKS BY YOUR RESALE VALUE, because nothing checked the number.
Deal Studio opens on it with a cost side only: every approach and every scope
sells for the person's number (they change it themselves if another scope
would sell for another price), nothing is an estimate of what a part adds,
and "Find the highest profit" is not offered (with one resale for every scope
it would be the cheapest scope).

A deal with no sold prices behind it is saved as `provider: "none"` with its
base and the person's number, and never a report: whenever it is shown or
saved, the server works the deal out again from the two
(`lib/deals.ts` `dealReport`). Without a resale value its columns hold the
price and the verdict `NEEDS RESALE`, and its card says "Needs your resale
value". `saveOwnResale` keeps a new value with a saved deal and works a kept
scenario out again on it. Quick numbers, where a provider is connected, is
the same thing about no particular house: a price, a renovation and a resale
value, all the person's (`ownNumbersBase`).

What a saved deal is saved as is decided on the server
(`lib/data/demo.ts` `providerToSave`): a demo (only where no data provider is
connected), a result on real sold prices (put through the gate again first:
`gatedToStore`, above), or one with no sold prices behind it, which is never
a bare GO. Nothing else, so nothing saved is ever shown as a verdict without
saying what it rests on. What the browser sends back is held to the
analysis' seal and worked out again (above), and only that person ever sees
the deal.

**What the engine does with real records** (`comps.ts`, `ceiling.ts`,
`defaults.ts`). They differ from the demo's in four ways. *They do not say
what condition a house sold in*: no sale is adjusted for condition, the value
is what homes like this one have been selling for and not what the
best-finished one fetched, confidence is never HIGH, and the ceiling is drawn
from the dearest tenth of the sold homes of similar size that were read
around the house and stand in its zip code (ten or more), not from
"renovated" ones. It is said as that, never as "the zip code's": the rest of
the zip code was not read. Such a ceiling is a rough guide and never a cap:
it sets the finish level the remodel plan advises and takes no line out of
it, and where the homes sold right around the house went for more than it,
the report says the ceiling is not known. *They leave facts out*: a fact one
side does not give (a garage's size, as a rule) makes no adjustment, is named
on the comp's row, and is shown for the house as "not known", never as a
number. The one place a number is assumed is the remodel plan's bathrooms
line, which prices an unknown count as two and says so. *They carry prices
that were never a market price*: a sale whose price per square foot is under
a quarter or over four times the median of all the sales read (five or more)
is left out, and the report says how many were. The band is that wide on
purpose: at half and twice it would leave out a street that really is cheap,
or dear, next to the mile around it. A sale dated before the year the house
was built was the sale of the lot, and is not read as a sold home at all;
nor is a "price" under $10,000. And a new house's record shows the builder's
purchase of the lot until the finished house sells: a sale in the year the
house was built at under half the going rate per square foot is left out as
that (six of them on a new street were the nearest comps of every house on
it, and put a $520,000 house at $133,000). *They are old*: a sale reaches
the records about three months after it closes (seen on real answers for
Seattle and Graham, 2026-11-25); older sales are taken at the price they
sold for, with no rate for time until one is fitted, and a newest comp older
than four months is a risk flag. Land does not count the same by the foot at
every size: the first 10,000 sqft of a lot in full, the rest of an acre at a
quarter, acreage beyond at a twentieth (a flat rate once threw out four comps
of five for a house on an acre).

**Listing against record.** Where the listing and the public record disagree
(living area a tenth apart, a bedroom or a whole bathroom, the year by more
than two), the result carries a risk flag that says both and why it matters:
space the county has no record of is often work done without a permit. The
valuation goes by the listing.

Not measured: how right any of this is. The check of RentCast on 20 real
houses and the accuracy test against completed flips are the next two steps;
`npm run rentcast:check` is the tool for the first, and its requests come
out of the same plan as the site's (see the budget above).

## Deal finder

`/app/find` (`lib/data/deal-finder.ts`, `lib/engine/screen.ts`,
`components/finder/`). A person sets an area (one to five zip codes), the
asking prices to look at, the profit they want after the renovation (at
least $1,000; "60k" is read as $60,000), how much repair they expect (light,
medium, heavy) and the kind of home. flip reads the homes for sale there and
the homes sold there in the last year, gives every home for sale a first
look, and shows them on a map and in a list, the most promising first (a
thousand at most, with how many there were). It needs real sold prices
(`RENTCAST_API_KEY`); without them the page says it cannot search.

**Three setups** (2026-12-02; `lib/finder/setups.ts`, `components/finder/compare.tsx`). The numbers of the form
are one of three sets a person keeps, each under a name of their own ("Low budget"): its price range, the profit
wanted, the repair and the kind of home. The ZIP codes are the same for the three. Each setup has its own list of
homes; moving between setups searches nothing and looks nothing up, and a list that is for earlier numbers says so
and offers to update. A list is the result of its own ZIP codes only (2026-12-03; `listAgainstTyped`): it is shown
as it was while the field holds its ZIP codes, and as soon as the field holds a complete ZIP code that is not one of
its own, its homes are not shown (no cards, table, map, counts or closer look), in the setup showing, the two others
and the comparison alike. A box says what the list is for, with "Find deals in …" (what Find deals does: it says
first if it would use lookups or open a ZIP code) and "Back to …" (the list's ZIP codes back in the field, the list
as it was, nothing asked); while the ZIP codes are not finished it offers only the way back. A question (what a
search may cost, which names its ZIP codes; a ZIP code that is not open; a closer look's yes) is put only while its
own setup is showing and stands only while the field holds exactly the ZIP codes it is for: the field changed, and
it is dropped with nothing spent or taken. A price range that holds none of a ZIP code's homes says how many are
for sale there outside it ("At least" where more were for sale than are read at once). **Compare** shows the three side by side (homes in the price
range, hot, to check, warm, and the most promising home with its profit, asking price, repair and most to pay), each
figure the one the setup's own list shows; "the same homes" is said only where the three are one kind of home from
one read, and a ZIP code a setup could not read is named in its column and read again by the next comparison. The
setups still to work out go in one request
(`POST /api/v1/deals/compare`, `findMany`): the ZIP codes are read once for all the setups of a kind of home, so
three setups of one kind cost the lookups of one search, and a setup of another kind is its own read, said before it
is made. A comparison opens no ZIP code, takes no free one and none of a plan's: with one that is not open it stops
at the door like a search, and the search of the setup showing is what opens it. An open ZIP code is never opened or
charged again for another setup. The list says when its homes for sale were read; working a setup out again never
moves that time. The setups, the setup last shown and the ZIP codes last typed are kept on the account
(`FinderSetups`, one row a person; `PUT /api/v1/deals/setups`, checked with a search's own limits), a little after
the form changes (a setup whose numbers cannot be kept as they stand is kept with the last that could; a save that
failed is tried again and the form says so; a change made just before leaving is sent as the page goes). Once a
setup is changed its profit wanted is its own and no longer follows My numbers. The lists themselves are not kept,
but a reload brings them back by itself (the audit of 2026-12-02, RF-05): the three are worked out again in one
request (`POST /api/v1/deals/compare` with `free: true`) ONLY where that costs nothing, all of it kept today and the
ZIP codes still open; no lookup is used and no ZIP code opened or taken, and what was showing comes back, the
comparison included. Where it would cost lookups, or a ZIP code is no longer open, a line says so and what to press,
and nothing is spent. ZIP codes handed over in the page's link stand over the ones last typed, and nothing is brought
back for them.

**What is asked, and what it costs.** For each zip code and kind of home:
its homes for sale (RentCast's sale listings), whatever their price, one
request (500 at most), kept a day, since listings are updated daily; and its
homes sold in the last twelve months, one or two requests (1,000 at most),
kept a week. Where more are for sale or sold than that, what was read is
said to be a part. So a zip code and kind of home not searched that day
costs two or three lookups, and nothing again that day: another price range,
profit target or repair is worked out from what was kept. Before a search,
the page asks the server what it may cost (`estimate`, from what is kept,
asking nothing) and, unless that is nothing, says it and waits for a yes.
Every lookup goes through the same budget, person's share and rules as an
analysis (`lib/data/asker.ts`, shared with `house-data.ts`). A search's
requests have 60 seconds; valuing what they returned takes a second or two
more. A zip code that could not be read is named with the reason: the
lookups used up, the service not answering or refusing flip, or the search
running out of time before it was read in full (nothing was sent for it).
Of a listing, flip keeps where the home is, its size, rooms, year, lot,
price, kind of sale (Standard, Foreclosure, Short Sale, New Construction),
days listed and MLS number, and who listed it: the listing agent's and
office's names, phones and e-mails as the listing publishes them, held to
sane values (`lib/listing/contact.ts`: whole characters, no hidden or
direction-changing ones, nothing cut into another value, plain email
characters only, extensions kept; 2026-12-01, the owner's
"Agent's name + phone": "Listed by …" with a phone link on each home, its map
card and its full analysis). A property record's owner (name, mailing
address) is never read.

**The first look** (`screenListing`). The full analysis's own valuation and
deal math, against the sold homes of its kind within a mile and twelve
months, from the zip codes searched (a home near the edge of one is compared
only with those, and the page says so), with one thing guessed instead of
read: the repair. The value is what homes like it sold for around it, in
whatever shape they sold, as with all public records, and the page calls it
that ("Similar homes sold for"), never an after-repair value. RentCast gives
no photos and no description for a home for sale, so the repair is the
person's choice, priced at the full analysis's own rates for a house in that
condition (light $18 to $35 a square foot, medium $30 to $60, heavy $55 to
$100; the likely figure is used, with the usual 12% reserve). A home is
*hot* when at least the profit wanted is left at the asking price after the
repair and every cost of the deal, on solid comparable sales; *check the
comps* when that profit is left only on weak ones (2026-11-30, the owner's
decision "Check the comps"); *warm* with some profit short of it, *no
profit* without, and *can't value* when its listing gives no living area,
no home of similar size sold within a mile of it, or the homes that did all
differ from it too much (each said as that). A home's own last sale is not
one of its comps. Hot homes are bigger, orange pins on the map; every pin
says what similar homes sold for, from how many sales and how sure. The
profit's colour and words in the list, on a phone's cards and in a pin's
popup are the full analysis's own rule (`lib/engine/deal-line.ts`
screenStanding, see "What a colour means" under Deal Studio), on the figures
the first look worked out, the downside among them: a hot home that loses
with the value 10% lower and the repair 20% higher is amber, "Thin
downside", never green for its heat alone, so it is not green here and amber
in its full analysis for that. "Most to pay" is the offer in whole dollars,
rounded down, as everywhere. Nothing
here is a verdict: the page opens with "A first look, not a verdict", the
API answers `untested: true` and no verdict, and a home that needs more than the
repair chosen looks better here than it is. The first look does not list
the sales behind each value; a closer look and a full analysis do.

**Weak comparable sales: "Check the comps", never hot** (`lib/engine/heat.ts`).
Solid means what a result's GO needs (Medium confidence: five or more sales
like the home, within a mile and a year, their prices within 18% of each
other); anything less is Low, and on a Low value a home is never hot, as a
result is never a GO (one rule, `lib/engine/confidence.ts` weakComps, used by
the gate, the low end a deal is worked from, the heat and the colour). Why it
matters: the first look reads one year of sales in the zip codes searched and
looks no further than a mile, so where it finds three sales, all high, it
reaches the target on them; a full analysis of the same home must search
wider (two and a half miles, eighteen months), may find lower sales there,
and works from the low end of a range that is now far apart. The owner saw
exactly that: a home hot in Find deals lost money in its full analysis.
Such a home is listed after the hot ones, with an amber badge "Check the
comps", an amber pin with a broken ring, its profit amber "Check the comps",
and why in a few words ("only 3 comparable sales"); a closer look takes it
too, and looks again the way the full analysis does (wider where there are few
sales: it widens until five are found, so a home whose sales are only far apart
in price is looked at on the same mile and year). A screen kept or sent before
the rule is read by it (`heatShown`: "hot" on a Low value is "check"; a heat
the page does not know is "can't value").

**A closer look** (`check`, "Check the hot ones"; with homes to check the
comps of among them, "Check the comps of 1 home" or "Check 5 homes: 3 hot, 2
to check the comps"). Up to five homes, the hot ones first, are then
looked at one by one, as an analysis does before its photos are read: the
house's own public record, and the homes sold right around it
(`house-data.ts`, two to five lookups a home), with the listing's size and
rooms over the record's. It works from the search as it was kept and never
searches an area again; the page says what it will cost before it runs. Each
home then says what it was checked against (how far and how far back, when
read, whether a part), lists the sales its value was drawn from, or says why
its real data could not be had. All of it keeps to one clock of 100 seconds
from the moment it is asked: a home it cannot start in time is skipped, and
says so.

**Into the full analysis.** "Full analysis" opens `/app/analyze` in a new tab (the
search stays where it is) with the home's address, asking price, size and
rooms filled in (`from=finder`, `lib/listing/prefill.ts`), marked as filled
in from a deal finder link (the browser's word for it, like a pasted page),
and the analysis starts by itself. The link carries the search's repair and
the profit the search (the setup) asked for (`target=`): the analysis of
that home is held to that profit, as its first look was, never to another
figure (the audit of 2026-12-02, RF-01: a $45,000 setup opened an analysis
on the $60,000 of My numbers). The form says so; everything else of the
deal is the person's own numbers. "Add photos" on a deal no photos were
read for carries the target that deal was held to. What starts it is not in the link: the
click (or a middle click) leaves a note for that home in the browser's
storage for two minutes, which the page takes, once, one tab at a time where
the browser can see to it (`lib/finder/hand-off.ts`). A reload, Back, the
second tab of a double click, or the same link from anywhere else finds no
note, and the form waits for the button: no one can spend a person's
analyses by sending a link, and one click is one run. RentCast gives no
photos. Where the RenoFlip browser button is installed, the page first reads
the home's Zillow page through the person's own browser (`lib/finder/zillow-read.ts`:
Zillow's search for the address, which opens the home's own page or a page of
results whose links spell the address; that page is used only when it says it
is this home at about this price, with photos; 15 seconds in all, free), and
its photos go in as a pasted page's would. Otherwise the server looks for the home's listing by its address on
Estately (`lib/listing/resolve.ts`, as for a link a portal will not let it
read) and uses that page's photos and description only when the page says
itself that it is this home (`notThisHome` in `lib/listing/same-home.ts`): its own
address, with the home's number, the first word of its street and its zip
code, the same unit and directions when either address gives them, the same
street type when both do (`streetDetails` in `lib/listing/address.ts`), and,
when it gives a price, one within 15% of the asking price (another price may
mean an older listing, with older photos). The finder's price, size and rooms stand over the
page's. When no photo of the home can be had (no page found, the one found
not used, or none of its photos fetched), the analysis does not stop
(2026-11-30, the owner's "Full analysis never stops"): the link carries the
search's repair (`repair=light|medium|heavy`), and the work is that repair,
the price list's jobs for it, the same the first look priced
(`lib/finder/no-photos.ts`). No AI is asked. The result says so in one note
with "Add photos", and is never a GO: the gate's reason `NO_PHOTOS` (CHECK
FIRST, `lib/engine/gate.ts`) rests on `Report.noPhotos`, which the result's seal
covers, so a saved deal, Deal Studio and a kept scenario keep it; on the
person's own resale value too (never WORKS). It counts as one of the person's
analyses, as any run with a result does. A finder link without a repair (from
a page before it) ends before the AI as it did, at no cost, and says why. The
data the closer look read is used again at no cost.

**The map** (`components/finder/deal-map.tsx`, MapLibre GL since 2026-11-30;
the owner: "more modern and interactive", "legit and better map"). A vector
map drawn in the browser on OpenFreeMap's light "positron" style
(openfreemap.org: free, commercial use allowed, no key, no limit on map views;
OpenStreetMap data through OpenMapTiles, credited on the map), and a
Satellite switch to the USGS National Map's aerial photos (USDA NAIP, public
domain, the lower 48), credited too (`lib/map-tiles.ts mapLooks`;
`MAP_STYLE_URL`, an https MapLibre style, takes the map's place). Each home is
a price tag in the colour of its heat, as on a real-estate site; pressing one
or a row of the list opens its card above it. The page scrolls over the map:
⌘/Ctrl and the wheel, or two fingers, move it. MapLibre's worker is copied to
`public/maplibre/` after every install (`scripts/maplibre-worker.mjs`, from
`postinstall`), as the bundle cannot place it. `MAP_TILES=off` draws the
homes on a plain background (the local stand). Every word in a card is set as
text, never as markup.

**Where to open** (2026-12-01, the owner: how low to offer, from days on the
market, the history, overpricing and a falling market, "and just kind of give
a brief explanation why"; data: "free data first", no lookup). Under "Most to
pay" each valued home says where to open, and behind "Why" each signal with its
own figures, and what could not be judged (`lib/engine/offer-advice.ts`, from
`lib/data/market-signals.ts`). A signal is said only where the figures hold it
up (the review of 2026-12-01):

- on the market 30 days or more and 1.5 times as long as the other homes for
  sale in its zip code (the search's own listings, itself left out; not for new
  construction or a short sale);
- taken off the market and listed again in the year before this listing (its
  listing periods in RentCast's `history`; RentCast records no "pending" and
  no price cuts and does not say why a listing ended, so the words do not
  guess: "a sale that fell through, or a listing withdrawn or expired"; a
  listing that ended in the home's own recorded sale, a flipper's purchase
  say, is not counted; a listing with no history at all is "not known");
- asking 95% or more of the value the same row shows, with the repair still to
  do;
- sold prices a square foot in its zip code, the last six months against the
  six before, only where the change is clear (twice the spread of the two
  middles, read off the sorted sales, and 5% at least): a flat market is
  called "falling" or "rising" under 5% of the time, a 10% fall is caught
  most of the time with 120 sales a year. A busy zip code's seasons can pass
  that test, so a fall adds only half of itself (3% at most) and the words say
  "part of a half year's change can be the season".

Every listing leaves 2% of room; each signal adds its own; 15% at most. Always
2% or more under "Most to pay" (room to come up to it): where that is what holds
the opening offer down, the person's target is the first reason; where the target
needs more than five points past what the signals support, it says "Needs $X ·
a long shot" beside what they do support; past 35% off, "no realistic offer
reaches it". What is not known (a listing kept from before its history was
read, too few sales) is said as not known, never as "nothing says so". It is a
rule of thumb, never a promise. The weights are a judgment, not measured: worth
checking against real accepted offers once there are some.

**Where to open in a full analysis** (2026-12-01, the same ask: "look at the
history if it's been pending or not"). The purchase price panel says where to
open under the most to offer as it stands (it follows the target), with the
same Why, from the listing's own asking price (never a price typed to
analyse). A listing page's price history is read where the page brought it
(`lib/listing/price-history.ts`): Zillow's page data for the home the page is
about (never another home's in the same data; rentals left out, marked, or a
rent-sized price under a tenth of what the history asks for the home), else the rows under a "Price history",
"Sale history" or "Property history" heading in a page's text that keeps its
lines; a page in one run of words gives none. Since the home last sold, each
counted where it ends in the year before the analysis
(`lib/listing/listing-offer.ts`):

- a sale that fell through: under contract, then listed for sale again within
  120 days of the contract's last step at no more than 10% over the price before (+2.5% each, 5% at most,
  counted once however many steps). Back much later or much higher is most
  likely a sale the record does not show (sold off the market, a state that
  keeps sale prices private): nothing is said, and the prices before it are
  another owner's. A price changed under contract is the contract's;
- taken off the market (from a listing for sale) and listed again, said
  beside it (back at much more than before: most likely an unrecorded sale,
  and nothing is said);
- price cuts, "from $X to" the asking price only where the history ends at
  that price.

Days on the market come from the page's own line ("12 days on Zillow"), not
for new construction or a short sale. A listing the page says is pending,
under contract, sold or off the market gets no opening offer, and says why;
where the page has no status line, its price history's last entry says it (a
contract with only a price agreed in escrow after it, a sale, a removal). Where
the price analysed is not the listing's, or the listing was read from a copy
on another site, the box says which price it works from.
"Asking close to what similar homes sold for" is said only where the resale
comes from sold prices, never of the person's own figure. Where sold prices
nearby are going is read by Find deals for a whole zip code and is said as not
known here, pointing there; the panel says Find deals' figure can differ.

**A home from Find deals keeps its market** (2026-12-01, the owner's "Carry
market into analysis"). Find deals' link to a home's full analysis carries the
home's zip-code market as that search read it (`lib/listing/listing-market.ts`:
its days against the other homes for sale there, where sold prices there are
going, RentCast's listing periods, its sale type, and the search's day), in a
few short parameters with the server's seal on them
(`lib/listing/market-seal.ts`: an HMAC over the person's account, the home's
address and those figures, made by Find deals' answer). A link can be typed,
edited or sent by anyone: the analysis keeps the market only where its seal
checks out for that person, that home and those figures, and only within a
week of the search (`lib/api/analyze.ts`, and again when a deal is saved);
anything else is dropped, and the panel says why (the search more than a week
old: search again; or figures that could not be checked as the person's own). The full analysis then says where to open from the
same signals Find deals did (the search's days against the search's own homes;
listings pulled and listed again from the page's history where it speaks for
the whole year or has pending sales of its own, else the search's), and the
panel says which of them came from which day's search. "Analyze again" from a
saved result carries no market. The opening offer can still differ: its
ceiling, its resale and the listing page read are the analysis's own.

**The zip code's market statistics** (2026-12-01, the owner: "use this info in
Renoflip for a better, more accurate suggested offer and why this offer").
RentCast's `/markets` answer for a zip code (`lib/data/zip-stats.ts`): its
homes LISTED for sale month by month over the last 14 (listings' figures,
never sales'; every listing seen that month, sold ones too), by property
type: how many, the middle of their days on the market, the middle of their
asking prices a square foot. Always the LAST FINISHED month: RentCast's newest
month is the one in progress (on its 1st, a copy of the month before), and it
is never weighed against a whole month a year before. One lookup a zip code,
kept a week and shared by every search and analysis of it: Find deals asks
only after every zip code's own homes were read, and only where homes came
back; an analysis asks beside its photo reading, only with real sold prices
and a listing with its price, of the type its sold homes were searched by.
A 5-second limit: for all of a search's zip codes together, asked at once after their homes were
read, and for an analysis beside its photo reading. Where to open takes,
for the home's own type only (never every type together):

- days: the home's days against their middle that month (10 listings or
  more; the season is in it: a zip code's homes may go in three weeks in May
  and take two months in November),
  before the search's own homes;
- homes listed against the same month a year before (30 or more in both): 25%
  more AND staying on the market longer +1% ("sellers have more competition"),
  25% fewer and going faster −1%; only past a count's own ups and downs, and
  the days moved by 5 and a tenth at least;
- asking prices a square foot against a year before, only where sold prices
  give no trend and the change is 8% or more, said as asking prices.

The market-wide reasons (sold prices, asking prices, homes listed) add 3% at
most together. The analysis seals the figures for the person and the house
(`market-seal.ts` sealZipMarket); a saved deal keeps them only with that seal.
A /markets answer with no sale figures (rentals only) is kept a week like a
404; a listing under contract or sold asks for nothing.
The panel names them: "Homes listed in 98000: RentCast's market figures for
November 2026". A zip code RentCast has no statistics for (404, not billed),
or that cannot be read in time, and the offer is worked as before. The
published lookup counts include them: an analysis 2 to 6, a search 2 to 4 for
each zip code not searched that day.

**This neighborhood** (2026-12-01, the owner: "this location, with a similar
house in good condition, renovated, can hold a maximum price … so at the very
beginning the flipper sees his ceiling … and say we're in a declining market,
a steady market or an uptrend market"). First on a result, and one line on
each Find deals home; nothing here asks for a lookup.

- The top price here for a home this size (`lib/data/market-signals.ts`
  zipCeiling): of the sold homes a search read in the zip code over the year
  (its type), those within a quarter of the home's size; the top tenth of what
  they sold for a square foot (`lib/engine/ceiling.ts`: recency-weighted,
  prices far from the rest left out first), times its size. Ten such sales at
  least. It goes into a full analysis with the home's market, in the link and
  under its seal (`mCeil`). A result with no search behind it says its own
  ceiling from the sold homes near it; with too few for one, the highest
  similar sale near it, said as one sale and never as a ceiling
  (`lib/engine/neighborhood-top.ts`). The resale the deal is worked on is set
  against it: under it, at it (within 3%), or over it ("check the comps").
- Where the market is going (`lib/engine/market-read.ts`): Rising, Steady,
  Cooling or Declining, with each figure it rests on. Prices: sold prices a
  square foot, the last six months against the six before, only where the
  change is clear (`trendOf`); asking prices a square foot against a year
  before, 3% or more. Supply: a quarter more homes for sale than a year before
  AND a quarter (and a week) longer on the market. Rising = prices up and homes
  not piling up; Declining = prices down; Cooling = level prices with homes
  piling up; Steady = level, or the two prices disagreeing, or up while homes
  pile up. No word at all where nothing can be compared.

**The deal's colour** (2026-12-01, the owner: "if this house is in profit,
show green; if it's negative, not worth it, show it in red"). One rule
everywhere (`lib/engine/deal-line.ts` dealStanding): green where the target is
made, holds on the downside and rests on solid comparable sales; amber for a
profit short of any of that; red for none or a loss. A result's card wears it
across its top and in its heading, and its profit tile is that colour whole;
the most-to-offer tile is a neutral dark, never green. A Find deals card wears
it under its picture. On made-up demo sales the colour is soft and hatched.

**When there is nothing to buy** (2026-11-30, the owner: "say … there is
nothing at this time for sale that would give you opportunity to make
money"). Homes for sale but none reaching the target: "Nothing for sale here
right now would make you money at your target", how many were valued, and
what to try. Nothing for sale in the range: "Nothing for sale right now in
98036 between … so no deal to make money on here today". A zip code that
could not be searched (lookups used up, the service down) says so in its own
notice and is never said to have nothing for sale.

Not built yet: saved searches checked every morning, and an e-mail when a
new hot home appears (part two, on the owner's word); areas other than zip
codes; the listing's price history; a closer look saying where the listing
and the public record disagree (the full analysis does). Searches are not
rate-limited: they ask no AI, and their lookups are budgeted. Not measured:
how many of the homes called hot really are good flips.

## What the listing said

`lib/listing/` keeps what a listing page says instead of three numbers: its
description as written, its facts, each with where on the page it was read
(`data`, `text`, `meta`, `link`) and the page's own words, and the labelled
lines of its detail sections ("Sewer: Septic Tank"). They come back with the
result as `listing`, show on the listing card, and are saved with a deal.

**A sentence is not a fact** (`listing-facts.ts`). A page says many things
that look like a fact about the house and are not: "detached shop built in
2019" in the remarks of a 1948 house, a month's "Property taxes $452" in a
payment calculator, the bedrooms of the similar homes further down. So a fact
is taken only from a place that says that one thing: a line of its own
("Built in 1987"), a label beside its value, or the page's own data when
every mention of it on the page agrees. Where the text states a fact twice,
the first statement stands: a page says its own house first. A reading that
needs a unit or a period and has none ("Lot size: 7,405", "HOA: $420") is not
guessed at; its line is kept among the details as written. Text with no lines
to go by (the
button on a listing page hands over one run of words; a link preview is a
sentence) gives only `loose` readings: shown with the words around them,
never used for the numbers.

**The house's own part of the page** (`zone.ts`). A listing page goes on to
show other homes, and their prices, rooms and addresses are never this
house's. Everything is read from the lines before the page turns to them.
That turn is told by another home, never by words alone: "Similar homes" also
stands in a row of tabs under the price, and "Other listings by this agent"
in the header card, where what follows is the house itself. Another home is
a card: a price the page has not given before, by itself on its line, with
an address the page has not given before beside it (a whole address, or only
its street). The house's part ends at a heading over other homes that such a
card follows, and, whatever the heading says, at such a card with bedrooms
under its price once the page has given its own price and rooms and gone on
to describe the house. A price with rooms under it and no new address is the
house itself: its own price box under its remarks on a two-column page, an
estimate with the house's rooms repeated under it.

**The headline** (`fetch-listing.ts`). Beds, baths and living area are read
where the page says them side by side, each number with its own unit ("4 bd
3 ba 2,340 sqft", "4 BR | 3 BA | 2,340 SF", "Beds: 4 / Baths: 3 / Sq Ft:
2,340"), or where it states them on lines of their own ("4" over "beds",
"Approx. 2,340 sq. ft."). Whichever the page says first is the house's, and
the other fills what the first left out only when the two agree wherever
both speak. Words between the numbers make a sentence, and a sentence is not
read. The page's data is used when it contradicts none of that, and a link
preview's sentence counts first only when it gives all three.

The asking price is an amount of $10,000 or more that nothing says is other
money: an estimate, a value somebody put on the house, a past sale, the size
of a price cut, either end of a range. That is said by a label right before
the amount on its line, or by itself on the line above it ("Home value" /
"$561,200") or under it ("$561,200" / "Estimate"). The price a listing used
to have, shown right after the price it has ("$549,000" / "$575,000"), is
other money too. An amount standing by itself on its line, or behind the word
"price", is believed before one inside a phrase ("$40,000 in upgrades"),
wherever the two stand. It is looked for just above the rooms, then at the
top of the page, then in the dozen lines under the rooms. When what stands
above the rooms is the house's own other money (what it sold for, an
estimate of it), the page has no asking price and none is taken from further
down; when it is a lender's banner or the size of a price cut, the price box
under the rooms is still read. A text with no lines (the button on a listing
page) has nothing standing by itself: there what is above the rooms comes
first, and a small amount beside a much larger one gives way to it.

An address is read backwards from ", ST 12345" (or "City ST 12345", the post
office's way, when the street is on the same line). Its house number is the
first number of the run before the city ("1234 E 4500 S", "45200 12 Mile
Rd"), not counting what a number is counted in ("2 bd 1 ba 850 Square Feet
712 Day Lily Ln") or a number with a name between it and the next ("Sq Ft
850 Windfall Realty 100 Main St"). A city by itself on its line takes the
line above it as its street only when that line is a street and nothing
else: the line over a city can also be "Built in 1987" or "1 of 37".

Of several addresses on a page, where each stands says whose it is before
any word does: the house's is beside its price or its rooms (over them,
between them, right under them), failing that above them. What stands over
an address only settles between two that stand alike: a site's own name, a
breadcrumb or "Listed by" over the house's own address is ordinary, and so
is an office's address under the same words in the price box or at the foot
of the page.

**Which facts the valuation uses** (`subject.ts`). Living area, bedrooms and
bathrooms from the listing, as before, and the year built when it is not a
loose reading. The listing's lot and garage are read and shown but not used:
a misread lot ("on a 1/4 acre lot") once emptied a comp set. With real
records connected the lot comes from the public record instead, and counts
less by the foot the larger it is. `subjectSources` in the result says, fact
by fact, whether it came from the listing, the request or the provider's
record, and the report says the same in words.

**The description.** Everything under its heading on the page, bullets
included; the page's own data when that carries the same words in full; and
failing both, the first long paragraph of prose, marked as a guess. A link
preview's summary is kept as a summary, with the note that the description
itself did not come through. The longest string called "description" in a
page's data is usually the cookie notice, and is not a rule.

**One house at a time** (`form.ts`, `house.ts`, `address.ts`). A reading
belongs to the link it was made with. When the form moves on to another house
(another link, or a pasted page with another address, or failing an address
another price, bedroom count or size), the reading goes, the photo links it
filled in go with it, and so does the asking price, typed or not. Photos the
person added themselves stay, the form says so when a link is pasted beside
them. A pasted link starts nothing (2026-11-30): it fills the form, the
extension reads its page through the person's own browser at once where it is
installed, and the Analyze button starts every run. Only a press elsewhere
that is itself the run starts one by itself: Home's "Analyze this house" and
the deal finder's "Full analysis", once each (`lib/finder/hand-off.ts`). The API refuses
a `listing` whose own link is a different page from `listingUrl`, and one
whose address is a different house from what the server read at the link.
When the site turns the server away the reply says `blocked: true`, also when
the person's browser had read the page.

**A pasted link's photos, found by the home's address** (2026-12-08). A
person who pastes a Zillow, Redfin, Realtor.com or Homes.com link should get
the full result, read from the listing's photos, in the one press, with
nothing installed. Those sites refuse RenoFlip's server, so the listing is read
on Estately, which serves its pages, found by the home's address
(`lib/listing/resolve.ts`). Three things kept that from working, each seen on
real homes for sale that day, and each is now handled:

- **The address in the link was not enough.** A Homes.com link has no ZIP
  code, so nothing could be asked with it; a short link says no address at
  all. Now, once the for-sale records have given the home's whole address
  (below), the listing is looked for again by it (`lib/api/analyze.ts`
  `pageByAddress`), unless it is the very writing already asked with
  (`refused.ts` `sameWriting`). The same for the address a person types on the
  question step. A city is also tried written the other way (the records say
  "Saint Petersburg", Estately's links "st-petersburg": `estatelyCandidates`,
  six links at most).
- **The page's tags show 7 of a listing's 35 photos.** All of them are in the
  page's own data, one JSON script (`lib/listing/estately-page.ts`
  `allImages`): the listing's first 16 are taken from there
  (`MAX_LISTING_PHOTOS`), in the 900 size.
- **The address alone leads to the EARLIER listing of a home that was bought,
  renovated and put up for sale again**: the sold one, with the photos from
  before the work and the old price (how the owner's first real Zillow listing
  came through as 1 photo at another price on 2026-11-29). The page's data
  says whether it is for sale now (`status`, `soldDate`) and names the
  address's other listings (`duplicateMlses`): a sold or off-market page is
  never the answer, the pages it names are tried, and when none is the
  listing now, nothing is found.

A page is used only when it is a listing's own (it carries that data: asked
for a home it does not have, Estately has answered with another kind of page
under the same link, whose photos were nearby homes'); for this house (the
data's own address, which must be there and be the same number, street and
ZIP code, `address.ts` `sameAddress`; then, at each of the three looks,
`same-home.ts` `notThisHome`: unit, directions, street kind, and, where the
home's price is known, an asking price within 15% of it); and the home's
listing now (a status known to mean that: active, pending, under contract,
coming soon; a rental, or a word not known here, is not taken, and the word
is written to the log). Its photos are the data's own only, never topped up
from the page's tags. The look has its time (`RESOLVE_MS`, 14 seconds for all
its pages together) and never fails a run.

Such a page is the listing now, so the result says so plainly at its top
(`older-copy.ts`, `readFrom.current`), as it was when it was read (a saved
deal is opened weeks later): where it was read, that the site "showed it for
sale" (or its status in its own word: "as pending"), how many of its photos
were READ (`readFrom.read`, counted once they are fetched and sent; the page
may have given more), and the asking price; no word of an older copy, and no
browser button. Where the photos found cannot be fetched, by any of the looks,
the home goes back to what it was before the page (it then says nothing of a
page or photos that were not read): a pasted link is asked the question
below, as when nothing is found, never told "none of the photo links could be
fetched"; a Find deals home runs on its repair choice and says the photos
found could not be fetched.

An independent review of this change (2026-12-08) found eight things, all
fixed and each with a test: the first look took a page without holding it to
the link's words (another street at the number, another unit); "for sale now"
was said of a pending listing; the photos said were the page's, not the ones
read; the Find deals look kept a page whose photos did not come; a status
word not known was taken; the page's data was found with a pattern that a
hostile page could make take minutes; the words were in the present tense on
a saved deal; a listing with few photos was topped up from the page's tags.

Tried from a developer's Mac on 2026-12-08 with real homes for sale taken
from RentCast, in 19 zip codes of 16 states (`resolveByAddress` and
`notThisHome` as the analysis uses them): the listing was found, for sale
now, with photos, for **58 of 60** homes (56 with five photos or more; two
listings have only one or two photos of their own). The two not found: one
not on Estately, one where Estately answered with an area page. From
RenoFlip's own live server, Admin → Listing sources found three of
those homes on Estately (one each in Washington, Texas and Florida) the same
day. None of the nine other sites of "Listing sources" gave any of the first
twelve homes. This rests on one site that is not a licensed feed: it can
change its pages or turn the server away, and every run then falls back to
the question, as before.

On the question step's second request the for-sale records are not asked
again: for a home whose address the person typed there, the price is theirs,
and the listing found is held to it.

**A link its site refuses is not a dead end** (2026-12-05). Zillow, Homes.com
and Redfin turn RenoFlip's server away. Until that day the form then offered
three ways in that each needed setting something up (install the browser
button, copy the page, drag the photos), and the first real sign-ups left
there without a result; the owner: "users will never set it up." Now the run
goes on:

- The link's own words say which house it is (`addressFromUrl`: Zillow,
  Redfin, Realtor, and Homes.com's `/property/<street>-<city>-<st>/<id>/`,
  which gives no ZIP code; a short link is read where it lands). The home is
  looked for by that address in RentCast's for-sale records
  (`lib/data/for-sale.ts`: one lookup through the budget, kept a day, eight
  seconds at most, never an error). Only a record that is that home is taken,
  compared as every record is (`address-match.ts` `sameHouseAddress`: number,
  street, kind of street, unit, and ZIP code, or city and state where the
  link gives no ZIP code); the records' own writing of the address then
  stands. The records are asked only where they add something: no photos
  came, or the price or the whole address is not known.
- The 400 reply carries the home as the analysis takes it
  (`lib/listing/refused.ts`: `read.via: "records"`, the records' own address,
  price, rooms and size; what the person's browser had read stands over them)
  and `goOn: { address, found }`. The form shows it
  (`components/report/refused-panel.tsx`) and asks one thing: **how much work
  does the house need?** Light, Medium or Heavy. Where the records had no
  price (and none was typed in the form) it asks for the price; where the
  link did not say the whole address (no address, or no ZIP code and no
  record), for the address. The panel stays, with what is typed in it, until
  a result is there: a run that is turned away or never answers leaves it to
  correct.
- One tap sends the home back with `repair` and no `listingUrl` (nothing is
  fetched again). The analysis runs as it does for a home from Find deals
  whose photos could not be had (`lib/finder/no-photos.ts`): the work is the
  repair choice, the result says no photos were read, and it is never a GO
  (gate `NO_PHOTOS`, verdict CHECK FIRST at best).
- Photos added on the panel or in the form (from a phone or a computer;
  screenshots work) give the photo reading instead: the panel then leads with
  "Analyze with these photos". A refused link pasted together with photos
  needs no panel at all where the records give the price: one press, read
  from the photos. With photos and something missing, it is asked for on the
  same panel before a photo is read (`needs-price`, `needs-address`). The
  home found is remembered for its link (`kept` in `components/analyzer.tsx`),
  so photos added after the first look go on as that home, with the address
  and price typed there. The panel also links to Find deals' map for the
  home's ZIP code. The browser button and copying the page are still
  there, folded away under "On a computer: two more ways".

The question step is a run that costs nothing and is kept as asked, not
failed (`UsageRun.why` `needs-choice`, `needs-address` or `needs-price`,
`lib/usage/why.ts` `ASKING_WHYS`): Admin → Users & money lists it as
"Stopped to ask", leaves it out of the failed counts, and says "1 stopped at
a question" for someone who never got a result; a message to Contact us does
not count it as a run that failed. A Homes.com link is read as an address
only on homes.com itself.

**Order of an analysis.** Whether there are sold homes to compare with is
asked before the AI is. A house nothing can be compared to ends there for
free, not after its photos were paid for.

**Reading pages in one pass** (`html.ts`). Tags, their attributes and the
visible text are found by scanning, never by a pattern that can run past a
tag's end: one page built for the old patterns took six minutes.
`listing-facts.test.mts` times pages built to be slow through every way a
page is read.

**Generated pages** (`corpus.test.mts`, `corpus-pages.mts`). Single test
pages were not enough: a rule added for one page changed what was read on
others. So one test builds ordinary pages out of small parts in every
combination: where the price, the address and the rooms stand (also with the
remarks before the price box, the way a two-column page reads), how each is
written, what a site puts around its price (a lender's banner, an old price,
a cut, an office's address), what stands over the address, and how the page
shows other homes underneath. It does that for four houses and reads each
page every way a page arrives. The price, the beds, the baths, the living
area, the address and the year built each have to be the house's own, or
absent where the page does not state it; and what a page says only of the
homes it goes on to show is not read at all. `npm test` reads a spread of
about 6,800 of these pages; `FLIP_CORPUS=full` reads all 20.4 million, which
takes several hours in one process and about half an hour with one process
per house and kind of page (the test's header says how).

**The whole gallery** (`page-gallery.ts`, 2026-11-29). A Zillow page shows
the first five or so photos as `<img>` and keeps every photo of the home in
its page data (`<script id="__NEXT_DATA__">`, or `hdpApolloPreloadedData` on
older pages), in a cache of answers each about a home. Read from the tags
alone, a listing with 13 photos gave 5. Where the data names the home, its
gallery is the photos: in the page's order, each in the largest JPEG no wider
than 1536 from the uncropped list (else its narrowest, else its plain JPEG
link), at most 16: alone when it has 5 photos or more (`THIN_GALLERY`) or at
least as many as the page's tags give. Only a thin gallery that is also
shorter than the tags is followed by the tags' photos it does not have
(`withGallery`), so data that lists a photo or two never loses the photos the
page shows; never otherwise, because a Zillow page's tags also carry the
nearby homes' cards (6 of the home's photos and 12 cards beside a gallery of
13 give the 13). Only the home the link names
(`.../12345678_zpid/`) is taken, or, where the link names none, the home the
page says it is about; a link and a page that name two homes, a page that
names none, and every other home in the cache give nothing from the data, and
the page is read from its tags as before. The button on a listing page (the
extension's `zillow-gallery.js`, and the "Send to RenoFlip" bookmark, from one
source: `zillow-gallery-script.ts`) reads the gallery the same way in the
person's own browser, with the same rule and the same `THIN_GALLERY`; a test
gives all three the same pages and they agree. A generated set
(`galleryPages`, 122,400 pages: where
the data stands, which list and sizes, how many photos, where the home is
named, what else the cache holds, what the tags show, whether the data is
whole, a page that shows more photos than its data lists, and one that shows
twelve nearby cards beside the home's photos) is read every
way a page with its data arrives, and by the button's reader too; `npm test`
reads a spread, `FLIP_CORPUS=full` all of it in about a minute.

**Another site's copy** (`older-copy.ts`, 2026-11-29). When a portal turns
the server away and the listing is read from Estately's copy (`resolve.ts`),
the result keeps what that copy itself held (`readFrom.photos`,
`readFrom.price`) and says so at its top, before the numbers: which copy, its
photos and what it asked (called the price the analysis used only when it is;
a price the person typed is said beside it), that it can be older than the
portal's, and how to read the portal's own page (the browser button there). Under five photos the note is
the strong one and says the rooms the photos do not show are budgeted unseen.
It never says what the portal shows now: RenoFlip could not read it.
Since 2026-12-08 a copy whose own data says it is the listing for sale now
(`readFrom.current`, an Estately page's) is not spoken of as older: the note
says where the listing was read, that it is for sale there now, the photos
read and the asking price, and does not offer the browser button. Deal
Studio's "that price is from a copy… which may be out of date" is said only
where the price is the copy's own and the copy does not say that (a home from
Find deals, or one found in the for-sale records, has the records' price).

Not exercised against real listing sites. The pages in the tests, generated
ones included, are written by hand in the way those sites lay theirs out;
how well the reader does on the real ones is measured in the accuracy step.

**Tests.** `lib/api/handlers.test.mts` runs both routes with stand-ins for
the session, the database, the network, the data provider and the AI;
`lib/vision/analyze-photos.test.mts` runs the photo reading against a
stand-in for the AI's API on this machine; `lib/data/` is tested against a
stand-in for RentCast's API (`rentcast-fixtures.mts`: made-up addresses in
the real answers' shape, each with an owner block the reader must drop). The
counting rules of both stores (usage limits, the data budget) run against a
real Postgres when one is named:
`FLIP_TEST_DATABASE_URL=postgresql://…@127.0.0.1/… npm test` (a database on
this machine with the migrations applied; the tests refuse any other host).

## How the valuation works

**Comp selection with progressive relaxation.** Start at 0.5 mi / 6 months /
±20% sqft. Widen tier by tier until at least five comps survive. Confidence
drops with every tier used. (Real sold records widen further, to 5 mi / 24
months: see "Real sold prices".)

**Appraiser-style adjustments.** Each comp is time-adjusted, then adjusted
line by line (sqft, lot, beds, baths, garage, age, condition) to look like the
subject *as renovated*. Any comp needing more than 25% gross adjustment is
thrown out even if the net is near zero: two big offsetting adjustments are
two guesses stacked.

**Weighted median.** Weight = distance decay × recency decay × adjustment
size decay × sqft similarity decay. One bad comp cannot drag the answer.

**Neighborhood ceiling.** Take renovated sales in the submarket over 12
months, time-adjust, take the weighted 90th percentile of $/sqft. Then

```
realistic ARV = min(comp-based ARV, ceiling × subject sqft)
```

If comp math says $700k but the block has never cleared $640k, the report
says $640k and tells the user not to over-improve. This one constraint
prevents the most common way flips lose money.

**Max allowable offer, closed form.** Financing and buy-side closing both
scale with purchase price, so the equation is circular. Solved:

```
P = [ARV(1 − cs) − rehab(1 + f·ltc) − holding − target] / (1 + cb + f·ltc)
```

**Verdict.** GO needs base-case profit at target *and* a positive result at
ARV −10% with rehab +20%. TIGHT is profitable but short of one of those.
PASS is a loss at asking.

## Deal Studio

Every result (a full analysis, Quick numbers, a saved deal) opens in Deal Studio: the deal worked again in the
browser, with the same engine the server used, as the person changes it. Nothing they do there asks the server, the
AI or RentCast, and nothing counts against the monthly analyses or the lookup budget; only **Save** writes.

**The deal in one line (2026-11-29).** At the top of every result and saved deal, inside the decision card under the
verdict (`components/report/deal-line.tsx`): **For sale at** (the asking price; "Your price" once it is changed, or
where it was typed in Quick numbers) → **Offer up to** (the most to offer for the target) → **Put in** (the renovation
with its reserve, the cash needed beside it) → **Sells for about** (the resale the deal is worked on) → **You make
about** (the profit, its margin and the months). On a wide card it is a row with arrows, on a narrow one a stack.
Every figure is the deal the card already shows (the analysis', or Deal Studio's live deal), so it moves with the
price, the plan and the timeline; nothing is worked out a second time. Under it one plain sentence says the same
(`lib/engine/deal-line.ts` dealSentences): on made-up sales that first; what to offer and how far under the price
that is, or that no price works; the work, the resale and the months (the low end of the range, called that, where
the comparable sales are weak); on real sold prices how solid those sales are (the confidence and its reason); and
always "An estimate, not advice." A step is a button that goes to what it is about (the price field,
Renovation budget, Resale & comps, Deal math); on paper it is a plain figure.

**What a colour means.** One rule, everywhere a profit is shown (`lib/engine/deal-line.ts` dealStanding, the tokens
`good` / `thin` / `bad` in `app/globals.css`, `components/ui/tone.tsx`), told by the engine's own comparisons for its
verdict (`lib/engine/deal.ts`), to the cent, so a colour and the verdict the engine worked out never disagree:

| | Where the deal stands | The engine's verdict | Said as |
|---|---|---|---|
| **green** | the profit makes the target and the downside (resale 10% lower, the work 20% higher) still leaves a profit | GO | "Makes the target" · "On target" |
| **amber** | the target is made, but not on the downside | TIGHT | "Makes the target, but not on the downside" · "Thin downside" |
| **amber** | a profit, short of the target | TIGHT | "Under the target" · "Under target" |
| **red** | no profit ($0 as shown), or a loss | PASS (shown as NO GO) | "No profit" · "Loses money" / "Loss" |

The colour is never the only thing that says it: the line says the words, and every other place a profit is coloured
(the approach cards, the comps tab's profit tile, the full deal math, the bar at the bottom, a room view, a deal's
card) carries the short form with its icon. The price is "at the offer", "under" or "above" it by the same comparison,
so the gap and the colour cannot disagree (a price 60 cents over the offer shows a profit a dollar short, and is
amber). The offer itself is shown in whole dollars, rounded down (`lib/engine/deal.ts` wholeOffer), wherever it is
named: the line, the lab, the approach cards, the comps tile, a deal's card, the deal finder's "Most to pay" and its
pins, and the engine's own sentences ("Offer $X or walk", "ABOVE your max offer of $X", "Max allowable offer at …
target profit: $X"), so one deal never shows two offers a dollar apart. A person types whole dollars, and the price
typed from what is shown must make the target (rounded to the nearest dollar it could be up to 50 cents too much,
which the engine calls TIGHT). The verdict is decided on the exact figures, as before. It is
the arithmetic, not the verdict shown, with one exception: a verdict that says to check is never beside green. Weak
comparable sales (CHECK THE COMPS, or any verdict whose reasons include them) are amber "comps", "check the comps";
CHECK FIRST (a resale typed above the fully renovated value, a deal saved before 28 November) is amber "check",
"check first". The verdict stays the pill, and a coloured figure on made-up
sales is hatched and keeps its DEMO mark. A deal's card keeps neither the
target nor the downside figure: it tells the first from the asking price against the offer and the second from the
saved verdict. The brand's orange is for buttons, links and accents, never a money number.

**The cash of each view.** Under "Put in" the line says the cash the view showing needs (the audit of 2026-12-02,
RF-04: it said the plan's under every view). On the downside the loan was sized on the work expected, so what the work
runs over is the buyer's own cash ("Cash needed on the downside", with the plan's figure and the difference: "the loan
does not grow with the work"); one month longer is a month more of holding costs and interest out of pocket
(`lib/engine/studio.ts` cashOnDownside, cashWithMonth; `lib/engine/line-views.ts` LineView.cash).

**The marks on the line.** DEMO stands on every figure worked from the made-up house and sales (the offer, the work,
the resale, the profit, the downside), not on the asking price, which is the listing's own; beside it ESTIMATE stands
wherever a demo's resale rests on placeholder shares (a scope's estimate, or a plan that leaves part of the house below
par). On real sold prices one small **est.** stands in place of both (2026-11-30; until then UNTESTED and ESTIMATE): on
what is built on sold prices, the resale, and the offer, the profit and the downside solved from it; not on "Put in",
which is priced from the house and the renovation price list (below). Under the resale stands its confidence (High, Medium
or Low, the reason, the range; where it is Low, that the deal is worked from the low end and not the middle). A resale
the person typed in Deal Studio is theirs, not an estimate from sold prices: it, and the offer, the profit and the
downside solved from it, carry no mark while it is in use (the label says "Your resale"). The same mark stands
wherever else such a figure is shown: the comps tab's value, offer and profit tiles, the full math's selling costs,
total, resale and profit, the what-if grid, the offer lab's most to offer, resale and returns, the scenario bar's
profit, the advisor's cards, each comparable sale's price adjusted to this house, and the finder's value, profit and
most to pay. On the person's own resale value (no sold prices
were found) no figure carries a mark: the label says whose number it is. A result with no resale value yet shows the
price and the work, and "Need your resale value" in place of the other three steps. The sentence says "expect to sell near" only for
the resale the analysis found: an estimate is "by the estimate for this plan", a resale typed or kept is called that.

**What can be changed, and what each changes.**

| Change | Changes | Never changes |
|---|---|---|
| Purchase price (field, slider, "Use maximum offer") | profit, margin, returns, cash needed, verdict | the resale value, the most to offer |
| Timeline (months) | holding and loan cost, profit, one more month | the resale value |
| Target profit, the reserve, and each line of the deal's money (how it is paid for, the lender's terms, buying, selling and holding costs: see "My numbers"); on a deal worked out before 2026-11-30, the rate, loan-to-cost, points, holding, buying and selling percentages | the costs, the most to offer (it is solved for the target), profit | the resale value |
| A line's cost, "my crew is cheaper by __%" (up to 50%) | the renovation, profit | the resale value |
| A line's scope (Leave / Refresh / Replace), an approach card, "Find highest profit" | the renovation; the resale only as below | — |

**The resale value** is what the analysis found: after the planned renovation for a full analysis
(`lib/engine/renovation.ts` afterPlanValue), fully renovated for Quick numbers. A cost, a price, a month or a rate says
nothing about what the house sells for, so none of them moves it. A **change of scope** does not move it by itself
either: it opens "Scope changed: review the resale", and the person takes the estimate for the new scope, keeps the
value, or types their own. An approach card applies its estimate at once and keeps the notice open.

**What is estimated.** What each part adds to the resale comes from placeholder shares and condition steps
(`lib/engine/renovation.ts`, `lib/engine/defaults.ts`), not measured from the sales. Every resale that rests on them is
marked **ESTIMATE** on a demo and **est.** on real sold prices (beside the range the comparable sales actually give). Costs are
typical Seattle–Tacoma prices from the renovation price list (below), not quotes; a deal saved before the list keeps
the placeholder rates it was priced with, and says so. A resale typed above the fully renovated value is warned about and
never gives a GO; on real sold prices no result is a GO at all (`lib/engine/gate.ts`). A cost below the typical range
is allowed and said on the line and on the decision card.

**Room by room.** "See the renovation" shows each room the photo reading named (the outside first, then the kitchen
and the baths): its condition (1–5), what needs work, what to keep, its photos, and the plan's lines for it. Choosing
a line's scope in a room is the same as under "Make the plan yours"; flooring, paint, the outside and the baths are one
line each for the whole house, and the views say so.

**Areas, not only rooms (2026-11-30).** A yard read as "other" had been taken for a room inside: the house's floors and
paint were its work, and its picture laid a floor over the soil. Each area the reading names now has a kind that says
inside or outside (`lib/vision/schema.ts ROOM_KINDS`, `lib/engine/rooms.ts`): outside, the house's walls (exterior:
siding, landscaping, windows, roof), a yard and a path (driveway, walk, steps, boardwalk: the landscaping only) and a
deck, patio or porch (the outside and the landscaping; washed, never rebuilt, since no line prices a new deck); inside,
each room its own line and the whole house's floors and paint, with entry (foyer, hall, stairs) and office (den, bonus
room) added; a garage, a shed or other outbuilding (outside), and an area of no known kind, no line (staging only). An
older reading's "other" areas are told from their names (`areaKind`): what describes an area is taken out first ("with a
garden view", "garden-level", "walk-in", "off the kitchen"), its head noun decides ("Front/garage elevation" is the
outside, "Entry walk, boardwalk" a path, "Garden-level bedroom" a bedroom), and an unclear head ("Front entry", "Lot
view", "Stoop") stays "other"; the name only chooses among the kinds and is never part of a picture's instruction. A
picture keeps the kind its screen sent (an older screen's "other" finds its own picture and never pays twice), and is
drawn and shown by the area's kind as told; one photo's picture is two areas' only when it is asked for in the very
same words (a yard and a path are two). A picture of an outside
area is drawn by the OUTDOORS rule (`lib/pictures/prompt.ts`: no floor, deck, rug or indoor furniture outside; every
ground surface keeps its kind; paths keep their route; trees, fences and sheds stay), the yard in a landscaper's words.
Indoors, a floor the plan does not touch is said to be kept by a rule of its own, right after the work (the FLOOR
rule: the same material, boards and pattern, no refinishing, no rug; the audit of 2026-12-02, RF-06: a picture had
laid another floor where the plan kept the wood one), and a refreshed floor is the same floor with a fresh coat, never
another floor or a new stain. The picture service is asked in these words; that it follows them is not something
RenoFlip can prove, so a picture is always a concept, and the budget is the plan's.
A kept picture drawn with work its area cannot have is not shown as that area's (`lib/pictures/room-pics.ts
pictureFits`). No dollar moves: the plan is priced from the reading's categories, never from its areas' kinds.

**A room's photos, and its pictures (2026-11-29).** The analysis says where each photo it read came from, in the
reading's own numbering (`photoSources`, `lib/pictures/listing-photo.ts`): the person's upload, or a photo at a web
address (the listing page's own, or a photo link). A room view shows the room's photos either way
(`lib/engine/rooms.ts` photoSlots/roomSlots): uploads from the browser's own copies, a listing's photo through
`GET /api/v1/pictures/listing-photo?u=&s=` (`lib/api/listing-photo.ts`), which fetches it from the listing's site when
asked, through the same safe fetch as the analysis, only with the server's signature for that person and that
address (HMAC under a random key kept in DataCache, `lib/pictures/listing-photo-sign.ts` and `-store.ts`), at most 300
an hour per person (one atomic count in DataCache, counted before the fetch; a count that cannot be made turns the
photo away), at most 4 MB (under the host's 4.5 MB answer limit), never stored (`private, no-store`). Because it comes from RenoFlip's own address, the browser can
draw it and send it to the picture service the way an upload is sent, so an AI picture can be made from the listing's
own photo; "Add your own photo of this room" puts one of the person's in its place. A picture remembers whose photo it
was made from ("Before · listing photo"). A saved deal keeps the photos' addresses (never the images, never the
signatures), and only those whose signature checks out for the person saving (an analysis of theirs read them); the
deal page signs them again for its owner; the person's uploads are not kept with a deal, except
the photo a picture was made from, which is kept with that picture.

**The looks of a room (2026-11-30).** A room's picture is a viewer with looks (`components/report/room-pictures.tsx`,
`lib/pictures/looks.ts`): **Now** (its photo), **Refreshed** (a cosmetic refresh: every line of the room the photos
show needs work, refreshed), **Remodeled** (a full remodel: each of them brought all the way to par, replaced where it
needs a full replace and refreshed where a refresh already does it; offered only where something needs replacing),
**Your plan** when the plan's work in the room is neither, and **Staged**. They are not called Cosmetic and Full
remodel: the whole-house approaches are Cosmetic / Market-ready / Premium, and a room's look under the same word showed
another profit. A look shows, from the engine and never typed, what its lines cost (the advisor's costs, priced from the
server's price list, `lib/engine/prices.ts`: typed, or standard less the crew discount), what the lines it chooses add to the resale (a line the plan must do anyway, a roof,
is in the cost and named apart, not in what the look adds), and the profit with the look in the plan, worked exactly
as "Use this look in my plan" then works it (`advisor.ts applyWholeScope`: the scope's estimated resale, with the
review notice open). Each profit says in words the resale it rests on, and a plan that is on a kept or typed resale is
also worked on its own scope's estimate, so no two profits stand side by side on different bases unawares; costs below
the typical range are said, as on the approach cards. With no sold prices for the house (`lib/engine/own-resale.ts`),
every look is worked on the person's own resale value, which no scope moves, so the looks differ by what they cost;
nothing says what a look adds; and until that value is entered a look shows no cost or profit, only that it needs it. "Use this look" sets the plan's own lines, the same state as
Leave / Refresh / Replace; whole-house lines (flooring, paint, the outside) say they are counted once. A look is drawn
only when asked ("Draw this look", one renovation picture of the month); one already drawn is shown, not drawn again
(`pictureSignature`), two drawn looks can be put side by side, and a picture drawn for an earlier choice of work says
so. One photo the reading tied to two rooms with the same lines is one picture for both (`lib/pictures/room-pics.ts`).

**"Picture the whole house"** (`lib/pictures/house-run.ts`) lists each room that needs work at the plan's level, says
what it uses of the month and what it leaves out and why, and asks once; then it draws them one after another, two at
a time at most, never more than the month had left (less any picture being drawn in a room at that moment), stopping
at the first picture that is not drawn and saying what was and was not drawn. It never starts by itself, a second
click while it runs does nothing, it does not start while a picture is being drawn in a room, and **it stops when the
room views go** (the page is left, another analysis takes the result's place): pictures are not drawn, and counted,
for a screen nobody is looking at. A photo the picture service refused, or one that could not be read, is remembered
for the screen and not asked for again (three refusals in a day pause a person's pictures).

**Notices are in place, not in banners.** The month's count is a small counter beside the buttons (amber at two left;
when it is used up it says when it starts again, and the draw buttons are off). A picture that was not made says why
in one line on the look it is about, with "Try again" where trying again can help (the server says which, `again`,
and whether it is about the photo, `why`). A request whose answer never arrived says the truth, that the picture may
have been drawn and counted, and "Try again" first reads the person's pictures of that room and photo, as far back as
an unsaved result's are kept (`GET /api/v1/pictures`): the picture is shown if it is there, and while any of the
person's pictures is being drawn (a "started" run of the last 70 seconds; nothing is taken off for the screen's own
requests, which may still be uploading or unanswered) the screen waits instead of drawing it twice. Each analysis
result has its own id (`lib/pictures/result-id.ts`): the analysis returns it, every picture asked for on it keeps it,
and a saved deal keeps it, so a lost picture is looked for only among that result's pictures (another house's kitchen
from the same "upload:1" is never it; one made before pictures kept a result only if made after the lost request was
sent), and a picture of another result is never added to a deal. With none of the month left the button stays on as
"Look for it", and if the month has some after all it says what drawing would use before it draws. The whole-house
run looks for such rooms' pictures first, finishes every look before it draws anything new, and never draws them. A picture whose image fails to load (in the
viewer, the side-by-side or a tile) is asked about: gone only if its file answers 404 (a storage read error is a 503,
never a 404); otherwise it is kept, tried again twice, then "Load it again", and never offered to be drawn again. Once
a result is saved, every picture on the screen the save did not take is added to it (`PUT /api/v1/pictures`): one
that landed while the save was being answered, or after. One that could not
be added after two tries says so, with "Add it". Adding a picture to a deal, and saving a scenario, write the payload
only if it is still what was read (compared by its md5, `lib/api/deal-payload.ts`), so two at once lose nothing.
Looking up and adding pictures are capped at 120 a minute per person. Everything else a
person must be able to find (drawn by AI from the room's photo and sent to OpenAI, a concept and not a promise, the
listing's photo and the copy kept, who can see it, how long it is kept) is under one "About these pictures" button,
shown wherever a picture can be made or is kept; the same facts are in the FAQ, and on paper each picture's caption
says what it is. The tiles show a small copy of the photo the room view has already loaded, and a picture is drawn
from that loaded photo, so neither asks the listing's site for it again.

**What is saved.** One scenario per deal, at `payload.scenario` (`lib/api/scenario.ts`): the inputs and the scope only;
the server works the numbers out again from them and keeps those, never numbers sent by the browser. The Deal row's
columns (verdict, resale, maximum offer, profit) always stay the analysis'. "Reset to the analysis" brings its own
numbers back; a deal saved before Deal Studio opens read-only. The deal cards show "Scenario saved" when one is kept.

**Take it away.** **Export** downloads the deal as JSON (`lib/api/deal-export.ts`): the analysis' numbers, the
scenario's (the same `liveNumbers()` the screen draws with), the plan line by line, the rooms, the sold homes, and the
marks (DEMO; on real sold prices what "est." means, once, with `flags.untested` kept for a program, the resale's
confidence in `resaleConfidence` and, on weak comparable sales, `workedFromLowEndOfRange`; no sold prices,
with `flags.noSoldPrices` and `flags.needsResaleValue`, and null for every figure that rests on a sale until the person
has entered theirs, in the itemised `lines` too: the loan (each part of it) and the down payment, the lender's interest
and points, the selling costs, what a partner's share is taken from, the total of the costs, the cash needed and the
profit; costs below the typical range). It never holds photos or the account. **Print** uses
the print styles in `app/globals.css`: every part of the analysis and every room, one after another, without the app's
frame.

## My numbers

A flipper says once how they work, and every deal RenoFlip works out for them is worked out with it, line by line
(2026-11-30). Before this a deal knew six rough numbers, the same for everybody: one loan-to-cost on price and work, a
rate, points, a buying percentage, a selling percentage and a monthly holding cost. Those are still the engine's
`DEFAULT_DEAL_TERMS`, and a deal worked out with them works out the same for ever; they are what a caller of the API
gets when it sends any of them.

**The page** (`/app/numbers`, "My numbers" in the sidebar). The first time it is a guided setup, one group of
questions a step, the typical value filled in for each and one line saying what it is and who usually pays it: how you
pay for a flip, the lender, when you buy, when you sell, while you hold, your crew and your target. Every step has
"Use typical numbers for now"; "Skip for now" leaves with nothing saved. After the first save the same page is the
editor, with a summary on top and "Reset to typical" on each group. Beside the fields an EXAMPLE (a made-up house, said
to be) is worked out with the numbers on the screen by the same engine as a real deal, so each number shows what it
does. A person who has saved nothing is offered the setup once, on Home and on the analysis page (whether they have
is read on the server with the page); it never stands in the way.

**What it holds** (`lib/engine/money.ts` `MoneyTerms`; every field, its bounds and its words in
`lib/numbers/fields.ts`):

| Group | Numbers |
|---|---|
| How I pay | a lender, a private lender (same terms), all cash, or a partner's cash; a partner's share of the profit |
| My lender | rate, points, the share of the price and of the work it funds, its limit against the resale value, flat fees, the fee and number of draws, interest on the whole loan or only on money drawn |
| When I buy | escrow / closing fee (your half), title and recording, inspection and other |
| When I sell | agents' commission, the local excise rate (Washington) or a transfer tax (elsewhere), escrow / closing fee (your half), the owner's title policy and a discount on it, staging, credits to the buyer |
| While I hold | property tax, insurance, utilities, HOA dues (in My numbers: used where the listing states none; typed in Deal Studio for one deal, they stand over the listing's own, zero included: `hold.hoaOwn`, the audit of 2026-12-02, RF-02); the months by kind of work (cosmetic, market-ready, heavy) and the months of them on the market |
| My crew and my target | the crew's prices against typical (±50%), the profit a deal must make (dollars, and/or a share of the resale: the greater), the reserve |

**How a deal is worked out from them** (`moneyCosts`):

- *The loan* is the LOWER of two limits: the shares of the price and of the work, and the cap against the resale
  value. The lines say which one decided it, and the down payment that follows. The work's share is of the
  renovation budget: the reserve for what photos cannot show is never lent, and is the flipper's own cash.
- *Interest* on the whole loan from day one, or only on money drawn. For the second, the work's part of the loan is
  taken as drawn evenly across the months of work (the hold less the months on the market), so half of it is out on
  average while the work goes on and all of it while the house sells. That is an assumption, said on the screen; a
  lender's own draw schedule differs.
- *Washington's excise tax* is not a number anyone types. The state part is worked out from the sale price by the
  Department of Revenue's graduated table, band by band (1.1% to $525,000, 1.28% to $1,525,000, 2.75% to $3,025,000,
  3% above; the bands' tops move to $551,000 / $1,551,000 / $3,051,000 for a sale closing on or after 2027-01-01), and
  the person's local rate is added. The sale is taken to close on the day of the analysis plus the months held, and
  the line names the table and that month. A house outside Washington gets the person's own transfer tax rate (0 until
  they set it, and the line says so): RenoFlip has no other state's table. Whether a house is in Washington is read
  from the first place that says (the typed address, the record's address, the zip code searched): in each the state
  first (a state name after a comma, or a two-letter code where a city part ends: after a comma or before a zip code,
  never at the end of a street line, so "8512 20th Ave NE" is not Nebraska nor "123 Maple Ct" Connecticut), then a zip
  code only where it ends the address (98001 to 99403), so a house number is never taken for a zip code
  (`washingtonOf`). When none says, the person's own "where I flip".
- *Property tax* a month is the person's own number when they give one; else a twelfth of the year's tax on the
  county record, when the data provider gives it (RentCast's `propertyTaxes`: the newest year); else a twelfth of the
  tax the listing states; else a typical share of the price. The line says which.
- *The months* follow how heavy the work is: its typical cost a square foot (up to $30 cosmetic, up to $58
  market-ready, above that heavy: `SCOPE_PER_SQFT`, drawn from the engine's own condition tiers) picks the person's
  months for that kind of work. The 3 / 5 / 7 are RenoFlip's starting guess, not a measured figure, and the screens
  say so: the result records the rule (`terms.monthsRule`, with `typed` when the renovation was the one typed) and
  Deal Studio says it under the months (`studio.ts` `monthsRuleWords`): "your months" when the numbers are the
  person's, even where they equal RenoFlip's, and "RenoFlip's starting guess" only with the typical numbers; the cost a
  square foot "at typical prices" unless the renovation was typed. In Deal Studio, a scope other than the analysis'
  takes its own kind's months on the approach cards, in "Find highest profit" and once it is in use alike (`advisor.ts` `scopeInputs`), until the person
  moves the timeline themselves.
- *A partner's share* is not a cost: it comes off what every cost leaves, as a line of its own after the total
  project cost, so the groups add up to the total and resale less total less share is the profit. A loss is not
  shared.
- *The most to offer* has no formula any more (the loan's two limits and the tax table make the profit a broken line
  in the price): it is found by halving, to well under a cent, on a profit that only falls as the price rises
  (`solveOffer`). What is shown is still `wholeOffer`: whole dollars, rounded down.
- *The downside* (resale 10% lower, the work 20% higher) keeps the loan as it was sized on the resale and the work
  expected: a house that sells for less was still lent against the value expected, and work that runs over is not
  lent more for.
- *The crew.* The renovation plan keeps typical prices; the deal uses them at the crew's (`DealInputs.crew`), and
  the advisor opens on the same costs. Since the price list (2026-11-30, the owner's decision) it moves the LABOR share
  of each job, never the materials, everywhere: each plan line by its own share, and a repair priced from a house's
  condition (Quick numbers, the deal finder) by its jobs' shares (`MarketConfig.rehabLabor`). A deal saved before the
  list carries no labor shares, so its crew still moves the whole price of each job, as when it was saved.
- *Not modelled:* a transfer tax paid when buying (some states and counties charge the buyer; the rate in My
  numbers is applied to the sale only), a loan's extension fees past its term (the interest is counted for every
  month held, no fee for going past the term), tax on the profit.

**The typical numbers** (`TYPICAL_MONEY`) are what a person starts from: a lender at 10.5% and 2 points funding 90% of
the price and 100% of the work up to 75% of the resale, $2,500 of flat fees, 4 draws at $200, interest on the whole
loan; escrow about $1,200 a side up to $500,000 and a little more above, $600 of title and recording, $500 of
inspection; agents at 5%, 0.5% local excise, the owner's policy at 0.4% of the sale; tax at 1% of the price a year
where no record gives it, $150 of insurance and $250 of utilities a month; 3, 5 and 7 months by kind of work, 2 of
them on the market; a $60,000 target and a 12% reserve. They were gathered from public pages on 2026-11-30; many are
lender marketing or ballpark figures, and the escrow and title amounts could not be read off any filed rate sheet.
None is a quote or a fee schedule, the screens call each one "typical" until the person sets their own, and a
lender's term sheet always wins. `TYPICAL_FOR_EVERYONE` is the one switch that says whether a person who has saved
nothing gets these (on) or the six rough numbers (off).

**Where they are used.** The full analysis, Quick numbers and each home of Find deals (so "hot" means hot for this
person, against their own target), through one function (`lib/numbers/terms.ts` `dealTermsFor`). The result records
the terms it used (`DealResult.terms.money`, with what the house said: `terms.house`, and whose they were:
`terms.moneyFrom`) and every line it came to (`DealResult.lines`),
so the full deal math, the export and print show each line, and a saved deal never changes by itself. Deal Studio's
"Target & assumptions" shows the same lines for the one deal, each marked "from My numbers" (or "typical") until it is
changed there. When the person's saved numbers are no longer the ones a deal shows, it offers "Work it again with my
current numbers": a change on the screen, saved only when the person saves the scenario. The page reads the person's
numbers on the server (`MyNumbersProvider`), so the Studio asks nothing of the server for them. A deal worked out with the
six rough numbers opens on them, with its old editor, and can be taken over the same way.

**Shown in dollars that add up** (`lib/engine/shown.ts`). The deal table and its lines are rounded so that each list
adds up to the total it shows (largest remainder): the lines of a group to the group, the price, the renovation and
the groups to the total project cost, and resale less total less a partner's share to the profit. The price, the
renovation, the resale and the profit are the dollars every other screen shows; the figures the table alone shows (the
groups, their lines, the total, a partner's share) take up the rounding, within $2 of the exact one and nearly always
within $1. The narrative's sum of an
itemised deal is rounded the same way. Display only: the deal's figures, the export's and the stored ones, are exact.
The export's flat fields carry the partner's share too (`partnerCut`).

**Old deals in today's words** (`lib/engine/deal.ts` `inTodaysWords`). A deal saved before 2026-11-30 where no price
makes the target said a negative offer ("Offer $-11,701 or walk."); today's results say how far even $0 misses it. The
result screen and the export rebuild the old sentences from the deal's own stored figures, so one card never says
both. The stored row is never rewritten, and no figure changes.

**Whose they are.** One row a person (`PersonNumbers`: the document as JSON text, checked field by field on the way
in by `lib/numbers/schema.ts`). `GET`, `PUT` and `DELETE /api/v1/numbers` read, save and reset the session's person's
row; there is no id to send. The document carries its version (`v: 1`); one of another version, one that cannot be read, or a
database out of reach gives the typical numbers for that request, never a failed page or analysis.
## The renovation price list

What the work costs is data, not numbers written into the planner (2026-11-30, the owner's choice "Research, then you
edit"). The contract:

**Where the prices come from.** `lib/engine/prices.ts` ships the researched starting values (`RESEARCHED_PRICES`):
typical Seattle–Tacoma prices at flip-grade finishes, one row per job and level (cosmetic refresh, full replace) for
every line of a plan, and the optional jobs photos cannot show (sewer scope and repair, panel, rewire, repipe,
furnace, mini-split, water heater, oil tank, foundation, tree, dumpster). Each row has its unit, a price, a typical
range, the share of the price that is labor, how sure it is (**good**: a sourced figure for the job; **rough**: adjusted
from a wider source; **guess**: no priced source) and a short note of where the number comes from. Every price is a
pick from a range; none is a quote, and the screens never call one a quote. The owner's corrections live in the
database on top (`RenovationPrice`, with every change in `RenovationPriceChange`: who, when, old → new), read by
`lib/pricing/store.ts`. A fresh database gives the researched list.

**How a job is sized** (`quantitiesFor`). Counted where a fact says: bathrooms by their number (two when it is not
known, said on the line), floors and paint by the living area. Estimated from the living area where no fact says, and
said so on the line: windows, one for every 140 sq ft (6 to 40); the roof, as a one-storey roof over the living area
with a fifth more for pitch and overhangs, in squares of 100 sq ft; siding, 0.9 sq ft for each sq ft of living area; a
basement, 800 sq ft. Kitchens, exterior paint, the yard and the service-level lines are flat typical prices. A person
changes an estimated count on its line (see "A person's own count" below).

**Who uses the list.**

- **A full analysis** prices every line from the list as it stands at that moment and keeps those prices with the plan
  (`RenovationBasis.prices`, with the list's version and day). Deal Studio prices every other scope from the kept
  prices, in the browser. **A saved deal never changes by itself**: a change to the list reaches new analyses only.
  A deal saved before the list carries no prices and goes on being priced from the old placeholder ranges
  (`DEFAULT_RENOVATION_COSTS`), which its screens name as what they were.
- **Quick numbers and the deal finder**, which read no photos, take a repair to be whole jobs of the list
  (`REPAIR_RECIPES`): light is a cosmetic pass (kitchen and bathrooms refreshed, floors refinished, paint inside and
  out, a yard cleanup); medium is the kitchen remodeled, the bathrooms refreshed, new floors, paint inside and out, a
  yard cleanup and the windows repaired; heavy is everything replaced, with siding, roof, panel, pipes and furnace. The
  engine reads it as dollars per sq ft for that house (`rehabPerSqftFor`). A kitchen and the outside are flat prices,
  so a small house's repair is more per sq ft than a large one's.
- **The landing page's sample** keeps its three renovation totals as declared sample inputs (SAMPLE DATA): they are
  not read from the list, and the page does not say they are.

**The plan follows the photos** (the owner's decision, 2026-11-30). What a part adds to the resale is still a
placeholder share of the uplift, not measured from finished flips nearby; weighed against real prices it would have the
plan leave most of a cheaper house as it is, which is not how flippers work. So the analysis' own plan (Market-ready)
does the work the photos say each part needs: a refresh where the reading says refresh, a replace where it says
replace, systems as required, each priced from the list (`RenovationBasis.advice` "photos"). The block's ceiling caps
what a line adds, and says so; it drops nothing. Each line still shows its cost and what it is estimated to add, marked
ESTIMATE, and where that rough estimate says the work does not pay for itself the way the deal counts it (the reserve
and the loan's cost on its cost, the selling costs on what it adds: `RenovationBasis.dealCosts`), one plain line says so:
"By RenoFlip's rough estimate this adds $13,657 for $15,000; flippers usually do it to sell; your call." The line is
never called wrong. "Find highest profit" stays the search by that estimate, and says so ("by the rough value
estimate"): **the plan follows the photos; Find highest profit follows the numbers**, so the two can differ, and where
the block's ceiling is under the comps' value they often do. The resale and the profit of the plan follow from it as
before (nothing the photos show is left below par, so its resale is the comps' value under the ceiling). Until the value
side is measured from finished flips (the next step), this is the rule. A deal saved before the list keeps the plan it
was advised with (by the estimate then); a saved deal never re-advises itself.

**Condos and townhomes.** A condo's outside (exterior, roof, windows, yard) is usually the association's, and so is a
townhouse's where it pays an association (2026-11-30 re-check): where the public record or the listing calls a home a
condo, a co-op or an apartment; or a townhouse with an association fee on the listing or the record; or any home with
an association fee on a unit address, those lines are left out of its renovation and say so ("Left out: usually the
association's"). A fee-simple townhouse (no fee given, or a fee of $0) keeps up its own outside, like a house. Left-out
lines cost no resale (the comps share the same outside) and keep their prices: in Deal Studio the person can always
put one back ("this home keeps up its own"), and it is then an ordinary line at the work the photos show, kept with the
scenario (`putBack`); "Leave it out again" takes it back out. The deal finder and Quick numbers use the same rule (Quick
numbers takes the home's `propertyType` and `hoaMonthly` from its request).

**My crew.** "My crew's labor is cheaper by __%" (from My numbers, or typed in Deal Studio; a minus means dearer) moves
the labor share of each cost the person did not type, and of the optional jobs they added; never materials, never the
resale. The analysis, Quick numbers and the deal finder apply the same rule to My numbers' crew. On a deal saved
before the list (no labor shares) it moves the whole cost, as it did when the deal was saved, and the field says so.

**A person's own count.** Where a line is priced by an estimated quantity (the windows, the roof's squares, the
siding's or a basement's area, an assumed number of bathrooms), the person can give their own count. It is kept as a
count (in the scenario): it prices the line at the list's price for one wherever the line is priced by that unit, the
crew's discount still comes off its labor share, and the typical range is the one for that count. At a level priced
flat (a window repair) it does not apply, and the line says so. "Back to the estimate" clears it. Windows, bathrooms and
roofing squares are counted in whole ones (an area may be any number); a bathroom count is taken only where their
number is not known (the record's number prices them otherwise, on the server too); and a count under half the
estimate is flagged like a cost below the typical range, with the estimate's range ("1 roofing square, under half the
estimate of 23"), since the range for so few would not show it.

**Optional jobs.** Under the plan's lines: the jobs photos cannot show, each a typical price for this house. None is
in a budget unless the person ticks it, and nothing is said about the house: the jobs a house's age makes common are
put under "Common for houses of this age" ("by the year it was built: RenoFlip's rule of thumb; check"), the rest
under "Other jobs you can add". With the year built not known, none is called common. A new panel, a repipe and a new
furnace are the Electrical, Plumbing and Heating lines replaced: while the plan already replaces that line, the job
cannot be ticked and says "already in the plan as the … line", so it is never paid for twice. Where the plan does
less to that line (a service, a repair), the ticked job takes the line's place (the audit of 2026-12-02, RF-03: a
$2,250 electrical service and the $3,500 panel were both paid, $5,750 where replacing the one with the other is
$3,500): the line is left out of the sum and says "Replaced by the job you added below … not counted as well", the
job says which line it takes the place of, and unticking it brings the line back with its own cost
(`lib/engine/advisor.ts` scopeCost `replaced`). A job on top of the plan (a sewer scope, a rewire) replaces nothing.
Added jobs are counted
once, outside the reserve (the reserve is for what photos cannot show, and they are that work already). Ticked jobs
are kept in the deal's scenario by name and priced again on the server from the deal's own kept prices.

**The region.** The prices are Seattle–Tacoma's. A result for a house whose ZIP code is outside 980–984 says so and
says to adjust the costs; no price for another area is made up. An admin can set one factor every price is multiplied
by (1 by default).

**Admin → Renovation prices** (`/app/admin/prices`, admins only, "not found" to everyone else): every row with its
unit, price, range, labor share, confidence and source; rough and guessed rows the owner has not corrected are marked
"Please check". An edit is held to bounds, previews what it does to a reference house (a dated 1,800 sq ft
three-bedroom at Cosmetic, Market-ready and Premium, and at a light, medium and heavy repair), and is confirmed in a
sentence before it is saved; a price more than five times the researched value, or under a fifth of it, needs "I mean
it" ticked. With a region factor set, the costs' note and the confirm say "× the factor". Every row can go back to its
researched value. The copy of the server that saved a change takes it up at once (a read under way there is not
kept); the other copies read the list at most once a minute, so a change reaches every new analysis within a minute.
If the list cannot be read, an analysis runs on the list read last, or the researched one, and its result says which
list it used. Quick numbers keeps the list it priced a renovation from (`Report.rehabPrices`) and says so.

**Sign-ups** (`/app/admin/signups`, admins only, "not found" to everyone else; 2026-12-01, for advertising). Where each
account came from is kept with it once (model `SignupSource`, `lib/visits/signup-source.ts`): the account's first page
counted while signed in, within a day of the account being made, names that device's visit of the day, and the visit's
source is read by the Traffic view's own rule (its first page with campaign tags or an ad's click id, else the site that
sent it, else Direct). It is kept only for accounts made from `SIGNUP_SOURCE_FROM` (2026-12-01T00:00Z, when the Privacy
Policy began to say so) on; the owner may move it later, never earlier. The visit route writes it the first time a
signed-in page of such an account is counted (one ask of the sign-in service for when the account was made); the
Sign-ups page writes it for such accounts that have none yet, reading their visits in two queries and stopping after 3
seconds (the rest wait for the next load). It is never changed. An older account's source is worked out on each load
and shown as "Probably from …", never kept. An account with no such page is "not seen yet" while it is two days old or
less, then "unknown".
Kept: the source's name, the campaign tags, which network's click id the link carried and whether it was a paid one
(never the id), the other site's host, the first page and its time; no internet address, no code of the day, and no
campaign tag that could be a person's (an "@", an id, seven digits or more: `keptTag`). A return from Clerk's or Google's
sign-in pages is not "another site" (`lib/visits/visit.ts isSignInHost`), also on visits kept before that rule
(`lib/admin/traffic.ts referrerOf`). The funnel
(`lib/admin/signups.ts`): visitors and reached sign-up count visits that began signed out (a device's day); signed up,
first analysis (a full analysis that gave a result), saved a deal and paying (a plan that is "active" with its current
billing cycle paid, not a trial given by hand or a failed renewal; or a single listing analysis paid and not refunded) count the accounts
made on the days. The owner's accounts and devices are left out. The Traffic view's sign-ups
say "From …" where the fact is kept, "Probably from …" where it is not yet.

**Landing link box** (`components/landing/start-box.tsx`, 2026-12-01). The press is the run: it leaves this browser a
note (`lib/finder/hand-off.ts`) that the analysis page takes once, then opens the analysis; for someone not signed in it
opens the sign-up page first, and the note waits 30 minutes (`SIGN_UP_NOTE_MS`) for the account to be made. A reload,
Back, a second tab or the same address from anywhere else finds no note and waits for the button. Notes whose time is up
are removed whenever notes are read or written (`sweepNotes`: taking one, the landing box and the analysis page opening),
as the Privacy Policy says.

**Listing sources** (`/app/admin/sources`, admins only, "not found" to everyone else; 2026-11-30, step 1 of the
owner's "Test, then add"). Zillow, Redfin, Realtor.com and Trulia turn the server away, and the only backup is Estately
(`lib/listing/resolve.ts`). The page asks a few other sites that carry the same MLS listings whether the server can find
one home there by its address and read its photos: Estately (for comparison), Century 21, Better Homes and Gardens,
Coldwell Banker, Movoto and Compass (a zip code's list page, then the listing whose link names the street), and PNW
Residences and Every Door Real Estate (a link made from the MLS number). Homes.com and Windermere are listed with no way
to find a home there. Each answer is said in a word: works (this home's page, by `notThisHome`, with photos), blocked,
not this home, no photos, not found, robots.txt disallows, needs the MLS number, did not answer. The sites and their link
shapes are in `lib/listing/sources.ts` (the list pages not seen in the research are marked `verified: false`), the asking
in `lib/listing/sources-check.ts`.

The limits: only those fixed hosts, through the app's safe fetch with redirects not followed by it (`redirect:
"manual"`, an opt-in; every other use keeps the default); each site's robots.txt first (rules for every reader, paths and
rules written one way per RFC 9309; a path it disallows is never asked; a robots.txt that cannot be read, or that sends
the reader to another site, stops that site), then at most two pages, 10 s each, and four requests in all. Every address
asked, a list page's link and each hop of a redirect alike, must be https, on the site's own host, with no port of its
own, and on a path robots.txt allows, or that site's try ends there. 45 s for the whole check; 10 checks in each clock
hour per admin, each one a numbered slot made in the data cache with "create, or fail if it is there", so checks sent at
once never get more (fails closed). Nothing is kept and nothing an analysis
does changes. On Find deals an admin gets a "Sources" link on each home, which opens the page filled in with its address,
asking price and the MLS number RentCast's listing record gives.

**Not in the list.** What a level of work adds to the resale: those shares are still placeholders, marked ESTIMATE.
A contractor's markup: the prices are installed prices.

## Layout

```
lib/engine/     pure TypeScript, no I/O: comps, ceiling, arv, deal, money (a deal's itemised costs), rehab, renovation, evaluate
lib/vision/     Claude vision photo assessment (structured output) + photo fetcher
lib/listing/    what a listing page says: html.ts scans it, listing-facts.ts reads facts and description,
                fetch-listing.ts the headline and photos, read-listing.ts fetches, subject.ts picks what the
                valuation may use, form.ts + house.ts keep the form to one house
lib/data/       where the sold homes and property records come from: rentcast.ts (the wire), budget.ts (what may be
                spent, and the kept answers), house-data.ts (one house's data: real, none and why, or the demo's
                where no provider is connected), synthetic-provider.ts (the demo), demo.ts = "is this a demo, an
                estimate from real sold prices, or a result with no sold prices behind it?"
lib/net/        safe-fetch.ts: the only way the server fetches an address a person supplied
lib/usage/      per-person limits and the UsageRun log (limits.ts rules, prisma-store.ts storage)
lib/numbers/    "My numbers": fields.ts (every number, its bounds and words), schema.ts (the server's check),
                terms.ts (which terms a new deal gets), store.ts (one row a person)
lib/api/        the two API routes without their plumbing (testable), and input checks
lib/seo/        what search engines are told: site.ts (the address, which deployment may be indexed, the public pages,
                the sitemap, robots.txt, a public page's head), json-ld.ts (structured data), whole-lines.ts
lib/public/     the public tools' arithmetic, on the engine: flip-calc.ts (the flip calculator and the guide's
                figures), estimator.ts (the renovation estimator), method.ts (the methodology page's figures)
app/            landing, auth pages, app shell (/app), API routes
components/     report views, analyzer, evaluator, app shell pieces
prisma/         Deal, UsageRun, DataRequest, DataCache, Visit and PersonNumbers models (Postgres)
scripts/        demo.mts, backtest.mts, rentcast-check.mts, seo-check.mts (what a crawler finds on a running site)
docs/           DATA.md (sources, calibration), DEMO-PHOTOS.md
```

The engine is the product. It runs unchanged in the API, in the backtest
CLI, and later as an SDK for partners.

## Who buys it

**Contractors and small investors** buy seats. They know rehab costs and get
ARV and the ceiling wrong, which is exactly what the engine fixes. The report
doubles as a sales tool: bring a deal to an investor client with the PDF,
win the renovation contract.

**Brokerages, lenders, portals** buy an API that scores listings, a
white-label report for their agents, and a published accuracy number.
Hard-money lenders and brokerages with investor divisions come first. Redfin
and Zillow come after there is proof.

Two rules follow. Never scrape Zillow or Redfin: no portal licenses a product
built on scraping them. And the backtest is the sales deck: "our ARV was
within X% on N completed flips in this metro" is the sentence every buyer
needs to hear.

## Build order

| Phase | Weeks | Deliverable | Unlocks |
|---|---|---|---|
| 0 | done | Scaffold, engine, tests, demo, backtest harness, API route | A repo to show |
| 1 | 1–3 | King County loader, address → subject, real ARV and ceiling, regression-fit adjustment rates, backtest on 75 completed flips | The accuracy number. **Gate: MdAPE ≤ 5%** |
| 2 | 4–5 | Clerk organizations, saved deals, editable assumptions, PDF report, Stripe | First paying contractors |
| 3 | 6–8 | Photo upload, Claude vision condition scoring, rehab line items | Rehab number nobody has to type |
| 4 | 9–12 | API keys, usage metering, white-label reports, embed widget, second metro, public accuracy page | Lender and brokerage pitches |

Ship to ten contractors after phase 2. Do not start phase 2 if phase 1
misses the gate. A confident wrong ARV loses a customer the first time it
costs them money.

## Status

Phase 0 plus the listing analyzer and the SaaS shell (auth, saved deals).
The photo assessment is real. With a RentCast key the property record and
the sold homes are real too; without one, all market data is synthetic
(`lib/engine/synthetic.ts`). Either way the adjustment rates in
`lib/engine/defaults.ts` and the shares of the uplift in
`lib/engine/renovation.ts` are placeholders, and the resale estimate has not
been measured against completed flips. Renovation costs come from the
renovation price list: researched starting values, several of them rough or
plain guesses, for the owner to correct. Each result shows how solid its own
comparable sales are; nothing here is a valuation until the rates are fitted
and the accuracy test is passed.

Listing links: paste one, then press Analyze (a paste starts nothing). The page is read for its
metadata and photos. Zillow, Redfin, Realtor and Trulia block server reads,
so for those the address is taken from the link and the same MLS listing is
read from Estately (`lib/listing/resolve.ts`); the report says so. Movoto
and most brokerage sites are read directly. Where no photos can be had, the
home is found in the for-sale records and the person is asked how much work it
needs ("A link its site refuses is not a dead end"). The Chrome extension
(`extension/`), copy-and-paste of the listing page and dragging photos in are
extras, never the way out of a dead end.
