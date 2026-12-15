# Piezo Pizza: a workshop assistant arm you can play with in the browser

**▶ Play it live: [siddharth-agarwal.is-a.dev/piezo-pizza-3d](https://siddharth-agarwal.is-a.dev/piezo-pizza-3d/)** · also at [sidag99.github.io/piezo-pizza-3d](https://sidag99.github.io/piezo-pizza-3d/)  
(desktop Chrome, Edge or Safari; voice needs Chrome or Edge)

![The simulated workshop: the arm, ten tools on the mat, the drop-off tray, four live camera insets and the control panel](docs/img/hero.jpg)

Team **Piezo Pizza** built a voice-controlled robot arm that hands you workshop tools at the
**KA:IGNITE 2026** hackathon (KIT nova, Karlsruhe, 4–6 December 2026) and placed
**3rd in the Robotics Challenge**. This repository is an interactive 3D simulation of that build. It
uses the real arm's meshes, kinematics, pick poses and camera calibration, so anyone can try the
workflow without the hardware.

Code of the real robot: [sidag99/ka-ignite-piezo-pizza](https://github.com/sidag99/ka-ignite-piezo-pizza)

---

## Contents
- [The project](#the-project)
- [What the simulation shows](#what-the-simulation-shows)
- [Try it](#try-it)
- [How the simulation works](#how-the-simulation-works)
- [Run it locally](#run-it-locally)
- [Credits](#credits)

---

## The project

When you're elbow-deep in a build, you shouldn't have to put everything down to find a screwdriver.
You just say **"screwdriver, please"**. The arm finds the screwdriver on the mat, picks it up and
holds it out **handle first**. It lets go when you pull. When you're done, you drop the tool in the
tray, and later the arm puts it back.

### How the real robot works

The robot is a set of small separate programs. They talk to each other in JSON over MQTT
(Mosquitto), and each team member owned one of them:

| Workstream | What it does |
|---|---|
| **A: Arm** | Drives the ElRobot arm (8 Feetech STS3215 servos on a NormaCore Station). It runs inverse kinematics and the pick, hand-over and put-back motions. |
| **B: Gripper** | Controls the jaws: grip force per tool, a delicate grip for soft items, and letting go when you pull. |
| **C: Perception** | Finds tools and hands. It uses an overhead Intel RealSense with YOLO-World and CLIP ViT-B/32, MediaPipe for hands, and ArUco markers that map image pixels to the mat. A gripper camera, a side webcam and an MLX90640 thermal camera complete the views. |
| **D: Voice** | Turns speech into text with ElevenLabs Scribe and speaks replies with ElevenLabs Flash v2.5. A plain word matcher (no AI) turns the text into a request. |
| **E: Safety / orchestrator** | The supervisor publishes `safety/state` (RUN / SLOW / STOP) 10 times a second. The orchestrator is the only program that sends arm commands. |

**AI only reports; plain code decides.** Speech recognition and object detection report what
they hear and see. Every movement is decided by ordinary, readable code.

**Fail-safe by default.** The arm moves only while it has a fresh RUN or SLOW state (less than
300 ms old). A stop box on a Raspberry Pi Pico 2 W sends a heartbeat. If you press the stop button,
or if the heartbeat, the supervisor or the network drops, the arm holds still. A hand in the arm's
path also stops it.

---

## What the simulation shows

### Hand-over, handle first
Ask for a tool. The arm picks it up and turns it so the handle points at you, then waits for a
hand. It opens the jaws only when the hand pulls.

![The arm holding a tool out handle first, a hand reaching in to take it](docs/img/handover.jpg)

### The tray and the put-back
A while later a hand brings the tool back and drops it in the tray. The arm then puts it back on
the mat by itself, or you can press **Tidy up** to clear the whole mat into the box. Only one hand
is ever in view: a hand bringing a tool back waits while another hand is taking one, and the other
way round.

![A hand dropping a used tool into the tray](docs/img/tray.jpg)

![After Tidy up: the reachable tools are in the box, and the arm says which ones it couldn't reach](docs/img/tidy.jpg)

### Safety you can test
Press **Reach onto the mat** while the arm is moving: a hand reaches into its path, the safety
state goes to **STOP**, and the arm holds still until the hand leaves. **EMERGENCY STOP** (or
Space) does the same. Set the speed slider to half or less and the state shows **SLOW**.

![A hand on the mat, the safety card showing STOP and the arm frozen mid-move](docs/img/stop.jpg)

### Four cameras, like the real rig
The insets show what the robot's cameras would see. Click one to look through that camera.
- **Overhead RealSense**, with detection boxes. Each box has a confidence score that drops while the tool moves or is covered.
- **Gripper camera**, mounted on the wrist.
- **Side webcam**, on the table.
- **Thermal 32×24**, next to the webcam on the same mount. Hands show up warm.

![Close-up of the four camera insets](docs/img/cameras.jpg)

### And a dance
**Dance** plays the real arm's dance moves.

![The arm dancing](docs/img/dance.jpg)

---

## Try it

| Do this | What happens |
|---|---|
| Click a tool, or say its name (🎤 **Voice**) | The arm fetches it. A badge shows if a tool is out of reach (**too far**), pointing the wrong way (**point at arm**) or already **in the tray**. |
| ✋ **Hold out your hand** | A hand takes the tool the arm is holding out. |
| **Reach onto the mat** | A hand reaches into the arm's path; the arm stops until the hand leaves. |
| **EMERGENCY STOP** or Space | Everything freezes. Press again, or say "resume", to carry on. |
| **Speed** slider | 0.25× to 2×. At half speed or less the safety card shows SLOW. |
| **Tidy up** / **Scramble** | Box every reachable tool, or throw them all back on the mat. |
| Drag a tool | Move it around the mat. Scroll or press Q/E over a tool to turn it. |
| Drag elsewhere / scroll / right-drag | Orbit, zoom and pan the 3D view. |
| Click a camera inset | Ride along with that camera. **Free 360°** goes back to the orbit view. |
| 🔇 **Sound** | Motor whir and spoken replies (recorded clips, so they sound the same in every browser). |

Voice commands are matched by plain word rules, as on the real robot: tool names (and synonyms
such as "wrench", "allen key", "tweezers"), "stop", "resume", "slow", "normal speed", "tidy up",
"scramble" and "dance".

---

## How the simulation works

It is a static page: [index.html](index.html), [app.js](app.js), [style.css](style.css),
[robot.json](robot.json) and the arm's STL meshes in [assets/](assets/). There is no build step and
no server code.

- **Arm.** The real ElRobot meshes and joint chain. Pick poses for the tools were solved offline
  with the arm's own IK (elrobot-ik-api, placo) and stored in `robot.json`. Motions between poses
  are smoothed joint trajectories.
- **Physics.** cannon-es simulates the tools as rigid bodies: they collide, stack, fall in the tray
  and can be knocked over. The arm's links are kinematic bodies that only check for contact with
  tools near them, which keeps each physics step at about 2 ms.
- **Safety model.** The same rule as the real robot: the arm moves only on RUN or SLOW. STOP comes
  from the e-stop button, from Space, or from a hand in the arm's path.
- **Detections.** Boxes on the overhead view are projected from each tool's 3D outline. The
  confidence flickers slightly from frame to frame and drops while a tool moves or is covered; the
  box disappears below 50%, like a real detector's.
- **Thermal camera.** Uses the real calibration from the hackathon (`vision/calib_thermal.json`),
  an affine map between webcam pixels and thermal pixels. The thermal view is the side webcam's
  projection composed with that map, shown upright as on the real dashboard, with hands and warm
  objects colour-mapped on a 32×24 grid.
- **Hands.** Scripted hands take tools, bring them back to the tray and reach into the arm's path.
  Only one hand is in view at a time.

---

## Run it locally

Browsers won't load the meshes from `file://`, so serve the folder:

```bash
python3 -m http.server 8011 --bind 127.0.0.1
```

Then open http://127.0.0.1:8011/. To host it, copy the folder as-is (static files only, about
4 MB of meshes). The live version is this repository on GitHub Pages.

---

## Credits
- ElRobot arm meshes (`assets/*.stl`) and kinematics: NormaCore, norma-core, MIT License, Copyright (c) 2026 NormaCore
- [three.js](https://threejs.org/) 0.160 (MIT), loaded from unpkg: renderer, STLLoader, OrbitControls
- [cannon-es](https://github.com/pmndrs/cannon-es) 0.20 (MIT), loaded from unpkg: rigid-body physics for the tools (collisions, stacking, falling)
- Pick poses solved offline with the arm's own IK (elrobot-ik-api, placo); the dance follows the arm's DANCE_KEYS
- Spoken replies (`assets/voice/*.mp3`): AI voice, generated with [ElevenLabs](https://elevenlabs.io) (Multilingual v2, the real robot's voice)
- The real robot's libraries and models are credited in the [hackathon repository](https://github.com/sidag99/ka-ignite-piezo-pizza#credits)
