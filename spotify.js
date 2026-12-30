// Controls the Spotify app through its scripting interface, without a login.
// Sift runs this with one of the commands below as the last argument.
ObjC.import("AppKit")

const spotify = () => Application("Spotify")
const volumeStep = 10
// Seconds. Sift shows nothing until the cover is there.
const coverTimeout = 2

const commands = {
  now: showWidget,
  player: showPlayer,
  toggle: () => change((app) => app.playpause(), (before, now) => now.state !== before.state),
  next: () => change((app) => app.nextTrack(), hasNewTrack),
  previous: () => change((app) => {
    // Otherwise Spotify only starts the current track again.
    app.playerPosition = 0
    app.previousTrack()
  }, hasNewTrack),
  shuffle: () => change((app) => { app.shuffling = !app.shuffling() }),
  repeat: () => change((app) => { app.repeating = !app.repeating() }),
  louder: () => changeVolume(volumeStep),
  quieter: () => changeVolume(-volumeStep),
  search: () => ({ view: searchForm() }),
  find: openSearch,
}

function run(args) {
  try {
    return JSON.stringify(commands[args[args.length - 1]]())
  } catch (error) {
    return JSON.stringify(explain(error))
  }
}

// MARK: Player

function showPlayer() {
  if (!isInstalled()) return { view: emptyList("Spotify isn’t installed") }
  if (!spotify().running()) return { view: closedList() }
  return { view: playerList(read(spotify())) }
}

function read(app) {
  const state = app.playerState()
  const player = {
    state,
    volume: app.soundVolume(),
    isShuffling: app.shuffling(),
    isRepeating: app.repeating(),
    track: null,
  }
  if (state === "stopped") return player
  const track = app.currentTrack
  player.track = {
    uri: track.id(),
    name: track.name(),
    artist: track.artist(),
    album: track.album(),
    coverURL: track.artworkUrl(),
    seconds: track.duration() / 1000,
    position: app.playerPosition(),
  }
  return player
}

function playerList(player) {
  return {
    type: "list",
    title: "Spotify",
    placeholder: "Search controls",
    refresh: 5,
    sections: [
      { title: "Now playing", items: [nowPlaying(player)] },
      { title: "Controls", items: controls(player) },
    ],
  }
}

function nowPlaying({ state, track }) {
  const isPlaying = state === "playing"
  const toggle = { title: isPlaying ? "Pause" : "Play", run: ["toggle"] }
  const icon = isPlaying ? "pause.fill" : "play.fill"
  if (!track) return { id: "now", lines: [{ left: [{ icon, text: "Nothing is playing" }] }], actions: [toggle] }
  return {
    id: "now",
    image: cover(track),
    lines: [
      { left: [{ text: track.name }], right: [{ tag: isPlaying ? "Playing" : "Paused", color: isPlaying ? "green" : "secondary" }] },
      {
        left: [{ text: [track.artist, track.album].filter(Boolean).join(" · "), color: "secondary" }],
        right: [{ text: `${clock(track.position)} / ${clock(track.seconds)}`, color: "secondary" }],
      },
    ],
    keywords: ["play", "pause"],
    actions: [toggle, ...links(track)],
  }
}

function links(track) {
  const [, kind, id] = track.uri.split(":")
  // Local files and ads have no page.
  if (kind !== "track" && kind !== "episode") return []
  return [
    { title: "Show in Spotify", shortcut: "cmd+o", open: track.uri },
    { title: "Copy Link", shortcut: "cmd+shift+c", copy: { text: `https://open.spotify.com/${kind}/${id}` } },
  ]
}

function controls(player) {
  return [
    control("next", "Next", "forward.fill"),
    control("previous", "Previous", "backward.fill"),
    control("shuffle", "Shuffle", "shuffle", onOff(player.isShuffling)),
    control("repeat", "Repeat", "repeat", onOff(player.isRepeating)),
    control("louder", "Louder", "speaker.wave.3.fill", { text: `${player.volume} %`, color: "secondary" }),
    control("quieter", "Quieter", "speaker.wave.1.fill"),
    control("search", "Search Spotify", "magnifyingglass"),
  ]
}

function control(id, name, icon, detail) {
  return {
    id,
    lines: [{ left: [{ icon, text: name, color: "primary" }], right: detail ? [detail] : [] }],
    actions: [{ title: name, run: [id] }],
  }
}

const onOff = (isOn) => ({ tag: isOn ? "On" : "Off", color: isOn ? "green" : "secondary" })

