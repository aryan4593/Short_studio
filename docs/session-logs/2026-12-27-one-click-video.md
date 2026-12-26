# One-click video generation

The dashboard and draft editor now start one background job for a private MP4. The dashboard defaults to a 30-second target, English narration, animated scenes and captions. Review script first stops after the draft. Manual media and render endpoints still require approval.

The isolated local run used mock scripts, Piper narration and real FFmpeg rendering. Verified a downloadable 1080×1920 MP4 with H.264 video and AAC audio. The direct flow, review-first flow, editing, status after reload and project search were checked. Unit tests passed 82/82, integration tests 3/3 and video-engine tests 5/5. Build, lint and Prisma validation and migration status passed. The last narrow-screen width adjustment has not been rechecked in the browser.
