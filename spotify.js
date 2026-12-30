// Controls the Spotify app through its scripting interface, without a login.
// The player follows https://github.com/RealSocius/sift-youtube-music, see README.md.
ObjC.import("AppKit")

const appIdentifier = "com.spotify.client"
const automationIsDenied = -1743
const changeChecks = 30
const startChecks = 100
const secondsBetweenChecks = 0.1
const secondsToJump = 10
const volumeStep = 10
// As many as Spotify gives at once.
const maximumSongs = 10
// As many as fit below the current one.
const maximumArtistSongs = 5
const accounts = "https://accounts.spotify.com/api/token"
const catalog = "https://api.spotify.com/v1/search"
const dashboard = "https://developer.spotify.com/dashboard"
const keychainItem = "sift-spotify"

const commands = {
  now: showWidget,
  player: showPlayer,
  toggle: () => change((app) => app.playpause(), (before, now) => now.isPlaying !== before.isPlaying),
  next: () => change((app) => app.nextTrack(), hasNewTrack),
  previous: () => change(playPrevious, hasNewTrack),
  forward: () => jump((position) => position + secondsToJump),
  back: () => jump((position) => position - secondsToJump),
  restart: () => jump(() => 0),
  louder: () => changeVolume(volumeStep),
  quieter: () => changeVolume(-volumeStep),
  shuffle: () => change((app, before) => { app.shuffling = !before.isShuffling }, (before, now) => now.isShuffling !== before.isShuffling),
  repeat: () => change((app, before) => { app.repeating = !before.isRepeating }, (before, now) => now.isRepeating !== before.isRepeating),
  show: showApp,
  find: findSongs,
  search: searchInApp,
  play: playSong,
  setup: () => ({ view: setupForm() }),
  connect: connectSearch,
}

// Sift adds the arguments of an action to those of the command it belongs to.
function run([command, action = command, ...options]) {
  try {
    return JSON.stringify(commands[action](...options))
  } catch (error) {
    return JSON.stringify(explain(error, action === command))
  }
}

// MARK: Spotify app

const spotify = () => Application("Spotify")

const appURL = () => $.NSWorkspace.sharedWorkspace.URLForApplicationWithBundleIdentifier(appIdentifier)

// Nothing while Spotify is closed, because asking it would open it.
function readTrack() {
  if (appURL().isNil() || !spotify().running()) return null
  const app = spotify()
  const state = app.playerState()
  if (state === "stopped") return null

  const track = app.currentTrack
  return {
    isPlaying: state === "playing",
    isShuffling: app.shuffling(),
    isRepeating: app.repeating(),
    uri: track.id(),
    title: track.name(),
    artist: track.artist(),
    album: track.album(),
    coverURL: track.artworkUrl(),
    duration: track.duration() / 1000,
    position: app.playerPosition(),
  }
}

// Answers with nothing, so that Sift loads the player again.
function change(action, isDone) {
  const before = readTrack()
  if (!before) return failure("Nothing is playing")

  action(spotify(), before)
  // Spotify takes a moment, and the player would show the old state.
  if (isDone) waitUntil(changeChecks, () => {
    const now = readTrack()
    return now && isDone(before, now)
  })
  return {}
}

function waitUntil(checks, isDone) {
  for (let check = 0; check < checks; check++) {
    if (isDone()) return true
    delay(secondsBetweenChecks)
  }
  return false
}

function playPrevious(app) {
  // Otherwise Spotify only starts the current track again.
  app.playerPosition = 0
  app.previousTrack()
}

const hasNewTrack = (before, now) => now.uri !== before.uri

function jump(findPosition) {
  const target = ({ position, duration }) => Math.min(Math.max(0, findPosition(position)), duration - 1)
  return change(
    (app, before) => { app.playerPosition = target(before) },
    (before, now) => Math.abs(now.position - target(before)) < 3,
  )
}

function changeVolume(offset) {
  return change((app) => {
    // Spotify often reports one less than what was set.
    const steps = Math.round(app.soundVolume() / volumeStep) * volumeStep
    app.soundVolume = Math.min(100, Math.max(0, steps + offset))
  })
}

function showApp() {
  return open(appURL()) ? {} : failure("Spotify isn’t installed")
}

function searchInApp(query) {
  return open($.NSURL.URLWithString(`spotify:search:${encodeURIComponent(query)}`)) ? {} : failure("Spotify isn’t installed")
}

