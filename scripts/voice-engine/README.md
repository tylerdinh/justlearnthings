# The voice engine

Cloned voices on Windows and Linux run on this: ZONOS3-Mini's C++ engine (ggml, with Vulkan for NVIDIA, AMD and Intel graphics, and the processor without), behind `main.cpp`, which talks over its pipes. Macs use ZONOS3-Mini's MLX engine instead.

`bash scripts/build-voice-engine.sh` builds both archives in `voice-engine/` with Docker; the "Voice engine" workflow does the same on GitHub. Put the sizes and SHA-256s it prints into `src/server/runtime/pins.ts`. `patches/` holds our changes to ZONOS3-Mini and ggml.

## Try it on a graphics card

On a computer where the app has its voice tools (Settings → Voice), with the app closed:

- Windows, in PowerShell: `cd $env:TEMP; & "$env:LOCALAPPDATA\JustLearnThings\runtime\voice-engine\voice-engine.exe" check`
- Linux: `cd /tmp && ~/.config/"Just Learn Things"/runtime/voice-engine/voice-engine check`

It takes a minute or two. For each card it prints the name and driver, how fast it speaks, how closely it matches the processor, and PASS or FAIL, and leaves a `voice-check-….wav` to listen to. Send all of it along with a problem report. PASS with a speed under the processor's means the app uses the processor.
