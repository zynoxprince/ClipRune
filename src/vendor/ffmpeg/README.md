# Vendored @ffmpeg/ffmpeg client

Copied from `@ffmpeg/ffmpeg` 0.12.15 (`dist/esm`), MIT License,
Copyright (c) 2019 Jerome Wu. <https://github.com/ffmpegwasm/ffmpeg.wasm>

Three changes, all of them marked with "ClipRune" in the code:

- The worker's runtime `import(coreURL)` carries a `turbopackIgnore` comment so
  the bundler leaves it alone.
- `FFmpeg.load` no longer accepts `classWorkerURL`. Its dynamic
  `new Worker(new URL(variable, import.meta.url))` makes Turbopack builds fail
  in Next.js 16.4 and later, and ClipRune always uses the bundled worker.
- `FFmpeg.createSink` makes a file that is not kept in memory. The page gets
  what a command writes into it in `write` events, piece by piece. A command
  waits while the page still has too much to take. For that, the page has to be
  cross-origin isolated, as it needs a `SharedArrayBuffer`.

The FFmpeg core itself (`@ffmpeg/core`) is unchanged and still self-hosted from
`public/ffmpeg`.

MIT License text: permission is hereby granted, free of charge, to any person
obtaining a copy of this software and associated documentation files (the
"Software"), to deal in the Software without restriction, including without
limitation the rights to use, copy, modify, merge, publish, distribute,
sublicense, and/or sell copies of the Software, and to permit persons to whom
the Software is furnished to do so, subject to the following conditions: The
above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software. THE SOFTWARE IS PROVIDED "AS
IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED.