const open = (url) => !url.isNil() && $.NSWorkspace.sharedWorkspace.openURL(url)

// MARK: Player

function showPlayer() {
  const track = readTrack()
  return { view: track ? playerList(track) : closedList() }
}

function playerList(track) {
  const controls = playerControls(track)
  const isConnected = readKey() !== null
  const artistSongs = isConnected ? readArtistSongs(track.artist) : []
  return {
    ...emptyPlayer,
    refresh: artistSongs ? secondsToRefresh(track) : 1,
    sections: [
      { items: [nowPlaying(track, controls)] },
      isConnected
        ? artistSection(track.artist, (artistSongs ?? []).filter(({ title }) => title !== track.title), controls)
        : { items: [setupItem(controls)] },
    ],
  }
}

function closedList() {
  const isConnected = readKey() !== null
  const { artist, songs = [] } = isConnected ? readJSON("artist.json") : {}
  return {
    ...emptyPlayer,
    refresh: 2,
    sections: [
      {
        items: [{
          id: "show",
          image: "logo.png",
          lines: [
            { left: [{ text: "Nothing is playing" }] },
            { left: [{ text: "Type to find a song, or open Spotify", color: "secondary" }] },
          ],
          actions: [{ title: "Open Spotify", run: ["show"] }],
        }],
      },
      isConnected ? artistSection(artist, songs) : { items: [setupItem()] },
    ],
  }
}

const emptyPlayer = { type: "list", title: "Spotify", placeholder: "Search songs and artists", search: ["find"], sections: [] }

const artistSection = (artist, songs, controls) => ({
  title: `More from ${artist}`,
  items: songs.slice(0, maximumArtistSongs).map((song) => songItem(song, controls)),
})

// Only those with an icon are buttons.
function playerControls({ uri, isPlaying, isShuffling, isRepeating }) {
  return [
    { title: "Previous", icon: "backward.fill", shortcut: "left", run: ["previous"] },
    { title: isPlaying ? "Pause" : "Play", icon: isPlaying ? "pause.fill" : "play.fill", shortcut: "space", run: ["toggle"], default: true },
    { title: "Next", icon: "forward.fill", shortcut: "right", run: ["next"] },
    { title: `Forward ${secondsToJump} Seconds`, shortcut: "cmd+shift+n", run: ["forward"] },
    { title: `Back ${secondsToJump} Seconds`, shortcut: "cmd+shift+p", run: ["back"] },
    { title: "Start Over", shortcut: "cmd+shift+s", run: ["restart"] },
    { title: "Louder", shortcut: "cmd+u", run: ["louder"] },
    { title: "Quieter", shortcut: "cmd+d", run: ["quieter"] },
    { title: isShuffling ? "Turn Off Shuffle" : "Shuffle", shortcut: "cmd+s", run: ["shuffle"] },
    { title: isRepeating ? "Turn Off Repeat" : "Repeat", shortcut: "cmd+shift+r", run: ["repeat"] },
    { title: "Show Spotify", shortcut: "cmd+o", run: ["show"] },
    ...copyLink(uri),
  ]
}

function copyLink(uri) {
  const [, kind, id] = uri.split(":")
  // Local files and ads have no page.
  if (kind !== "track" && kind !== "episode") return []
  return [{ title: "Copy Link", shortcut: "cmd+shift+c", copy: { text: `https://open.spotify.com/${kind}/${id}` } }]
}

function nowPlaying(track, controls) {
  return {
    id: "now",
    image: cover(track),
    lines: [
      { left: [{ text: track.title }], right: track.isPlaying ? [] : [{ tag: "Paused", color: "secondary" }] },
      { left: [{ text: credits(track), color: "secondary" }] },
      ...progress(track),
    ],
    actions: controls,
  }
}

const credits = ({ artist, album }) => [artist, album].filter(Boolean).join(" · ")

function progress({ isPlaying, position, duration }) {
  if (!(duration > 0)) return []
  const clock = isPlaying ? "running" : "paused"
  return [{ left: [{ progress: { value: position, total: duration, clock }, color: isPlaying ? "green" : "secondary" }] }]
}

// Sooner if the track ends before that.
const secondsToRefresh = ({ isPlaying, duration, position }) =>
  isPlaying && duration > 0 ? Math.min(5, Math.max(1, duration - position + 0.5)) : 5

