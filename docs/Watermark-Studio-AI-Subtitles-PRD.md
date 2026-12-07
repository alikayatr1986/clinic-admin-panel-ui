# Watermark Studio 3.0 — AI Subtitles
## Product requirements document (PRD)

**Version:** 1.1 | **Date:** 2026-11-30 | **Status:** Proposed, offline scope decided  
**Target:** Protected admin panel section using `Watermark-Studio-Video.html` as the reference  
**Phase:** Specification only — do not implement or modify the application in this phase.

## 1. Product vision

Extend Watermark Studio into a privacy-first video branding and subtitle tool. Users should be able to upload a video in a supported spoken language, automatically generate synchronized English subtitles using local Whisper AI, review and correct the results, and export a video containing their existing logo, watermark and subtitles. Users who already have subtitles must be able to import an SRT file without downloading an AI model.

Translation means translating spoken content into English subtitles, not dubbing or replacing the original audio. English speech should be transcribed into English directly.

## 2. Current application and integration baseline

The supplied `Watermark-Studio-Video.html` is a standalone browser application with a mixed media library, canvas preview, logo and icon overlays, video playback and seeking, individual downloads and ZIP batch export. `drawComposite()` renders media and branding; `renderPreview()` uses the selected media; `exportVideo(p)` creates a separate video element and canvas, captures at 30 FPS, routes audio through Web Audio and records using MediaRecorder. MP4/WebM availability is browser-dependent. These are source-code observations, not verified runtime behavior.

Preserve the prototype's media workflow, photo export formats, watermark controls, original files and local processing within the existing admin design. Opening or reloading Studio requires a connection to verify the admin session. Offline work continues in the already-open, authenticated Studio tab. SRT needs no AI setup. Offline AI requires local model and runtime readiness before disconnecting.

## 3. Goals, scope and priorities

| ID | Priority | Capability |
|---|---|---|
| G1 | P0 | Automatic English transcription and speech-to-English translation with multilingual Whisper |
| G2 | P0 | Import, edit and export UTF-8 SRT subtitles |
| G3 | P0 | Synchronized live preview and permanent subtitle burn-in with existing watermarks |
| G4 | P0 | Local inference, no API key, no media uploads, explicit model setup |
| G5 | P0 | Progress, cancellation, actionable errors and per-video isolation |
| G6 | P1 | Model selection, VTT import/export, optional batch AI generation |
| G7 | P1 | Persistent local subtitle projects and advanced style presets |

P0 is the release gate; P1 is optional follow-up scope. Out of scope: dubbing, speaker identification, live microphone transcription, cloud inference, arbitrary target-language translation, professional subtitle certification, and a rewrite of the existing video encoder.

## 4. User stories and primary workflow

- As a creator with a Persian, German, Arabic or other supported-language video, I want one action to produce timed English subtitles without uploading my video.
- As a creator with an existing SRT, I want to import it, correct timings and export immediately without AI setup.
- As a privacy-conscious user, I want to understand which files are downloaded and ensure my media stays on my device.

Primary flow: upload video → select video → open Subtitles panel → choose Auto-generate English or Import SRT → review/edit cues → style and preview → download SRT and/or export branded video.

## 5. Functional requirements

### FR-01 — Subtitle workspace (P0)

Add a video-only Subtitles panel consistent with the existing design. Include enable/disable, Auto-generate English, Import SRT, Download SRT, source language (Auto default, explicit supported language override), model readiness, progress/cancel and an editable cue list. Switching videos must restore that video's own cues and settings; photos must not display subtitles. Allow replacing cues only after confirmation when unsaved edits exist.

### FR-02 — SRT import (P0)

Accept `.srt` via file picker; support UTF-8, BOM, CRLF/LF, multiline cues and optional missing final newline. Parse sequence number, start/end timestamps and text. Treat text as plain text, never executable HTML. Validate finite timestamps, nonnegative start, end greater than start, nonempty text and video duration. Report invalid blocks with line/cue numbers; allow explicit import of valid blocks, never silently discard or clamp. Sort by start time; flag overlaps for review. Import does not automatically translate existing SRT text; label it as imported and allow manual editing. Preserve current cues on failure or cancellation.

