# Motion Lab

**[Play Motion Lab in your browser →](https://motion-lab-3d.netlify.app/)** · Desktop and mobile

[![Pip 07 on the sprint lane at Motion Lab](public/motion-lab.jpg)](https://motion-lab-3d.netlify.app/)

A browser game by [Ian Curtis](https://github.com/icurtis1). Take three little robots through a training hall built for running, jumping, balancing and occasionally knocking everything over.

**Try this first.** Sprint through the breakaway wall as Pip. Press **M** and choose **Jump line**, then try crossing the six pads with each robot. Racer can correct a jump in midair. Frog can clear a gap from a standstill.

## Play locally

Clone the repo and serve the included `public` directory with Python 3. No dependency install or asset build is required.

```sh
git clone https://github.com/icurtis1/motion-lab.git
cd motion-lab
python3 -m http.server 8080 --bind 127.0.0.1 --directory public
```

Open [Motion Lab on localhost](http://127.0.0.1:8080/). Use a hardware-accelerated browser. The game prefers WebGPU and supports [WebGL 2 compatibility mode](http://127.0.0.1:8080/#compatibility). Serve the game at the site root so the browser can find its modules and assets.

Select a starting point on the cutaway while the hall loads, or choose **Explore map** to rotate it before entering. The sprint lane is the default.

## Meet the robots

| Pilot | Switch | What to try |
| --- | --- | --- |
| **Pip 07** | **1** | Walk onto the tilting bridge in the Gauntlet. Move to one side and watch Pip counterbalance. |
| **Racer 02** | **2** | Sprint through Slalom. Press **X** to dash on the ground or once per jump. |
| **Frog 09** | **3** | Hold **Space** to compress the legs, aim with the landing guide and release to jump. |

Switch anywhere using the number keys or the gamepad menu. At the charging bay, walk up to a docked robot and tap **E**. Your previous robot returns to its charger.

## Controls

| Action | Desktop |
| --- | --- |
| Move · run · jump | **WASD** or **arrows** · hold **Shift** · **Space** |
| Look · zoom | Click the scene for mouse look, drag or use **Q / E** · scroll |
| Release the mouse · change view | **Esc** · **C** |
| Choose a station · reset props and position | **M** · **R** |
| Toggle music · sound effects | **B** · **V** |
| Hide the interface · full screen · help | **H** · **F** · **?** |

**Touch** · Steer with the left stick, drag the scene to look around and use the right-hand action buttons. Open the gamepad menu to change robots. Tap the location name to pick a station.

## How it works

[Three.js](https://threejs.org/) renders the hall. The robots use a kinematic controller with articulated joints, terrain-aware foot placement and assisted landings. [Rapier](https://rapier.rs/) handles interactions with loose objects, including cones, foam blocks and the ball pit.

Desktop and mobile share the same game code. The loader requests one set of assets. The [mobile profile](http://127.0.0.1:8080/?quality=mobile) uses smaller textures, simpler tree geometry and standby screens in Observation. The [desktop profile](http://127.0.0.1:8080/?quality=desktop) keeps the full lighting effects and camera recordings.

## Work on the game

Start with the [source guide](SOURCE.md) for direct links to the controller, rigs, lighting and physics. The browser runs those JavaScript modules directly. This repository includes the packaged hall and both game profiles. The Blender masters and offline authoring pipeline are separate.

See [Contributing](CONTRIBUTING.md) for the development loop, checks and bug reports. The included [Netlify configuration](netlify.toml) publishes only `public/`.

## License

The original game code and developer documentation use the [MIT License](LICENSE). The robot designs, hall, art, audio and branding are covered separately in [Game assets](ASSETS.md). Bundled libraries retain their [third-party licenses](THIRD_PARTY_NOTICES.md).