// Nothing for a new artist at first, so that the player opens without waiting for the search.
function readArtistSongs(artist) {
  if (!artist) return []
  const known = readJSON("artist.json")
  if (known.artist !== artist) {
    saveJSON("artist.json", { artist })
    return null
  }
  if (known.songs) return known.songs

  // Saved before the search, so that a failed one isn't repeated with every refresh.
  saveJSON("artist.json", { artist, songs: [] })
  try {
    // The search also finds similar artists.
    const songs = searchSongs(`artist:"${artist.replaceAll('"', "")}"`).filter(({ artists }) => artists.includes(artist))
    downloadCovers(songs, "artist")
    saveJSON("artist.json", { artist, songs })
    return songs
  } catch {
    // The player works without them.
    return []
  }
}

// MARK: Widget

function showWidget() {
  const track = readTrack()
  // Nothing to show, so Sift leaves the widget out.
  if (!track) return {}

  // Their shortcuts belong to the player.
  const [previous, toggle, next] = playerControls(track).map(({ shortcut, ...control }) => control)
  return {
    widget: {
      image: cover(track),
      lines: [
        { left: [{ text: track.title }] },
        { left: [{ text: credits(track), color: "secondary" }] },
        ...progress(track),
      ],
      actions: [previous, toggle, next, { title: "Show Spotify", shortcut: "cmd+o", run: ["show"] }, ...copyLink(track.uri)],
      refresh: secondsToRefresh(track),
    },
  }
}

// MARK: Search

function findSongs() {
  const { query } = input().values
  // Without a key, only Spotify itself can show the results.
  if (readKey() === null) return { view: { type: "list", sections: [{ items: [searchItem(query), setupItem()] }] } }

  const songs = searchSongs(query)
  downloadCovers(songs, "search")
  return {
    view: {
      type: "list",
      sections: [
        { title: `Songs for “${query}”`, items: songs.map((song) => songItem(song)) },
        { items: [searchItem(query)] },
      ],
    },
  }
}

const searchItem = (query) => ({
  id: "search",
  lines: [{ left: [{ icon: "magnifyingglass" }, { text: `Search Spotify for “${query}”` }] }],
  actions: [{ title: "Search in Spotify", run: ["search", query] }],
})

function songItem(song, controls = []) {
  return {
    id: song.uri,
    image: song.coverFile ?? "no-cover",
    lines: [
      { left: [{ text: song.title }], right: [{ text: song.length, color: "secondary" }] },
      { left: [{ text: credits({ artist: song.artists.join(", "), album: song.album }), color: "secondary" }] },
    ],
    actions: [
      { title: "Play Song", run: ["play", song.uri, song.albumURI] },
      ...copyLink(song.uri),
      ...withoutButtons(controls),
    ],
  }
}

// Return belongs to the row itself, and so does its link.
const withoutButtons = (controls) =>
  controls.filter(({ copy }) => !copy).map(({ title, shortcut, run }) => ({ title, shortcut, run }))

function searchSongs(query) {
  const country = $.NSLocale.currentLocale.objectForKey($.NSLocaleCountryCode)
  const options = [`q=${encodeURIComponent(query)}`, "type=track", `limit=${maximumSongs}`]
  // Leaves out what can't be played there.
  if (!country.isNil()) options.push(`market=${encodeURIComponent(country.js)}`)

  const url = `${catalog}?${options.join("&")}`
  let answer = request([`url = "${url}"`, `header = "Authorization: Bearer ${readToken()}"`])
  if (answer.status === 401) {
    // Spotify may end it early.
    saveJSON("token.json", {})
    answer = request([`url = "${url}"`, `header = "Authorization: Bearer ${readToken()}"`])
  }
  if (answer.status === 403) throw new Error("Spotify refused the search. The account of the key needs Premium")
  if (answer.status === 429) throw new Error("Too many searches. Try again later")
  if (answer.status !== 200) throw new Error("Spotify couldn’t be searched")
  return JSON.parse(answer.body).tracks.items.filter(Boolean).map(readSong)
}

function readSong({ uri, name, artists, album, duration_ms: duration }) {
  const seconds = Math.round(duration / 1000)
  // The smallest one that is still sharp.
  const cover = album.images.filter(({ width }) => width >= 80).sort((a, b) => a.width - b.width)[0]
  return {
    uri,
    title: name,
    artists: artists.map((artist) => artist.name),
    album: album.name,
    albumURI: album.uri,
    length: `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`,
    coverURL: cover?.url,
  }
}