### FR-03 — Local AI setup (P0)

Use a multilingual Whisper checkpoint that explicitly supports the translate task (not an English-only checkpoint or a model variant lacking translation support). Show model name, actual download size where available, cache status and hardware backend. Ask before first model/runtime download. Provide download progress, retry and cache removal. Verify offline readiness by checking all required assets, not merely a model flag. Never silently fall back to a cloud API.

### FR-04 — Automatic English subtitles (P0)

Extract and decode the selected video's audio locally; downmix to mono and resample to 16 kHz PCM. Detect source language when Auto is selected. Use transcription for English speech and Whisper speech-to-English translation for supported non-English speech. Explicit language selection overrides detection. Produce segment timestamps relative to the original video timeline. Process bounded chunks with overlap, merge duplicates and reconcile timestamps; avoid invented cues in silence. Handle missing audio, unsupported codecs, uncertain language, mixed-language speech and inference failures with clear messages. Mark generated subtitles as machine-generated and require review before claiming accuracy. No promise of perfect translation or word-level timing.

### FR-05 — Cue editing (P0)

Display start, end and text for each cue. Support add, edit, delete, split and merge adjacent cues, plus seek-to-cue. Validate edits immediately. Use millisecond precision internally; provide readable timestamps. Warn about overlaps, excessive reading speed (proposed 20 characters/second) and long lines (proposed 42 characters); warnings do not silently rewrite text. Preserve previous committed cues until a generation job succeeds. Allow users to discard pending results.

### FR-06 — Styling and rendering (P0)

Controls: font family (system fonts), relative font size, text color, bold, background opacity, outline, top/center/bottom position and safe-area margin. Proposed defaults: white bold sans-serif, font height 4% of video height, dark translucent background, bottom-center with 5% safe margin. Wrap text within 90% of frame width; warn if cues exceed two lines or available height. Draw subtitles after icon and logo layers; warn about watermark overlap and let the user reposition either. Use the same layout algorithm for preview and export. Render cues using start <= media time < end; gaps show no text. For overlaps, display active cues in stable start-time order and warn if they cannot fit.

### FR-07 — Export (P0)

Download standalone UTF-8 SRT with sequential numbering and `HH:MM:SS,mmm` timestamps. Export video with optional burned-in subtitles, existing watermark settings and original audio where supported. Subtitle toggle affects burn-in but not SRT download. Retain existing format and bitrate controls; no silent MP4-to-WebM fallback when MP4 is explicitly selected. Export uses a frozen snapshot of the selected video's cues and styles. Batch ZIP must use each video's own subtitle state; photos remain unchanged. AI generation is not automatically triggered by batch export. Provide explicit cancellation and no partial download presented as successful.

### FR-08 — Job lifecycle (P0)

Show stages: preparing audio, downloading/loading model, detecting language, generating/translating, merging cues, complete or failed. Use determinate progress only where measurable; otherwise show an indeterminate indicator. Allow cancel during download and inference; terminate worker if cooperative cancellation is unavailable. Prevent concurrent AI/export jobs in MVP. Ignore stale results after cancellation or video removal. Release audio buffers, workers, object URLs and temporary media resources. Keep prior subtitles on failed jobs.

## 6. Proposed technical architecture

These are implementation recommendations, not features already built. Validate the runtime/model combination before committing to a dependency version.

