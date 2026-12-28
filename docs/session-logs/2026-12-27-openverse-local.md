# Openverse media in local development

The ignored local `.env` now selects `MEDIA_PROVIDER=openverse`. The live worker was restarted and reported Openverse. Two direct searches returned real JPEG images with source URLs and license metadata. Openverse supplies photos for the script driven media path. Pexels or Pixabay credentials are needed for stock video clips.

The editor selects script driven mode once when it detects mock placeholder assets. Refresh media then requests new scene images through the configured provider. Existing assets remain until that refresh is run. The UI exposes the source and license page for retrieved images.

The web build and 13 targeted media provider and processor tests passed. The user's authenticated refresh was not triggered during this session.
