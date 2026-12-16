# SoundPilot checks

`node --test` runs the engine unit tests. `node tests/soundpilot.browser.mjs` runs the Chromium browser checks after Playwright and Chromium are installed.

The browser suite covers environment switching, slider updates and reset, audio start/pause, canvas sizing, and horizontal overflow at tablet and mobile widths.
