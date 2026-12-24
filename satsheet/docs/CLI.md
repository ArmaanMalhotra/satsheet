# Command line and other tools

## Check a design in Git

Save the project with **File → Save project** and commit the JSON file. Download the one-file tool (Node 22 or newer, nothing to install):

```bash
curl -O https://armaanmalhotra.github.io/satsheet/cli/satsheet.mjs
node satsheet.mjs check mysat.satsheet.json
```

`check` runs the same calculations as the app, including the orbit, and prints every requirement.

| Exit code | Meaning |
|---|---|
| 0 | Every checked requirement passes |
| 1 | A requirement or a recorded test fails, or a formula, the orbit or a link has an error. `diff`: a requirement got worse, or a new error appeared |
| 2 | Wrong usage, or a file that cannot be read |

`--strict` also fails on requirements near their limit, not checked or due for a recheck, and on a project without requirements. `--json` prints every value for scripts.

### GitHub Actions

This fails a pull request that breaks a requirement and shows what changed on the run's summary page.

```yaml
name: Satellite budgets
on: pull_request
jobs:
  check:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
        with: { fetch-depth: 0 }
      - uses: actions/setup-node@v4
        with: { node-version: 24 }
      - run: curl -fsSO https://armaanmalhotra.github.io/satsheet/cli/satsheet.mjs
      - run: |
          git show "origin/${{ github.base_ref }}:mysat.satsheet.json" > before.json
          node satsheet.mjs diff before.json mysat.satsheet.json >> "$GITHUB_STEP_SUMMARY" || true
          node satsheet.mjs check mysat.satsheet.json
```

For repeatable results, commit `satsheet.mjs` next to the project instead of downloading the latest version each time.

### Reports

```bash
node satsheet.mjs report mysat.satsheet.json --pdf review.pdf --xlsx budgets.xlsx
```

## Fly it in a simulator

**Export → Simulator scenario**, or `export mysat.satsheet.json --basilisk scenario.json`, writes a scenario for
[Armaan's Basilisk](https://github.com/ArmaanMalhotra/armaans-basilisk). Open it there with Import, or run
`armaans-basilisk run scenario.json`.

The simulator adds loads together and has no path efficiencies, so the export folds Satsheet's efficiencies into the load power and the
battery capacity. State of charge and depth of discharge stay comparable. Watts and watt-hours in the simulator are larger than in your parts
list. The array becomes one Sun-facing panel with the same output, and pointing is ideal. Transmitter power uses the eclipse
efficiency, so passes in sunlight are slightly pessimistic. Anything left out is listed on the Export page and in the scenario description.

### How closely do the two agree?

The three demos were exported and flown for 7 days in Basilisk 2.12.2 (numerical propagation with J2, Sun, Moon and drag) on 23 December 2026.

| | 3U Satsheet | 3U Basilisk | 6U Satsheet | 6U Basilisk | ESTCube-1 Satsheet | ESTCube-1 Basilisk |
|---|---|---|---|---|---|---|
| Orbit period, min | 94.61 | 94.62 | 95.68 | 95.65 | 97.97 | 97.94 |
| Longest eclipse, min | 35.75 | 35.83 | 35.18 | 35.02 | 26.51 | 15.20 |
| Contact, min per day | 39.24 | 38.85 | 129.54 | 120.08 | 41.88 | 40.46 |
| Longest gap, h | 15.29 | 15.27 | 4.10 | 4.11 | 11.59 | 11.58 |
| Deepest battery discharge, per-orbit budget, % | 17.6 | 18.4 | 15.2 | 22.4 | 2.9 | 1.7 |
| Deepest battery discharge, Mission simulation page, % | 17.9 | 18.4 | 22.5 | 22.4 | 1.7 | 1.7 |

- **6U battery:** the per-orbit budget averages the transmitter over the orbit. The simulator runs it at full power during passes, some of them in
  eclipse. If a radio is a large part of your load, use the Mission simulation page (`sim.*` values) and not only the per-orbit average.
- **6U contact:** the number of passes in a week depends on where along the orbit the satellite starts, which is not known before launch. Changing
  only the starting point and the altitude by up to 10 km moves Satsheet's own count between 124 and 141 passes. Basilisk counted 127.
- **ESTCube-1 eclipse and battery:** Satsheet reports the worst eclipse of the year. The simulated week was not that season.

## Test it on the bench

These write draft procedures that [Armaan's Ingenium](https://github.com/ArmaanMalhotra/armaans-ingenium) reads through
**Import a procedure from text**. They are ordinary Markdown, so they also work as a document.

- **Requirement tests** (`--procedure`): one step for each requirement verified by test, demonstration or inspection, with its current limit.
- **Weighing procedure** (`--weigh`): one step for each unit not yet measured. The limit is its estimate plus margin.

**Bringing results back:** export the finished run as CSV in Ingenium and open it with **Requirements → Import**. Each step whose title starts
with a requirement ID becomes a test result with its measured value (the one named like the requirement, if a step holds several), run number, step and serial number. If you later tighten the limit below
the measured value, the requirement shows **Recheck** in the Verification view.

Review a draft before anyone uses it on hardware: Satsheet knows the limits, not how to run your test safely.
