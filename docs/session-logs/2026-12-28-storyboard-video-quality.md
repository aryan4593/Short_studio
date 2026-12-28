# Storyboard video quality

The Japan short exposed two problems. The default animation mode produced geometric illustrations for a travel script, and the stock fallback accepted a railway in England and a lake in Finland. The default storyboard now uses the existing LLM to choose stock footage or animation for each scene and plan up to two distinct stock shots.

Each planned stock search can require a named subject or location in source metadata. The stock adapters filter and rank a small set of candidates. Optional local CLIP scores up to three shortlisted thumbnails. Commons favors relevant photographs for ordinary stock queries. The worker records unmatched shots and stops automatic rendering when a scene lacks its primary shot. An unmatched alternate leaves the primary shot in place.

Shot metadata lives in existing asset records. FFmpeg cuts between matched visuals while retaining the original scene voiceover and subtitle timeline. In the approved script editor, review the shot previews in scene order and use **Replace a scene visual** to search for a different asset. Rendering from the editor uses the reviewed assets.

Pixabay and Pexels footage require a configured key. Openverse and Wikimedia Commons provide a keyless image path. See the development guide for local CLIP setup. Kokoro narration, shot uploads, and local image and video generation remain tracked separately.

Live keyless checks retrieved licensed Wikimedia Commons photographs for Mount Fuji and Kyoto’s Philosopher’s Path. The existing Japan script opened in the running editor with the new shot previews. The provider checks ran independently of that project.
