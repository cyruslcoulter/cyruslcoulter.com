# Third-party code in Solstice

[SpawningManager.getSpawnPoint](https://github.com/Mugen87/dive/blob/master/src/core/SpawningManager.js) from Dive was adapted in `spawn-points.js` to use Sunmarket coordinates, line of sight, team and combat information.

The MIT License

Copyright © 2019 Dive authors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in
all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
THE SOFTWARE.

---

[Regulator](https://github.com/Mugen87/yuka/blob/master/src/core/Regulator.js) from Yuka was adapted in `match-ui.js` to take elapsed simulation time from the game loop.

The MIT License

Copyright © 2023 Yuka authors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in
all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
THE SOFTWARE.

---

Additional adaptations covered by the Dive and Yuka MIT notices above

- [Dive TargetSystem](https://github.com/Mugen87/dive/blob/master/src/core/TargetSystem.js) supplies the visible and remembered target selection in `bot-senses.js`.
- [Yuka AStar](https://github.com/Mugen87/yuka/blob/master/src/graph/search/AStar.js) supplies the frontier search in `bot-navigation.js`, with reusable buffers and grid costs.
- [Yuka MemorySystem](https://github.com/Mugen87/yuka/blob/master/src/perception/memory/MemorySystem.js), [Think](https://github.com/Mugen87/yuka/blob/master/src/goal/Think.js) and [SeparationBehavior](https://github.com/Mugen87/yuka/blob/master/src/steering/behaviors/SeparationBehavior.js) supply memory filtering, goal arbitration and steering in `bot-senses.js`, `bot-goals.js` and `bots.js`.

[TinyQueue](https://github.com/mourner/tinyqueue/blob/main/index.js) in `tinyqueue.js`

ISC License

Copyright (c) 2017, Vladimir Agafonkin

Permission to use, copy, modify, and/or distribute this software for any purpose
with or without fee is hereby granted, provided that the above copyright notice
and this permission notice appear in all copies.

THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES WITH
REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF MERCHANTABILITY AND
FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR ANY SPECIAL, DIRECT,
INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES WHATSOEVER RESULTING FROM LOSS
OF USE, DATA OR PROFITS, WHETHER IN AN ACTION OF CONTRACT, NEGLIGENCE OR OTHER
TORTIOUS ACTION, ARISING OUT OF OR IN CONNECTION WITH THE USE OR PERFORMANCE OF
THIS SOFTWARE.
