# A design review in Satsheet

[Open the workspace](https://armaanmalhotra.github.io/satsheet/) and start with the 3U demo. Export any work you want to keep before loading a different example.

| Step | Action | Look for |
|---|---|---|
| 1 | Choose **Fit a 2 kg battery** in the tour. | Follow the change from 310 g to 2 kg through to SYS-001. Restore the original battery. |
| 2 | Enter `1 kg + 1 W` in a **Product tree** mass cell. | The editor flags incompatible units. Undo the edit. |
| 3 | In **Orbit**, change the altitude from 500 to 400 km. | Compare the eclipse duration and the energy balance in **Modes & power**. |
| 4 | Open **Catalogue** and preview a UHF radio swap. | Check the effects on mass, power and requirements before applying. |
| 5 | Freeze a baseline, change one part and compare the revisions. | Trace a changed requirement back to its inputs. |
| 6 | Sweep battery capacity from 10 to 60 Wh under **Trade studies**. | Identify the smallest feasible option, if any. |
| 7 | Inspect **Validation** and export a PDF. | Compare the reported assumptions with the model you intended to use. |

## Likely questions

- **"How accurate is the orbit?"** SGP4 plus a spherical Earth and an analytic Sun. It agrees with Skyfield to under 0.1 s typically (0.5 s worst case) on eclipse and pass times. Against STK, expect 5–15 s differences unless STK uses the same shadow model, because of Earth oblateness, atmosphere and refraction. The Orbit page states the model it used.
- **"Thermal?"** Single-node, orbit-average hot and cold cases with heater sizing, which is right for early-phase sizing. It doesn't replace Thermal Desktop.
- **"Collaboration?"** Today: save the project file to Git or a shared drive. Hosted multi-user editing is next on the roadmap.
- **"ITAR?"** Nothing is uploaded anywhere. The app is static files, so a team can also self-host it on an internal network.
