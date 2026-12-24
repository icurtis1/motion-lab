# Source guide

Start in [index.html](public/index.html) for the interface, loading map and asset loader. Its import map connects stable names like `motion-actor` to the files below. Both graphics profiles use the same source.

| Module | What to look for |
| --- | --- |
| [app](public/assets/motion-app-5bf463717db817e3.js) | Game loop, startup, player input, camera and jumping |
| [actor](public/assets/motion-actor-ac1c9b76478c37ad.js) | Pip’s joints, strides, foot placement and balance |
| [crew](public/assets/motion-crew-1002ef1374c15927.js) | Robot switching, Racer’s dash and Frog’s charged hop |
| [course](public/assets/motion-course-85a6790744bd4e8d.js) | Terrain queries, collisions, lifts, pistons and moving platforms |
| [gallery](public/assets/motion-gallery-fdbda2dbaf5182ad.js) | Observation stairs, seats and doors |
| [props](public/assets/motion-props-575ff7146b053bb6.js) | Pushable boxes, court puzzle and breakaway wall |
| [foam](public/assets/motion-foam-a0240f423678c0ae.js) | Rigid body contacts and breakaway blocks |
| [crash](public/assets/motion-crash-3be62b85417932ab.js) | Gauntlet foam pit |
| [balls](public/assets/motion-balls-0fba64c9f49ed907.js) | Ball pit simulation |
| [cones](public/assets/motion-cones-eeb5a823319c1af7.js) | Slalom cones and moveable gifts |
| [holiday](public/assets/motion-holiday-249ab9d25f427230.js) | Tree, ornaments, gift wrapping and clock placement |
| [light](public/assets/motion-light-4b49b29f04232273.js) | Lighting, reflections, shadows and frame preparation |
| [visibility](public/assets/motion-visibility-fbf5f188779887a6.js) | Culling and shadow geometry |
| [screens](public/assets/motion-screens-1e8bb71585c52e23.js) | Animated LED panels and instrument graphics |
| [monitors](public/assets/motion-monitors-0c32d3bcbfe60352.js) | Observation video playback |
| [tracking](public/assets/motion-tracking-88ac977ecf4c6dd5.js) | Wall camera tracking |
| [minimap](public/assets/motion-minimap-0927b6d3e19a8bab.js) | In-game map and location picker |
| [sound](public/assets/motion-sound-5850b5c86aa73bee.js) | Audio triggers, mixing and proximity |
| [profile](public/assets/motion-profile-4f54f80cf4efab4b.js) | Desktop and mobile settings |

For an example, follow a jump from the input handling in **app** to ground queries in **course** and foot placement in **actor**. The **crew** module adds the other pilots’ movement.

The [third-party notices](THIRD_PARTY_NOTICES.md) identify the engine and libraries. [Contributing](CONTRIBUTING.md) explains how to test a change. To regenerate these links, run `node tools/check.mjs --refresh`.
