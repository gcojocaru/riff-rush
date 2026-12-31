# Virtual Band verification

Serve the repository root over HTTP on localhost and run the browser regression with Node and Playwright installed.

```sh
python3 -m http.server 8814 --bind 127.0.0.1
# In a second terminal
node tests/virtual-band.cjs http://127.0.0.1:8814/
```

Set `CHROMIUM_PATH` if Chromium is outside `/usr/bin/chromium`. The test accepts a site URL with a subdirectory. It uses an isolated browser profile, fixture charts, silent PCM, simulated MIDI and a generated microphone test tone. It checks independent section results, saved progress, MIDI release, drum remapping and simultaneous hits, voice scoring, input teardown, the mixer and performance results.

## Wamintirile pilot

The full recording, isolated parts, backing mixes and estimated charts share one timeline. The mixer uses six mono channels at 24 kHz. The full track and minus-one mixes are stereo at 44.1 kHz. The piano channel is nearly silent. The keyboard lesson uses the estimated guitar melody, with separate guitar guide and backing options. The drum chart reduces the kit to kick, snare and closed hi-hat. More kit roles can be mapped in imported scores.

| Part | Targets | Sections | Input |
| --- | ---: | ---: | --- |
| Guitar | 497 | 11 | Six strings, microphone or interface |
| Bass | 465 | 11 | Four strings, microphone or interface |
| Keyboard | 497 | 11 | MIDI, computer keys or touch |
| Drums | 785 groups | 11 | MIDI, computer keys or touch |
| Vocals | 301 | 8 | Microphone for scoring, Watch without a mic |

Local browser checks also exercised the supplied recording, all solo and backing choices, half and normal speed, looping, mobile layouts, library persistence and score alignment. Audio and MIDI tests used simulated devices. Physical device latency and transcription accuracy need musician review. A vocal score must have a single lead line. The reader uses alphaTab tie metadata and may treat incomplete MusicXML tie notation as separate attacks.

The preceding release is `be83714`. The site is static, with matching main and gh-pages commits. To roll back this release, revert the Virtual Band commit and publish the revert to both branches. The original guitar lesson and its storage keys are retained.

## Camera drums

Open `highway.html?instrument=drums&panel=camera` to choose a tracker. Camera access starts when you press **Start camera**. Matching blue tips mode starts with six pads. Pick color freezes a mirrored frame. Tap one cap to calibrate the pair or use the reset arrow for blue. Only the hue and kit settings are saved locally. Hands mode estimates knuckle position. Green and pink mode uses separate tape colors. All tracking runs on the device. Lift a marker or hand above the dashed guide before each downward hit. Change the height or stroke size if it is hard to reach. The track is paused initially for free play.

Run `node tests/air-drums.cjs http://127.0.0.1:8814/` to test a simulated camera, audio output, simultaneous strokes, Learn scoring, denial, hand model loading and teardown. To exercise both hand strikes through the model, set `TEST_HANDS` to the path of MediaPipe's right_hands.jpg test fixture. No camera hardware is required. Verify latency, lighting, real stick grips and tracking on physical devices separately.


### Diagnosing missed hits

With the camera active, select **Debug** and **Record 15 seconds**. The song pauses for setup. Strike slowly, then alternate at normal speed. Press Play during recording to test song scoring. The clip shows the mirrored tracker input with the ready guide, pads, stick markers and decisions. The video may include the player's face and room. There is no audio or upload. Stop early with the countdown button. Save the clip and JSON separately or discard both. Closing the review keeps them available in the tab via **Review**. Browsers without recording support can still export the log.

The log uses milliseconds relative to recording start, normalized coordinates from the top left, and vertical velocity in view heights per second. A camera hit can be rejected by song scoring. A rejected crossing is visible motion that failed a stroke rule. A missing tip can leave no crossing at all. Compare the clip with the log to identify those gaps.

Run `node tests/tracker.mjs` for deterministic motion tests. The browser test checks local preview and downloads, rejected crossings, scoring, stream cleanup and log fallback. Set `AIR_TIMER=1` to include the full mobile recording timer.

### Desktop camera studio

Start the camera and select **Soundcheck**. Play four natural strokes, lifting after each. The kit estimates the strike height and stroke size from the rebounds and saves them in the current browser. Refit it after changing your camera position. **Both tips** shows the share of processed frames that contained two markers over the last two seconds. Faint cyan patches are eligible for motion assistance only near a recently confirmed tip. Assisted positions are marked in the debug log. **Hide video** changes the backdrop while keeping camera tracking active.

**Click** starts a free-play metronome. Tap to set the tempo or enter 40–220 BPM. Hit timing is measured against the nearest quarter note. Starting the song stops the metronome. **Session** shows pad totals and timing for the current kit session. Resetting stats or stopping the camera clears these counts. The session report includes MIDI and keyboard hits, while the diagnostic log only records camera tracking.

Run `DESKTOP_ONLY=1 node tests/air-drums.cjs http://127.0.0.1:8814/` for desktop browser checks. Set `AIR_SHOTS` to a local output directory ending with a slash to capture simulated frames and verify extra desktop sizes. Keep personal videos and debug logs outside this repository.
