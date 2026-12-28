# Openverse rate limit fallback

The local anonymous Openverse search quota returned HTTP 429, with 10 searches per day and a Retry-After near one day. The image provider now records that cooldown and searches Wikimedia Commons for licensed raster images while it lasts. Commons metadata retains the file page and license. Existing media jobs that already failed need a fresh Refresh media request.

A forced Openverse 429 fetched a real Commons JPEG. Fourteen targeted media tests, the web build, lint and formatting of changed code passed. The live worker was restarted with Openverse selected. The user's authenticated media refresh was not run.
