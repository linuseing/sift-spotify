# Spotify for Sift

See what is playing in Spotify, control it, and search for songs, all in [Sift](https://github.com/vincenzoauricchio/sift). It talks to the Spotify app on your Mac, so the player needs no login.

- Type to search. <kbd>↩</kbd> plays the song and goes on with the rest of its album.
- <kbd>←</kbd> previous, <kbd>→</kbd> next, and <kbd>Space</kbd> to play or pause, while the search field is empty.
- <kbd>⌘</kbd> <kbd>K</kbd> shows everything else, such as skipping 10 seconds, shuffle, repeat, and the volume of Spotify.
- `spotify playlists` shows your playlists, if you connect your account. <kbd>↩</kbd> plays one, <kbd>⌘</kbd> <kbd>↩</kbd> shows its songs.
- `spotify queue` and the player show what comes next, also with your account. <kbd>⌘</kbd> <kbd>↩</kbd> on a song adds it to the queue.
- The widget shows the current song above your favorites. With <kbd>↑</kbd> you get there, <kbd>↩</kbd> opens the player, and <kbd>Space</kbd> plays or pauses. In Sift 0.9.0 and earlier, <kbd>↩</kbd> opens Spotify instead.

## Install

You need Sift 0.8.0 or later and the Spotify app.

1. In the plugin settings of Sift, turn on **Allow plugins** and add `https://github.com/linuseing/sift-spotify`.
2. Turn on the **Spotify** widget there to see the current song whenever Sift opens.
3. Search for `spotify player` in Sift. The first time, macOS asks whether `osascript` may control Spotify. That is the program that runs this plugin.

## Songs from the search

Spotify lets programs search only with a key of your own, for which the account needs Premium. Without one, <kbd>↩</kbd> opens the search in Spotify instead. To see the songs in Sift, and more songs by the current artist in the player:

1. Sign in to [Spotify's dashboard](https://developer.spotify.com/dashboard) and choose **Create app**. Any name works. As redirect URI, enter exactly `http://127.0.0.1:8000/callback`.
2. In the player in Sift, choose **Show songs right here**, and enter the Client ID and the Client Secret of that app.

On its own, the key can only search. It can't see or change anything in your account.

## Your playlists and the queue

With the key in place, choose **Show your playlists and what comes next** in the player or in `spotify playlists`. Your browser opens, and Spotify asks whether the app you created may see your playlists, see what is playing, and control it. The last one is what Spotify wants for adding to the queue. The app can't change your playlists. Playlists made by Spotify itself can be played, but their songs can't be listed, because Spotify doesn't allow that.

To undo this, choose **Disconnect Account** in the actions of a playlist. In your Spotify account, you can also remove the app under **Manage apps**.

## Good to know

- The key and the login are in the keychain of your Mac. To delete the key, run `security delete-generic-password -s sift-spotify -a search`.
- During the login, the plugin waits up to five minutes for your browser, on an address that only this Mac can reach.
- The plugin goes online only for covers and, with a key, to search, to find more songs by the current artist, and to load your playlists and the queue. Spotify limits how much a key can search.
- If you said no when macOS asked, allow it in System Settings → Privacy & Security → Automation.
- This project has nothing to do with Spotify. The logo belongs to them.

## License

[MIT](LICENSE). The player and the search follow [YouTube Music for Sift](https://github.com/RealSocius/sift-youtube-music) by RealSocius, which is based on an earlier version of this plugin.
