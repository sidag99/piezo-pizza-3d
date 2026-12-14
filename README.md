# Piezo Pizza: interactive arm (static page)

A browser simulation of our KA:IGNITE 2026 build (3rd place, Robotics Challenge).
Ask for one of 10 tools (by button or by voice, Chrome/Edge/Safari), hit the e-stop (or Space), put a hand on the mat, slow it down (the speed slider; half speed or under shows SLOW), dance, tidy up.
Drag tools around the mat; click a camera inset to look through that camera.

Run locally (pages loaded from file:// can't fetch the JSON/STL files):

    python3 -m http.server 8011 --bind 127.0.0.1   # then open http://127.0.0.1:8011/

To put it on a website: copy this whole folder as-is (static files only, ~4 MB of meshes).

## Credits
- ElRobot arm meshes (assets/*.stl) and kinematics: NormaCore, norma-core, MIT License, Copyright (c) 2026 NormaCore
- three.js 0.160 (MIT), loaded from unpkg: renderer, STLLoader, OrbitControls
- cannon-es 0.20 (MIT), loaded from unpkg: rigid-body physics for the tools (collisions, stacking, falling)
- Arm meshes reduced for the web (11 MB to 4 MB) with fast-simplification (MIT, pyvista), a build-time step only
- Pick poses solved offline with the arm's own IK (elrobot-ik-api, placo); the dance follows the arm's DANCE_KEYS
