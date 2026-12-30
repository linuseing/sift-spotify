# Spotify for Sift

See what is playing in Spotify, control it, and search for songs, all in [Sift](https://github.com/vincenzoauricchio/sift). It talks to the Spotify app on your Mac, so it needs no login.

- Type to search. <kbd>↩</kbd> plays the song and goes on with the rest of its album.
- <kbd>←</kbd> previous, <kbd>→</kbd> next, and <kbd>Space</kbd> to play or pause, while the search field is empty.
- <kbd>⌘</kbd> <kbd>K</kbd> shows everything else, such as skipping 10 seconds, shuffle, repeat, and the volume of Spotify.
- The widget shows the current song above your favorites.

## Install

You need Sift 0.8.0 or later and the Spotify app.

1. In the plugin settings of Sift, turn on **Allow plugins** and add `https://github.com/linuseing/sift-spotify`.
2. Turn on the **Spotify** widget there to see the current song whenever Sift opens.
3. Search for `spotify player` in Sift. The first time, macOS asks whether `osascript` may control Spotify. That is the program that runs this plugin.

## Songs from the search

Spotify lets programs search only with a key of your own, for which the account needs Premium. Without one, <kbd>↩</kbd> opens the search in Spotify instead. To see the songs in Sift, and more songs by the current artist in the player:

1. Sign in to [Spotify's dashboard](https://developer.spotify.com/dashboard) and choose **Create app**. Any name works. As redirect URI, enter `http://127.0.0.1:8000/callback`. Nothing uses it.
2. In the player in Sift, choose **Show songs right here**, and enter the Client ID and the Client Secret of that app.

The key can only search. It can't see or change anything in your account.

## Good to know

- The key is in the keychain of your Mac. To delete it, run `security delete-generic-password -s sift-spotify`.
- The plugin goes online only for covers and, with a key, to search and to find more songs by the current artist. Spotify limits how much a key can search.
- If you said no when macOS asked, allow it in System Settings → Privacy & Security → Automation.
- This project has nothing to do with Spotify. The logo belongs to them.

## License

[MIT](LICENSE). The player and the search follow [YouTube Music for Sift](https://github.com/RealSocius/sift-youtube-music) by RealSocius, which is based on an earlier version of this plugin.
