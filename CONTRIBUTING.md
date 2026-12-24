# Contributing to Motion Lab

For a bug report, include the robot, station, steps to reproduce, expected result and what happened. Mention the device, browser, graphics profile and renderer shown in **Controls**. A short clip helps with movement or collision issues. For a loading problem, include the last status message and whether it happened on a first visit or a reload.

## Make a change

1. Follow the [local setup](README.md#play-locally). Use a branch for your changes.
2. Open the [source guide](SOURCE.md) and pick a module. Edit the existing JavaScript file directly. The part of its name after the last dash is a cache fingerprint.
3. Reload the local page to test. Python’s server serves the working files directly. Use a hard reload if your browser retains an earlier copy.
4. With Node.js 22 or newer, refresh the fingerprints after changing a game module and run the checks.

```sh
node tools/check.mjs --refresh
node tools/check.mjs
git diff --stat
git status --short
```

The refresh command renames changed first-party JavaScript files and updates the import map, preload link and source guide. Include the old path removal and the new file in your commit. The check without a flag is read-only. It verifies the local module and asset links, content hashes, compressed package sizes and both profiles. Neither command downloads dependencies.

## Test in a browser

- [Desktop](http://127.0.0.1:8080/?quality=desktop) — Select a station during loading, turn the camera immediately after entry and reset with **R**.
- [Mobile](http://127.0.0.1:8080/?quality=mobile) — Try both orientations with touch input. Run and jump together, then interrupt movement by opening the menu. A profile override alone does not emulate a phone.
- [WebGL 2](http://127.0.0.1:8080/#compatibility) — Check for a complete first frame and a working camera.
- For movement changes, try all three robots on a slope, a step and a moving platform. For audio changes, test music and effects separately after a user gesture.

## Send a pull request

Keep the change focused. Describe what someone should try, what you tested and any device you could not check. For visual changes, include a before and after from the same camera angle.

Keep third-party notices intact. Submit only code you can contribute under the [MIT License](LICENSE). Leave the packaged [game assets](ASSETS.md), private project files, recordings, local settings and generated test captures out of code changes.