function clock(seconds) {
  const whole = Math.max(0, Math.floor(seconds))
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`
}

function closedList() {
  return {
    type: "list",
    title: "Spotify",
    refresh: 2,
    sections: [{
      items: [{
        id: "open",
        lines: [{ left: [{ icon: "play.fill", text: "Open Spotify", color: "primary" }], right: [{ text: "Not running", color: "secondary" }] }],
        actions: [{ title: "Open Spotify", open: "spotify:" }],
      }],
    }],
  }
}

const emptyList = (emptyText) => ({ type: "list", title: "Spotify", emptyText, sections: [] })

// MARK: Widget

// Versions of Sift without widgets never ask for this.
function showWidget() {
  // Nothing to show, so Sift leaves the widget out.
  if (!isInstalled() || !spotify().running()) return {}
  const { state, track } = read(spotify())
  if (!track) return {}
  const isPlaying = state === "playing"
  const controls = [
    { title: "Previous", icon: "backward.fill", run: ["previous"] },
    { title: isPlaying ? "Pause" : "Play", icon: isPlaying ? "pause.fill" : "play.fill", run: ["toggle"], default: true },
    { title: "Next", icon: "forward.fill", run: ["next"] },
  ]
  return {
    widget: {
      image: cover(track),
      lines: [
        { left: [{ text: track.name }] },
        { left: [{ text: track.artist || track.album, color: "secondary" }] },
        ...progress(track, isPlaying),
      ],
      actions: [...controls, ...links(track)],
      // Sooner if the track ends before that.
      refresh: isPlaying ? Math.min(5, Math.max(1, track.seconds - track.position + 0.5)) : 5,
    },
  }
}

function progress({ position, seconds }, isPlaying) {
  if (!(seconds > 0)) return []
  const clock = isPlaying ? "running" : "paused"
  return [{ left: [{ progress: { value: position, total: seconds, clock }, color: "green" }] }]
}

// MARK: Cover

// Sift only shows pictures that are files. Keeps the one of the current track.
function cover({ coverURL }) {
  const data = $.NSProcessInfo.processInfo.environment.objectForKey("SIFT_DATA")
  const name = /^https:\/\/.*\/([A-Za-z0-9]+)$/.exec(coverURL || "")?.[1]
  // A picture that doesn't exist, so that Sift shows a symbol.
  if (data.isNil() || !name) return "no-cover"
  const files = $.NSFileManager.defaultManager
  const folder = `${data.js}/covers`
  const file = `${folder}/${name}`
  if (files.fileExistsAtPath(file)) return file
  files.removeItemAtPathError(folder, $())
  files.createDirectoryAtPathWithIntermediateDirectoriesAttributesError(folder, true, $(), $())
  return download(coverURL, file) ? file : "no-cover"
}

function download(url, file) {
  const curl = $.NSTask.alloc.init
  curl.executableURL = $.NSURL.fileURLWithPath("/usr/bin/curl")
  // --remove-on-error, because half a picture would stay until the next track.
  curl.arguments = ["-q", "-fsS", "--proto", "=https", "--max-time", String(coverTimeout), "--remove-on-error", "-o", file, url]
  if (!curl.launchAndReturnError($())) return false
  curl.waitUntilExit
  return curl.terminationStatus === 0
}

// MARK: Changes

// Answers with nothing, so that Sift loads the player again.
function change(action, isDone) {
  const app = spotify()
  if (!app.running()) return {}
  const before = isDone && read(app)
  action(app)
  // Spotify takes a moment, and the player would show the old state.
  for (let tries = 0; isDone && tries < 10 && !isDone(before, read(app)); tries++) delay(0.1)
  return {}
}

const hasNewTrack = (before, now) => now.track?.uri !== before.track?.uri

function changeVolume(offset) {
  return change((app) => {
    // Spotify often reports one less than what was set.
    const steps = Math.round(app.soundVolume() / volumeStep) * volumeStep
    app.soundVolume = Math.min(100, Math.max(0, steps + offset))
  })
}

// MARK: Search

function searchForm() {
  return {
    type: "form",
    title: "Search Spotify",
    fields: [{ id: "query", type: "text", title: "Search for", placeholder: "Song, artist, album, or playlist" }],
    submit: { title: "Search", run: ["find"] },
  }
}

function openSearch() {
  const query = (input().values.query || "").trim()
  if (!query) return { message: { text: "Type what to search for", style: "failure" } }
  const url = $.NSURL.URLWithString(`spotify:search:${encodeURIComponent(query)}`)
  if ($.NSWorkspace.sharedWorkspace.openURL(url)) return {}
  return { message: { text: "Spotify isn’t installed", style: "failure" } }
}

function input() {
  const data = $.NSFileHandle.fileHandleWithStandardInput.readDataToEndOfFile
  return JSON.parse($.NSString.alloc.initWithDataEncoding(data, $.NSUTF8StringEncoding).js)
}

// MARK: Problems

function isInstalled() {
  return !$.NSWorkspace.sharedWorkspace.URLForApplicationWithBundleIdentifier("com.spotify.client").isNil()
}

function explain(error) {
  // What macOS answers if the user didn't allow it.
  const text = error.errorNumber === -1743
    ? "Allow osascript to control Spotify in System Settings → Privacy & Security → Automation"
    : String(error.message || error)
  return { view: emptyList(text), message: { text, style: "failure" } }
}
