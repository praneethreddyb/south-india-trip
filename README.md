# South India Trip

A mobile-friendly itinerary for the Tamil Nadu and Kerala road trip. Open `index.html` or serve this folder with `python3 -m http.server 8000` and visit `http://localhost:8000`.

## Use the roadbook offline

1. Once connected, open the hosted **HTTPS** roadbook in the regular browser you’ll use on the trip (or use localhost for development).
2. Wait for **Available offline**. The page saves automatically; **Save offline** is a manual retry if needed.
3. Bookmark the link and reopen that **same address in the same browser** if service drops. Leave site data intact; private browsing, browser storage eviction, or clearing site data may remove the saved copy.

The saved copy includes all itinerary days, cutoff notes, the schematic map, stays, budget, checklist and emergency numbers. Add exact lodging addresses on the **Stays** tab ahead of time; no booking address is assumed. Google Maps directions, roadside search and WhatsApp are separate services. Download offline maps separately before travel.

Use **Passenger** to show a stationary, simplified screen. Mark the next stop **Done** or **Skip stop** to advance through the itinerary instead of following the clock. **Undo** restores the last change, and **Follow schedule** returns to the planned clock without clearing your marks. Use **Set as next** on an itinerary stop to choose where to pick up. Progress, layout preference and lodging addresses stay on this device and are not included in sync codes.

## Trip notes

- The **Next stop** card uses scheduled Indian Standard Time, not live traffic or location. Select a day to preview it, or choose **All days** to return to the live schedule view. Delay controls are estimates and do not move cutoff times.
- GPS needs a browser with location access and a secure context (HTTPS or localhost). The trip map is schematic; use navigation links for directions.
- Trip records are saved in this browser. A sync import replaces shared trip data after confirmation. Sync codes are not encrypted; share them only with the trip group. Vehicle and booking notes never leave the browser in sync codes.
- The rotation timer reconciles elapsed time when the page is reopened. Use a separate phone alarm for a reliable alert if the browser is backgrounded, locked, or closed.

## Browser regression tests

From this folder, with Node.js and npm:

```sh
npm ci
npx playwright install chromium
npm test
```

To use an existing Chromium installation, set `CHROMIUM_PATH` to its executable before running tests.