// Goes on with the rest of the album.
function playSong(uri, albumURI) {
  if (!/^spotify:track:\w+$/.test(uri) || !/^spotify:album:\w+$/.test(albumURI)) throw new Error("That isn’t a song")
  startInBackground()
  spotify().playTrack(uri, { inContext: albumURI })

  let track = null
  // Spotify may play another version of the same song.
  const isStarted = waitUntil(changeChecks, () => {
    track = readTrack()
    return track?.isPlaying && (track.uri === uri || track.position < 2)
  })
  return isStarted ? { message: { text: `Playing ${track.title}`, style: "success" } } : failure("The song hasn’t started yet")
}

function startInBackground() {
  if (appURL().isNil()) throw new Error("Spotify isn’t installed")
  if (spotify().running()) return
  runProgram("/usr/bin/open", ["-g", "-b", appIdentifier])
  if (!waitUntil(startChecks, () => spotify().running())) throw new Error("Spotify didn’t start")
  // It answers a moment before it can play.
  delay(1)
}

// MARK: Key for the search

const setupItem = (controls = []) => ({
  id: "setup",
  lines: [
    { left: [{ icon: "sparkle.magnifyingglass" }, { text: "Show songs right here" }] },
    { left: [{ text: "Spotify needs a key of your own for that. It takes two minutes, once", color: "secondary" }] },
  ],
  actions: [
    { title: "Set Up Search", run: ["setup"] },
    { title: "Open Spotify’s Dashboard", open: dashboard },
    ...withoutButtons(controls),
  ],
})

const setupForm = () => ({
  type: "form",
  title: "Set Up Search",
  fields: [
    {
      id: "steps",
      type: "note",
      title: "Get a key",
      help: "1. Sign in at developer.spotify.com/dashboard with an account that has Premium.\n"
        + "2. Choose Create app. Any name works. As redirect URI, enter http://127.0.0.1:8000/callback. Nothing uses it.\n"
        + "3. Copy the Client ID and the Client Secret here.",
    },
    { id: "id", type: "text", title: "Client ID" },
    { id: "secret", type: "password", title: "Client Secret", help: "Stays in the keychain of this Mac. It can only search, not see your account." },
  ],
  submit: { title: "Connect", run: ["connect"] },
})

function connectSearch() {
  const { id = "", secret = "" } = input().values
  const key = `${id.trim()}:${secret.trim()}`
  if (!isKey(key)) return failure("Both consist of 32 letters and digits. Copy them again")

  requestToken(key)
  // Through standard input, because others could see the options of a program.
  runProgram("/usr/bin/security", ["-i"], `add-generic-password -U -a search -s ${keychainItem} -w ${key}\n`)
  if (readKey() !== key) throw new Error("The keychain didn’t take the key")
  return { message: { text: "Connected. Type to find songs", style: "success" } }
}

const isKey = (text) => /^[0-9a-f]{32}:[0-9a-f]{32}$/i.test(text)

function readKey() {
  const key = runProgram("/usr/bin/security", ["find-generic-password", "-a", "search", "-s", keychainItem, "-w"])?.trim()
  return key && isKey(key) ? key : null
}

function readToken() {
  const { token, expires } = readJSON("token.json")
  if (token && expires > Date.now()) return token
  const key = readKey()
  // Forgotten once it no longer works, so that Sift offers to set up the search again.
  return requestToken(key, () => runProgram("/usr/bin/security", ["delete-generic-password", "-a", "search", "-s", keychainItem]))
}

function requestToken(key, onUnknown = () => {}) {
  const { status, body } = request([`url = "${accounts}"`, `user = "${key}"`, 'data = "grant_type=client_credentials"'])
  if (status === 400 || status === 401) {
    onUnknown()
    throw new Error("Spotify doesn’t know this key. Check the Client ID and the Client Secret")
  }
  if (status !== 200) throw new Error("Spotify couldn’t be reached")

  const { access_token: token, expires_in: seconds } = JSON.parse(body)
  if (!/^[\w\-.]+$/.test(token)) throw new Error("Spotify gave an unexpected answer")
  // A minute early, so that it doesn't end during a search.
  saveJSON("token.json", { token, expires: Date.now() + (seconds - 60) * 1000 })
  return token
}