1. UI/main thread: media library, cue editor, job controller, preview and existing export orchestration.
2. Local audio extraction: try browser-native decoding where supported; use a locally bundled FFmpeg/WASM fallback only if necessary for supported input containers. Avoid assuming `decodeAudioData()` can decode every video container. Preserve original media timestamps and account for audio offsets.
3. Inference worker: evaluate Transformers.js with a compatible multilingual Whisper ONNX model, using WebGPU when supported and WASM/CPU fallback. Pin runtime and model revisions, confirm translation and timestamp support on both backends. If the selected stack cannot satisfy these requirements, evaluate whisper.cpp WASM rather than silently dropping translation.
4. Cue processing: normalize to millisecond timestamps, reconcile overlapping audio windows, validate and sort cues, generate SRT. Start with approximately 30-second windows and 5-second overlap; tune against fixtures and model capabilities. Do not assign word-level timestamps by interpolation and present them as measured.
5. Canvas rendering: extend the shared compositor with explicit subtitle cues, style and media time. Use preview video currentTime for preview and the separate export video currentTime for export; never read the currently selected preview video's clock during export. Cache layout where possible and use video frame callbacks where supported.
6. Local assets: cache only approved, pinned model and runtime assets with browser-supported storage. Keep admin documents, API responses, credentials and projects outside persistent Studio storage. Use the protected admin route and existing session verification.

### Proposed state and interfaces

Per-video subtitle state: mediaId, enabled, source (imported/generated/manual), sourceLanguage, targetLanguage (en for AI), cues, style, revision, generation metadata. Each cue has id, startMs, endMs and text. Generation metadata records model revision, backend and task; do not persist audio by default. Job state includes jobId, mediaId, stage, progress, cancellation and error. Use immutable export snapshots and revision checks to prevent stale writes.

Conceptual interfaces (not implementation): parseSrt(text), serializeSrt(cues), extractAudio(media, signal), generateEnglishCues(audio, options, signal), validateCues(cues, duration), renderSubtitles(ctx, cues, style, timeMs, dimensions). Worker messages should carry jobId and mediaId, with typed progress/result/error/cancel events.

## 7. Nonfunctional requirements

- Privacy: no media, audio, transcripts or filenames sent to remote endpoints; no telemetry by default. Only explicitly approved runtime/model asset downloads may use network access. Document network origins and verify with network inspection. Render imported/generated text safely.
- Offline use is limited to the already-open, authenticated Studio tab. SRT works without AI assets. AI works after verified local setup. Opening or reloading requires a connection and server session verification. Handle cache eviction and storage quota failures with actionable feedback.
- Performance: proposed MVP test envelope is videos up to 10 minutes, 1080p, on a documented reference desktop with 16 GB RAM. Longer/4K videos are best effort until benchmarked. Bound audio/inference memory and avoid loading all videos into PCM simultaneously. Measure real-time factor, peak memory and model setup time; do not promise a fixed inference speed before benchmarking.
- Responsiveness: UI remains interactive during inference; cancellation acknowledged within 2 seconds on reference hardware (proposed target). Export remains real-time under the existing MediaRecorder design and requires a visible tab; warn about background throttling.
- Compatibility: target current desktop Chrome and Edge first; capability-detect WebGPU, WASM, audio decoding and MediaRecorder. Safari/Firefox are best effort pending testing. Document browser versions, OS, model and backend used in validation.
- Accessibility: keyboard-operable controls, labeled fields, visible focus, screen-reader status updates, readable errors and sufficient contrast.
- Reliability: original media never overwritten; failed jobs preserve committed cues; no cross-video cue leakage; clean up on removal and cancellation.

## 8. Acceptance criteria and QA plan

| Test | Pass condition |
|---|---|
| AC01 English speech | Generate editable English cues with meaningful text and valid timestamps. |
| AC02 Translation | Persian, German and Arabic fixtures produce English subtitles conveying the spoken meaning; bilingual reviewers check results. |
| AC03 SRT round trip | Valid multiline Unicode SRT imports and exports with equivalent text/timing, including BOM and CRLF fixtures. |
| AC04 Invalid SRT | Malformed times, empty cues and out-of-range cues produce actionable errors without destroying prior data. |
| AC05 Sync | Synthetic fixture with known speech boundaries: median boundary error <= 500 ms, 95th percentile <= 1 s (proposed target, validate in spike); preview and export agree within one captured frame at cue boundaries under normal playback. |
| AC06 Rendering | Landscape and portrait fixtures show readable, wrapped subtitles inside safe margins, with logo and icon preserved. |
| AC07 Export | Supported MP4/WebM output plays with original audio and visible subtitles; subtitle-off export has no captions; SRT remains downloadable. |
| AC08 Isolation | Two videos with different cues and one photo export correctly individually and in ZIP. |
| AC09 Cancellation | Cancel download/inference/export; UI recovers, no stale result or partial successful output, prior cues retained. |
| AC10 Privacy/offline | Open Studio online as an authorized operator. Disconnect without reloading and import, edit and download SRT before AI setup. In a separate run, finish local AI setup online, disconnect without reloading, select a new video and generate usable timed English cues locally. Network inspection confirms zero HTTP(S) requests for offline processing and no user content transfers during setup or use. Persistent storage inspection finds no protected admin responses, session credentials or user projects stored by Studio. Test fresh open and reload separately while server session verification is unavailable. Both withhold Studio. After reconnecting, an authorized session can enter and an unauthorized session is still denied. |
| AC11 Failure paths | Missing audio, silence, unsupported codec, GPU failure, cache eviction and insufficient storage show actionable messages; no cloud fallback. |
| AC12 Regression | Existing photo formats, watermark placement/patterns, video playback/seek, audio export and batch ZIP still work. |

