# Spotter assessment review

## What was built

1. Set up a React and TypeScript frontend alongside a Django REST backend. Added environment configuration, locked dependencies, local commands, and a health endpoint.
2. Integrated place search, truck directions, ETA-based weather, load rules, and route ranking. Added automated coverage for the risk bands and API behavior.
3. Connected the planner to the map. Added route comparison, recommendation highlighting, checkpoint details, and the 49-frame corridor heatmap.
4. Refined the interface for desktop and mobile. Added a compact header, local icons, separate date and time controls, an LB/KG switch, and a collapsible mobile forecast.
5. Reviewed the complete assessment and corrected the checkpoint distance calculation, precipitation inputs and timing, and the fallback for long routes. Narrowed the deck.gl dependencies to the layers and integration the app uses.

## Assessment coverage

| Requirement | Implementation |
| --- | --- |
| React and Django | The frontend renders the trip form, routes, and forecast. The backend owns routing, weather sampling, and ranking. |
| Origin, destination, departure, load | The form accepts typed or selected locations, local departure date and time, and load in pounds or kilograms. |
| Three truck routes | The backend requests ORS truck alternatives, then tries a bounded set of preferences and avoidance options. The planner shows a shortfall warning if ORS cannot return three distinct geometries. |
| Weather every 10, 25, or 50 miles | The driver selects the interval. The backend samples the route by distance and interpolates each ETA from ORS instructions, with a geometry-based fallback. |
| Weather and load rules | The highest weather risk applies. Wind overrides use strict greater-than weight thresholds at 30,000 lb and 40,000 lb. |
| Recommendation | Complete routes without a No Travel checkpoint are compared by Severe miles, High miles, average risk, then travel time. Incomplete weather and No Travel cases are flagged. |
| Map and summaries | The map shows route lines, risk-colored checkpoints, and ETA details. The comparison panel shows the summaries and the recommendation. |
| Corridor forecast | The API returns hours 0 through 48. The slider uses the loaded frames and the same load-aware risk scale as the checkpoints. |

The brief weights routing and weather logic at 40%, map and interface quality at 40%, code quality at 15%, and documentation and the walkthrough at 5%.

## Walkthrough outline

| Time | What to show |
| --- | --- |
| 0:00–0:45 | Open the hosted planner. Introduce the driver's decision and point out the departure time, load unit, and checkpoint interval controls. |
| 0:45–2:00 | Plan the Chicago to Joliet example. Compare the three route cards, point out the recommendation and its reason, then select an alternate route to inspect its checkpoints. |
| 2:00–3:00 | Open a checkpoint on the map. Show its ETA, wind, rain, snow, and risk. Explain how its weather is assigned by ETA and how the truck load affects wind risk. |
| 3:00–4:00 | Move the forecast timeline from departure through hour 48. Toggle the heatmap and show that the forecast request is made once for the corridor. |
| 4:00–5:00 | Explain the backend path from the truck routing response to step interpolation, batched weather requests, and the four recommendation criteria. Point out the missing-weather and No Travel safeguards. |
| 5:00–6:15 | Show the phone layout, including the compact forecast. Close with the tests, the repository, and how the UI handles a routing provider that supplies fewer than three distinct routes. |

## Submission links

- [GitHub repository](https://github.com/pankaj-mahaur/spotter-weather-routing)
- [Hosted application](https://srv1471273.hstgr.cloud/)
- Loom recording link pending.
