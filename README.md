# Satsheet

What else changes when a satellite gets a heavier battery? Satsheet connects the parts list to the spacecraft's mass, power, thermal, data and radio budgets. Edit one cell and the requirements update alongside it.

**[Open the 3U design](https://armaanmalhotra.github.io/satsheet/)** · [Check the maths](https://armaanmalhotra.github.io/satsheet/#/validation) · [Sample design review (PDF)](https://armaanmalhotra.github.io/satsheet/examples/demo-3u-cdr-pack.pdf)

## Try a design change

1. In the 3U demo, choose **Fit a 2 kg battery**. The mass including margins rises from **3.662 kg** to **5.893 kg**, exceeding the example 4 kg launch-agreement limit in **SYS-001**.
2. Choose **Restore 310 g battery** and compare the margin. Both changes use the same calculation engine as a manual edit.
3. Open **Trade studies** to explore the battery capacity needed to satisfy the requirements.

For a longer tour, [work through the examples](satsheet/docs/DEMO.md) or [download a budget workbook](https://armaanmalhotra.github.io/satsheet/examples/demo-3u-budgets.xlsx). The app saves your current project in the browser. Export a copy before switching devices.

## Where the numbers come from

The [validation report](satsheet/docs/VALIDATION.md) compares results with reference calculations and published mission data. The ESTCube-1 example reconstructs the published **1,050 g** mass and **920 mW** average power. These comparisons test specific models and assumptions. Use independent review before making hardware decisions.

| Explore | Start here |
|---|---|
| Units, formulas and constraints | [Formula syntax](satsheet/docs/SYNTAX.md) · [Calculation engine](satsheet/docs/ENGINE.md) |
| Eclipse, ground contact and orbit models | [Orbit notes](satsheet/docs/ORBIT.md) |
| Run locally or contribute | [Source and setup](satsheet/) · [Design research](research/RESEARCH_REPORT.md) |

Apache-2.0 · [Licence](satsheet/LICENSE)
