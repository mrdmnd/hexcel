# HEXcel

The spreadsheet that rejects rectangular thinking.

[Play with the public demo](https://mrdmnd.github.io/hexcel/)

HEXcel is a dependency-free interactive web demo served by a tiny Rust binary. It includes:

- a 169-cell hexagonal worksheet with axial coordinates;
- hive addresses such as `QUEEN`, `NE2`, and `NE2·E1`;
- relative formula references in all six directions;
- six-way drag-to-fill from the amber “stinger”;
- edge wrapping for delightfully orbital references;
- an interactive spherical view with twelve topologically mandatory pentagons.

## Run it

```bash
cargo run
```

Then open <http://127.0.0.1:8080>. Set `PORT` to use another port.

## Hexpressions

Edit the selected cell in the formula bar and press Enter. Useful examples:

```text
=SUM(NE, E, SE)
=ROUND(INWARD * 0.88 + POLLEN(12), 1)
=AVG(RING(1))
=CELL("NE2·E1") * 0.1
=STEP("SW", 3)
=SUM(DISK(2))
=MEDIAN(WEDGE("W", 3))
=COUNTIF(RAY("NE", 5), ">100")
=INDEX(PATH("QUEEN"), 1)
```

Compass references are relative and travel with an autofilled formula. `CELL("…")` addresses stay fixed. An accidental cycle evaluates to `#ORBIT!`, because “circular reference” was no longer geometrically ambitious enough.

Hex-native range shapes replace rectangular ranges:

- `RING(n)` selects cells exactly `n` steps away.
- `DISK(n)` selects every other cell within `n` steps.
- `RAY("NE", n)` selects a one-cell-wide spoke.
- `WEDGE("E", n)` selects a 120-degree sector.
- `PATH("NE2·E1")` follows a deterministic shortest route from the formula’s cell.
- `ROUTE("QUEEN", "NE2·E1")` follows the shortest route between two fixed addresses.
- `HIVE()` and `EDGE()` select the whole sheet or its outer ring. Range functions omit their owning cell by default where necessary to avoid guaranteed orbital references.
- `RINGCOUNT`, `DISKCOUNT`, `RAYCOUNT`, `WEDGECOUNT`, and `PATHLENGTH` inspect range geometry without evaluating its cells.

Those ranges work with standard-style aggregation, statistics, criteria, lookup, array, math, logic, date, and text functions. Highlights include `SUM`, `PRODUCT`, `AVERAGE`, `MEDIAN`, `MODE`, `STDEV`, `PERCENTILE`, `COUNTIF`, `SUMIF`, `XLOOKUP`, `INDEX`, `MATCH`, `SORT`, `FILTER`, `TEXTJOIN`, `IF`, `IFS`, `ROUND`, `CEILING`, `TODAY`, and dozens more in the in-app function guide.

Apiary-approved aliases include `HONEY`, `NECTAR`, `SWARM`, `BEECOUNT`, `HEXPECTED`, `HEXDEV`, `HEXLOOKUP`, `HIVEMIND`, `HONEYCOMB`, `WAGGLE`, `STING`, `POLLEN`, and `BUZZ`.

## Controls

- Click a cell to select it; double-click to edit.
- Drag the selected cell’s amber stinger along any of the six spokes to autofill.
- Drag empty space to pan and scroll to zoom.
- Navigate the six spokes with the keyboard-shaped hex pad: `W`/`E`, `A`/`D`, and `Z`/`X`. `S` is the serene center and intentionally does nothing.
- Use arrow keys to move west/east/northwest/southeast; hold Shift for northeast/southwest.
- Switch to **Planet** mode and drag the globe to rotate it.

## Demo video

The finished narrated walkthrough is in [`demo/HEXcel-demo.mp4`](demo/HEXcel-demo.mp4), with the standalone voiceover, captions, poster, and timed script beside it.

To reproduce the media:

```bash
npm install
npm run demo
```

The production pipeline uses Playwright to perform and record the browser demo, Edge TTS for narration, and an `imageio-ffmpeg` binary for the final H.264/AAC edit. It starts the Rust server automatically when one is not already running.

Running HEXcel itself requires no frontend build step, package manager, framework, font download, or external service.