Use licensed or synthetic fixtures with reference transcripts/translations, including accents, background noise, silence, mixed languages, long speech, Unicode, variable frame rate and nonzero audio offsets. Proposed quality gate: at least 90% of sampled translated segments preserve essential meaning on a curated clean-speech set, with no critical meaning reversals; report English WER and translation review results separately. These thresholds are proposed and must be approved after baseline measurement, not claimed as achieved. Human review remains necessary for publication.

## 9. Delivery milestones (future implementation)

- M0 — Feasibility spike completed. Open-tab SRT and local WASM execution were observed. Cold offline reload failed and is excluded from Phase 2. Arabic and Persian translation, usable WebGPU output and browser audio timeline offsets need follow-up before the affected AI acceptance criteria can pass.
- M1 — SRT foundation: per-video state, parser/serializer, editor, shared renderer, preview and burn-in; regression tests.
- M2 — Local AI: model manager, audio pipeline, worker, English generation/translation, progress, cancellation and recovery.
- M3 — Integration and release: mixed-media ZIP, privacy/offline tests, compatibility matrix, performance/quality evaluation, accessibility and documentation.

Do not start M1/M2 implementation until this PRD is approved. Release only when P0 acceptance tests pass or exceptions are explicitly approved and documented.

## 10. Risks and open decisions

| Risk / decision | Proposed mitigation or default |
|---|---|
| Whisper model/runtime translation compatibility | M0 found failures for Arabic and Persian translation and WebGPU output. Follow-up must prove usable translation and timestamps on the approved backend and model. Keep multilingual Base and Small as candidates pending benchmarks. |
| Large downloads and CPU latency | Show actual sizes; explicit consent; cache assets; provide smaller compatible model and CPU fallback. |
| Offline entry | Require server session verification on open or reload. Support offline work in the authenticated tab that is already open. |
| Hallucinations, translation errors and timing drift | Silence fixtures, chunk reconciliation, bilingual QA and editable cues. |
| Long video memory / export drift | Bounded chunks, reference hardware limits, visible-tab guidance and sync tests. |
| Model and runtime licensing | Verify exact revisions, redistribution rights, notices and dependency licenses before packaging. |
| Subtitle persistence | MVP session-only; warn before reload/close when edits would be lost. Persistent projects are P1. |
| Imported non-English SRT | Import as supplied; translating SRT text itself is not part of MVP. |

Product owner approval is needed for the proposed model defaults, reference hardware and limits, quality gates and P1 scope. M0 used a temporary HTTPS harness and synthetic fixtures. Production admin integration and Phase 2 release acceptance still require verification.

## 11. Handoff instructions for the implementation agent

Use this PRD and `Watermark-Studio-Video.html` as inputs. Preserve the original HTML as the reference and integrate the workspace into the protected admin panel after implementation is authorized. First return an implementation plan, dependency and model choices with evidence, feasibility findings, affected functions, test strategy and unresolved decisions. Implement P0 incrementally after approval, with regression tests and a clear record of limitations. Deliver the updated application, required local assets, setup instructions and QA results in the implementation phase.
