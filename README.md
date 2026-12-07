# Powerless

**When the power dies in a winter storm, how long does your home stay safe?**

Powerless simulates a home room by room, hour by hour, from the moment the heating stops. It shows when each room drops below the temperatures that matter for health, when the pipes freeze, what buys time, and what can kill: carbon monoxide from a generator or grill used the wrong way, tracked from the source through the house and into the blood.

Built for Hackstead: Winterfest (theme: Winter Emergency Services).

- Live: https://trig0-0nian.github.io/powerless/
- Method, equations, sources and tests: [method.html](method.html)

## What it does

- **Make the calls.** Live one night of the 2021 Texas freeze as a family of four. You make four decisions (one room or blankets, what to do with a neighbor's generator, a charcoal grill or candles, stay or go to a warming center) and the model plays the night forward from each one. If carbon monoxide builds up, the story stops and asks what you do about the headaches. The ending shows how the night went and why.
- **Your home.** Six building types (mobile home, 1950s, 1980s, 2009 code, Passive House, apartment) drawn to scale. Click a room to move everyone there, click a door to open or close it. Rooms change colour as they cool, frost forms on the glass, snow piles against the walls, people huddle and you can see their breath, and carbon monoxide drifts through doorways. Events pop up as the outage plays, with optional sound (wind, and the four-beep pattern of a real CO alarm).
- **Where your heat goes.** A cross-section of the home with an arrow for every way heat leaves: windows, walls, roof, air leaks, the garage, the neighbours, and the warm ground giving some back. Arrow widths follow the model's heat flows at the moment shown.
- **Compared with doing nothing.** Every change you make is measured against the same home with nobody doing anything, on the chart and in the headline.
- **Real storms, anywhere.** The Texas freeze of February 2021, the Quebec ice storm of January 1998, the polar cold snap used in Rocky Mountain Institute's "hours of safety" study, a storm you design, or the live 7-day forecast for any town in the world (Open-Meteo). Units, dates and the emergency number on the printed plan follow the reader's location.
- **How sure.** Every scenario is also run twelve more times for leakier, tighter, lighter and heavier versions of the same home. The chart shows the likely range as a band, and the headline gives the range of times the room crosses the danger line.
- **The data.** Every run can be downloaded hour by hour as a spreadsheet (CSV): every room, the outdoor temperature, carbon monoxide, blood CO and heat lost.
- **What helps most.** Every action is simulated for your home and ranked by the hours it buys, with a button to try it on the plan. The same page shows, with numbers, why a generator in the garage (door open or shut) and a grill indoors are not options.
- **Get ready.** A checklist for before the storm, kept on your device and printed on your plan.
- **For responders.** One street of eighteen homes in the same storm, numbered in the order to check them, with check-off boxes and a CSV download for a dispatcher or volunteer group.
- **Printable outage plan** for the fridge, and shareable links that reopen the exact scenario.
- **Works offline.** After the first visit it keeps a copy on the device, so it opens when the power and the network are out. Nothing you enter leaves your device.

## How it works

Two heat stores per room (air and mass), losses through walls, windows, roof, floor and leaking air, heat exchange through open doorways, carbon monoxide as a multi-zone mass balance, and the Coburn-Forster-Kane equation for blood carboxyhaemoglobin. One constant (heat stored per m² of floor) was fitted to published results; everything else comes from published values. The full method is in [method.html](method.html).

## Tests

```
node tests/test_model.js
```

Twelve checks, all passing: energy conservation to the joule, Newton's law of cooling, a CO mass balance against its exact solution, agreement with RMI's hours of safety for 1950s, 1980s and 2009 houses (within 25%), the BfR/BAM charcoal test, Coburn-Forster-Kane against the known 8-hour 35 ppm exposure, the behaviour of generators in an attached garage, a heat budget that closes to within 0.2%, choices that take effect exactly when they are made, and a likely range that brackets the typical home. `node tools/calibrate.js` reproduces the one fitted constant.

## Honest limits

- The Passive House comes out at about 3.5 days against RMI's 6+; the 2009 house is about a quarter short of RMI's figure.
- Two floor plans stand in for every home; each room is one temperature and one CO level; sun on the windows is ignored.
- The responders' street is made up for illustration.
- It is a teaching and planning tool, not an emergency service.

## Run it

No build step. Open `index.html` through any static server, for example `python3 -m http.server`. Plain JavaScript, canvas and SVG, no dependencies. Fonts (Bricolage Grotesque, Atkinson Hyperlegible) load from Google Fonts and fall back to system fonts offline.

## How this was made

All the core ideas, the physics and mathematical modeling, the data selection, and the overall design structure of Powerless are entirely my own. I used an AI coding assistant solely to help write the code from my specifications. No AI runs inside the app itself—every calculation happens directly in your browser using the physics equations and public datasets documented on the Method page.

## Licence

MIT. See [LICENSE](LICENSE).
