# South India Trip

A mobile-friendly itinerary for the Tamil Nadu and Kerala road trip. Open `index.html` or serve this folder with `python3 -m http.server 8000` and visit `http://localhost:8000`.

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
