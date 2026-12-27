# Random video generation

The dashboard offers **Random video** alongside **Generate video**. The same text box accepts optional genre, audience or mood guidance. With review enabled, **Random script** creates a draft and stops. Length, tone and caption options use the existing workflow.

The worker asks the configured provider for three distinct topics with matching prompts and selects a pair at random. It saves the project and intermediate result together before script generation. The original job input stays unchanged for idempotency. A fresh submission draws again and may repeat an earlier topic. No additional table, dependency or queue is required.

Groq returned a topic and prompt for a sci-fi mystery. The separate local mock run produced an MP4 with real Piper audio and FFmpeg encoding. Anonymous submissions returned 401 on the Clerk server. The browser remained closed to automation. See [the handoff](../../HANDOFF.md) for test outcomes.