// The options contain secrets, so they go through standard input.
function request(options) {
  const answer = runProgram(
    "/usr/bin/curl", ["-q", "-sS", "--proto", "=https", "--max-time", "10", "-w", "\n%{http_code}", "-K", "-"], options.join("\n"),
  )
  if (answer === null) throw new Error("Spotify couldn’t be reached")
  const end = answer.lastIndexOf("\n")
  return { status: Number(answer.slice(end + 1)), body: answer.slice(0, end) }
}

// MARK: Covers

const coverName = (url) => /^https:\/\/i\.scdn\.co\/image\/([A-Za-z0-9]+)$/.exec(url ?? "")?.[1]

// Sift only shows pictures that are files. Keeps the one of the current track.
function cover({ coverURL }) {
  const name = coverName(coverURL)
  const file = name && dataFile(`covers/${name}`)
  // A picture that doesn't exist, so that Sift shows a symbol.
  if (!file) return "no-cover"
  if ($.NSFileManager.defaultManager.fileExistsAtPath(file)) return file

  emptyFolder("covers")
  return download([{ file, url: coverURL }], 2) ? file : "no-cover"
}

function downloadCovers(songs, folderName) {
  const folder = emptyFolder(folderName)
  // The addresses come from outside, so only Spotify's own pictures.
  const covered = songs.filter(({ coverURL }) => coverName(coverURL))
  if (!folder || !covered.length) return

  for (const song of covered) song.coverFile = `${folder}/${coverName(song.coverURL)}`
  // Songs of the same album share one.
  const files = new Map(covered.map(({ coverFile, coverURL }) => [coverFile, coverURL]))
  download([...files].map(([file, url]) => ({ file, url })), 3)
}

function download(pictures, seconds) {
  return runProgram("/usr/bin/curl", [
    "-q", "-fs", "--proto", "=https", "--max-time", String(seconds), "--parallel", "--remove-on-error",
    ...pictures.flatMap(({ file, url }) => ["-o", file, url]),
  ]) !== null
}

// MARK: Files and programs

function dataFile(name) {
  const folder = $.NSProcessInfo.processInfo.environment.objectForKey("SIFT_DATA")
  return folder.isNil() ? null : `${folder.js}/${name}`
}

function emptyFolder(name) {
  const folder = dataFile(name)
  if (!folder) return null

  const files = $.NSFileManager.defaultManager
  files.removeItemAtPathError(folder, $())
  files.createDirectoryAtPathWithIntermediateDirectoriesAttributesError(folder, true, $(), $())
  return folder
}

function readJSON(name) {
  const file = dataFile(name)
  if (!file) return {}
  const text = $.NSString.stringWithContentsOfFileEncodingError(file, $.NSUTF8StringEncoding, $())
  return text.isNil() ? {} : JSON.parse(text.js)
}

function saveJSON(name, content) {
  const file = dataFile(name)
  if (file) $(JSON.stringify(content)).writeToFileAtomicallyEncodingError(file, true, $.NSUTF8StringEncoding, $())
}

// What the program printed, or null if it failed.
function runProgram(path, options, text = "") {
  const task = $.NSTask.alloc.init
  const answers = $.NSPipe.pipe
  const questions = $.NSPipe.pipe
  task.executableURL = $.NSURL.fileURLWithPath(path)
  task.arguments = options
  task.standardInput = questions
  task.standardOutput = answers
  // Sift would show the last line of it.
  task.standardError = $.NSFileHandle.fileHandleWithNullDevice
  if (!task.launchAndReturnError($())) return null

  questions.fileHandleForWriting.writeData($(text).dataUsingEncoding($.NSUTF8StringEncoding))
  questions.fileHandleForWriting.closeFile
  const answer = answers.fileHandleForReading.readDataToEndOfFile
  task.waitUntilExit
  return task.terminationStatus === 0 ? $.NSString.alloc.initWithDataEncoding(answer, $.NSUTF8StringEncoding).js : null
}

function input() {
  const data = $.NSFileHandle.fileHandleWithStandardInput.readDataToEndOfFile
  return JSON.parse($.NSString.alloc.initWithDataEncoding(data, $.NSUTF8StringEncoding).js)
}

// MARK: Problems

const failure = (text) => ({ message: { text, style: "failure" } })

// Without a page, Sift shows the message on the one that is open.
function explain(error, isPage) {
  const text = error.errorNumber === automationIsDenied
    ? "Allow osascript to control Spotify in System Settings → Privacy & Security → Automation"
    : String(error.message || error)
  return { view: isPage ? { ...emptyPlayer, emptyText: text } : undefined, ...failure(text) }
}
