# Spotify for Sift

Controls Spotify from [Sift](https://github.com/vincenzoauricchio/sift). It talks to the Spotify app on your Mac, so it needs no login or API key.

## Install

1. In Sift's settings, open **Plugins** and turn on **Allow plugins**.
2. Under **Add from Git**, paste `https://github.com/linuseing/sift-spotify` and press <kbd>↩</kbd>.
3. Check what Sift shows you, then choose **Add**.

If your version of Sift can't add plugins from Git yet, run this instead:

```sh
git clone https://github.com/linuseing/sift-spotify ~/.config/sift/plugins/sift-spotify
```

The first time, macOS asks whether `osascript` may control Spotify. That is the program that runs this plugin.

## Use

| Search for | Get |
|---|---|
| `spotify player` | What is playing, with <kbd>↩</kbd> to play or pause, and next, previous, shuffle, repeat, and volume |
| `search spotify` | A field to search in. The results open in Spotify |

On the current track, <kbd>⌘</kbd> <kbd>O</kbd> shows it in Spotify and <kbd>⇧</kbd> <kbd>⌘</kbd> <kbd>C</kbd> copies its link.

## Good to know

- The plugin stores nothing and doesn't go online itself.
- If you said no when macOS asked, allow it in System Settings → Privacy & Security → Automation.

## License

[MIT](LICENSE)
