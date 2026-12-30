// Controls the Spotify app through its scripting interface. Search and playlists come from its web interface.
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
const maximumQueueInPlayer = 5
const secondsQueueStays = 30
const secondsUntilQueued = 0.5
const maximumPlaylistsInPlayer = 5
const maximumFoundPlaylists = 2
const maximumPages = 4
const songsPerPage = 50
const secondsPlaylistsStay = 300
const secondsToLogIn = 300
const accounts = "https://accounts.spotify.com"
const api = "https://api.spotify.com/v1"
const scopes = "playlist-read-private playlist-read-collaborative user-read-playback-state user-modify-playback-state"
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
  queue: showQueue,
  enqueue: addToQueue,
  skip: skipSongs,
  playlists: showPlaylists,
  songs: showPlaylistSongs,
  "play-playlist": playPlaylist,
  login: startLogin,
  "finish-login": finishLogin,
  logout: logOut,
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
      ...(isLoggedIn() ? [queueSection(track, controls)] : []),
      isConnected
        ? artistSection(track.artist, (artistSongs ?? []).filter(({ title }) => title !== track.title), controls)
        : { items: [setupItem(controls)] },
      ...(isConnected ? [playlistSection(controls)] : []),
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
      ...(isConnected ? [playlistSection()] : []),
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

  // The arrow keys lead to the other widgets, and Return to the player.
  const [previous, toggle, next] = playerControls(track).map(({ shortcut, ...control }) => control)
  const openPlayer = { title: "Open Player", command: "player", run: ["show"], default: true }
  return {
    widget: {
      image: cover(track),
      lines: [
        { left: [{ text: track.title }] },
        { left: [{ text: credits(track), color: "secondary" }] },
        ...progress(track),
      ],
      actions: [previous, { ...toggle, shortcut: "space", default: false }, next, openPlayer, { title: "Show Spotify", shortcut: "cmd+o", run: ["show"] }, ...copyLink(track.uri)],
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
        { title: "Your playlists", items: findPlaylists(query).map((playlist) => playlistItem(playlist)) },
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
      ...(isLoggedIn() ? [{ title: "Add to Queue", shortcut: "cmd+shift+a", run: ["enqueue", song.uri, song.title] }] : []),
      // More would not fit in the menu of the player.
      ...(controls.length ? withoutButtons(controls) : copyLink(song.uri)),
    ],
  }
}

// Return belongs to the row itself. The link would be the one of the current song.
const withoutButtons = (controls) =>
  controls.filter(({ copy }) => !copy).map(({ title, shortcut, run }) => ({ title, shortcut, run }))

function searchSongs(query) {
  const country = $.NSLocale.currentLocale.objectForKey($.NSLocaleCountryCode)
  const options = [`q=${encodeURIComponent(query)}`, "type=track", `limit=${maximumSongs}`]
  // Leaves out what can't be played there.
  if (!country.isNil()) options.push(`market=${encodeURIComponent(country.js)}`)

  return ask(`search?${options.join("&")}`, readToken).tracks.items.filter(Boolean).map(readSong)
}

// `readToken` gives a new one if it is told that the last one no longer works.
function ask(path, readToken, { options = [], problems = {} } = {}) {
  const send = (token) => request([`url = "${api}/${path}"`, `header = "Authorization: Bearer ${token}"`, ...options])
  let answer = send(readToken())
  if (answer.status === 401) answer = send(readToken(true))
  if (answer.status === 200) return JSON.parse(answer.body)
  if (answer.status === 204) return null
  throw new Error({
    403: "Spotify refused this. The account of the key needs Premium",
    404: "Spotify doesn’t give this to other programs",
    429: "Too many requests to Spotify. Try again later",
    ...problems,
  }[answer.status] ?? "Spotify couldn’t be reached")
}


function readSong({ uri, name, artists, album, duration_ms: duration }) {
  const seconds = Math.round(duration / 1000)
  return {
    uri,
    title: name,
    artists: artists.map((artist) => artist.name),
    album: album.name,
    albumURI: album.uri,
    length: `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`,
    coverURL: smallestCover(album.images),
  }
}

// That is still sharp. Those of some playlists have no size.
const smallestCover = (images) =>
  ((images ?? []).filter(({ width }) => width >= 80).sort((a, b) => a.width - b.width)[0] ?? images?.[0])?.url

// Goes on with the rest of the album or playlist.
function playSong(uri, contextURI) {
  if (!/^spotify:track:\w+$/.test(uri) || !/^spotify:(album|playlist):\w+$/.test(contextURI)) throw new Error("That isn’t a song")
  return start((app) => app.playTrack(uri, { inContext: contextURI }), (track) => track.uri === uri)
}

function playPlaylist(uri) {
  if (!/^spotify:playlist:\w+$/.test(uri)) throw new Error("That isn’t a playlist")
  return start((app) => app.playTrack(uri), () => false)
}

function start(play, isIt) {
  startInBackground()
  const before = readTrack()
  play(spotify())

  let track = null
  // Spotify may play another version of the same song.
  const isStarted = waitUntil(changeChecks, () => {
    track = readTrack()
    return track?.isPlaying && (isIt(track) || track.uri !== before?.uri || track.position < 2)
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
        + "2. Choose Create app. Any name works. As redirect URI, enter exactly http://127.0.0.1:8000/callback.\n"
        + "3. Copy the Client ID and the Client Secret here.",
    },
    { id: "id", type: "text", title: "Client ID" },
    { id: "secret", type: "password", title: "Client Secret", help: "Stays in the keychain of this Mac. On its own it can only search, not see your account." },
  ],
  submit: { title: "Connect", run: ["connect"] },
})

function connectSearch() {
  const { id = "", secret = "" } = input().values
  const key = `${id.trim()}:${secret.trim()}`
  if (!isKey(key)) return failure("Both consist of 32 letters and digits. Copy them again")

  requestToken(key)
  saveSecret("search", key)
  return { message: { text: "Connected. Type to find songs", style: "success" } }
}

const isKey = (text) => /^[0-9a-f]{32}:[0-9a-f]{32}$/i.test(text)

function readKey() {
  const key = readSecret("search")
  return key && isKey(key) ? key : null
}

function readToken(isOutdated = false) {
  const { token, expires } = readJSON("token.json")
  if (!isOutdated && token && expires > Date.now()) return token
  const key = readKey()
  // Forgotten once it no longer works, so that Sift offers to set up the search again.
  return requestToken(key, () => forgetSecret("search"))
}

function requestToken(key, onUnknown = () => {}) {
  const { status, body } = request([`url = "${accounts}/api/token"`, `user = "${key}"`, 'data = "grant_type=client_credentials"'])
  if (status === 400 || status === 401) {
    onUnknown()
    throw new Error("Spotify doesn’t know this key. Check the Client ID and the Client Secret")
  }
  return saveToken("token.json", status, body).token
}

function saveToken(name, status, body) {
  if (status !== 200) throw new Error("Spotify couldn’t be reached")
  const { access_token: token, expires_in: seconds, refresh_token: refreshToken, scope } = JSON.parse(body)
  if (!/^[\w\-.]+$/.test(token)) throw new Error("Spotify gave an unexpected answer")
  // A minute early, so that it doesn't end while it is in use.
  saveJSON(name, { token, scope, expires: Date.now() + (seconds - 60) * 1000 })
  return { token, refreshToken }
}

// Asked for only once in a run, because the keychain takes a moment.
const knownSecrets = {}

function readSecret(name) {
  knownSecrets[name] ??= { secret: runProgram("/usr/bin/security", ["find-generic-password", "-a", name, "-s", keychainItem, "-w"])?.trim() ?? null }
  return knownSecrets[name].secret
}

// Through standard input, because others could see the options of a program.
function saveSecret(name, secret) {
  runProgram("/usr/bin/security", ["-i"], `add-generic-password -U -a ${name} -s ${keychainItem} -w ${secret}\n`)
  delete knownSecrets[name]
  if (readSecret(name) !== secret) throw new Error("The keychain didn’t take the key")
}

function forgetSecret(name) {
  runProgram("/usr/bin/security", ["delete-generic-password", "-a", name, "-s", keychainItem])
  delete knownSecrets[name]
}

// MARK: Account

// Opens Spotify's login in the browser. Waiting for it takes longer than Sift lets an action run.
function startLogin() {
  if (readKey() === null) return { view: setupForm() }
  saveJSON("login.json", {})
  const task = $.NSTask.alloc.init
  task.executableURL = $.NSURL.fileURLWithPath("/usr/bin/osascript")
  task.arguments = ["-l", "JavaScript", "spotify.js", "player", "finish-login"]
  // Otherwise Sift would wait for it to end.
  for (const stream of ["standardInput", "standardOutput", "standardError"]) task[stream] = $.NSFileHandle.fileHandleWithNullDevice
  if (!task.launchAndReturnError($())) return failure("The login didn’t start")
  return { message: { text: "Go on in your browser", style: "success" } }
}

function finishLogin() {
  try {
    logIn()
  } catch (error) {
    saveJSON("login.json", { problem: String(error.message || error) })
  }
  return {}
}

// The login for programs on a Mac (PKCE): only who started it can finish it.
function logIn() {
  const [id] = readKey().split(":")
  const verifier = randomText() + randomText()
  const state = randomText()
  // Spotify accepts any port, as long as the rest is as in the dashboard.
  const port = 49152 + Math.floor(Math.random() * 16000)
  const redirect = encodeURIComponent(`http://127.0.0.1:${port}/callback`)

  const pipe = $.NSPipe.pipe
  const server = $.NSTask.alloc.init
  server.executableURL = $.NSURL.fileURLWithPath("/usr/bin/perl")
  server.arguments = ["login.pl", String(port), String(secondsToLogIn)]
  server.standardOutput = pipe
  if (!server.launchAndReturnError($())) throw new Error("The login didn’t start")
  open($.NSURL.URLWithString(
    `${accounts}/authorize?client_id=${id}&response_type=code&redirect_uri=${redirect}&state=${state}`
      + `&scope=${encodeURIComponent(scopes)}&code_challenge_method=S256&code_challenge=${challenge(verifier)}`,
  ))
  const answer = $.NSString.alloc.initWithDataEncoding(pipe.fileHandleForReading.readDataToEndOfFile, $.NSUTF8StringEncoding).js

  const values = Object.fromEntries(answer.split("&").map((part) => part.split("=").map(decodeURIComponent)))
  if (!answer) throw new Error("The login took too long. Try again")
  if (values.state !== state || !/^[\w-]+$/.test(values.code ?? "")) throw new Error("Spotify didn’t connect the account. Try again")

  requestAccountToken(["grant_type=authorization_code", `code=${values.code}`, `redirect_uri=${redirect}`, `client_id=${id}`, `code_verifier=${verifier}`])
  saveJSON("playlists.json", {})
}

const randomText = () => $.NSUUID.UUID.UUIDString.js.replaceAll("-", "").toLowerCase()

// The SHA-256 of the text, as Base64 for addresses.
function challenge(text) {
  const hash = runProgram("/usr/bin/shasum", ["-a", "256"], text).slice(0, 64)
  const bytes = hash.match(/../g).map((byte) => parseInt(byte, 16))
  const letters = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_"
  let encoded = ""
  for (let start = 0; start < bytes.length; start += 3) {
    const [first, second = 0, third = 0] = bytes.slice(start, start + 3)
    const group = (first << 16) | (second << 8) | third
    encoded += [18, 12, 6, 0].map((shift) => letters[(group >> shift) & 63]).join("")
  }
  // 32 bytes are 43 letters.
  return encoded.slice(0, 43)
}

function requestAccountToken(values) {
  const { status, body } = request([`url = "${accounts}/api/token"`, ...values.map((value) => `data = "${value}"`)])
  if (status === 400 && JSON.parse(body).error === "invalid_grant") {
    forgetSecret("account")
    throw new Error("The login has expired. Connect your account again")
  }
  const { token, refreshToken } = saveToken("account.json", status, body)
  // Spotify may replace it each time.
  if (refreshToken) {
    if (!/^[\w\-.]+$/.test(refreshToken)) throw new Error("Spotify gave an unexpected answer")
    saveSecret("account", refreshToken)
  }
  return token
}

function readAccountToken(isOutdated = false) {
  const { token, expires } = readJSON("account.json")
  if (!isOutdated && token && expires > Date.now()) return token
  const [id] = readKey().split(":")
  return requestAccountToken(["grant_type=refresh_token", `refresh_token=${readSecret("account")}`, `client_id=${id}`])
}

// Asks again if the user has not yet agreed to everything this version needs.
function isLoggedIn() {
  if (readKey() === null || readSecret("account") === null) return false
  const agreed = (readJSON("account.json").scope ?? "").split(" ")
  return scopes.split(" ").every((scope) => agreed.includes(scope))
}

function logOut() {
  forgetSecret("account")
  for (const name of ["account.json", "playlists.json", "queue.json", "login.json"]) saveJSON(name, {})
  emptyFolder("playlists")
  return { message: { text: "Your account is no longer connected", style: "success" } }
}

// MARK: Queue

function showQueue() {
  const page = { type: "list", title: "Spotify Queue", placeholder: "Search what comes next", emptyText: "Nothing comes next", refresh: 2 }
  if (!isLoggedIn()) return { view: { ...page, sections: [{ items: [loginItem()] }] } }
  const track = readTrack()
  if (!track) return { view: { ...page, emptyText: "Nothing is playing", sections: [] } }
  return { view: { ...page, refresh: secondsToRefresh(track), sections: [{ title: "Next up", items: readQueue(track).map((song, index) => queueItem(song, index)) }] } }
}

function queueSection(track, controls) {
  let songs = []
  try {
    songs = readQueue(track)
  } catch {
    // The player works without it.
  }
  return { title: "Next up", items: songs.slice(0, maximumQueueInPlayer).map((song, index) => queueItem(song, index, controls)) }
}

// Asked for again with every new song, and once in a while, because it can change on other devices.
function readQueue({ uri }) {
  const known = readJSON("queue.json")
  if (known.uri === uri && Date.now() - known.saved < secondsQueueStays * 1000) return known.songs

  // Saved before asking, so that a failed one isn't repeated with every refresh.
  saveJSON("queue.json", { uri, saved: Date.now(), songs: known.uri === uri ? known.songs : [] })
  const { queue } = ask("me/player/queue", readAccountToken)
  const songs = queue.filter((song) => song?.type === "track").map(readSong)
  downloadCovers(songs, "queue")
  saveJSON("queue.json", { uri, saved: Date.now(), songs })
  return songs
}

function queueItem(song, index, controls = []) {
  const { image, lines } = songItem(song)
  return {
    // The same song can come twice.
    id: `queue ${index}`,
    image,
    lines,
    actions: [
      { title: "Skip to This Song", run: ["skip", String(index + 1), song.uri] },
      ...(controls.length ? withoutButtons(controls) : copyLink(song.uri)),
    ],
  }
}

function addToQueue(uri, title) {
  if (!/^spotify:track:\w+$/.test(uri)) throw new Error("That isn’t a song")
  ask(`me/player/queue?uri=${encodeURIComponent(uri)}`, readAccountToken, {
    options: ['request = "POST"', 'data = ""'],
    problems: { 404: "Play something in Spotify first" },
  })
  // Spotify takes a moment until it is in there.
  delay(secondsUntilQueued)
  saveJSON("queue.json", {})
  return { message: { text: `Added ${title} to the queue`, style: "success" } }
}

// Playing the song itself would throw away the rest of the queue.
function skipSongs(count, uri) {
  const steps = Number(count)
  if (!Number.isInteger(steps) || steps < 1 || steps > 50) throw new Error("That isn’t a song in the queue")
  for (let step = 0; step < steps; step++) change((app) => app.nextTrack(), hasNewTrack)
  return readTrack()?.uri === uri ? {} : failure("The queue has changed in the meantime")
}

// MARK: Playlists

function showPlaylists() {
  if (!isLoggedIn()) return { view: { ...emptyPlaylists, refresh: 2, sections: [{ items: [loginItem()] }] } }

  const { playlists, isOld } = readPlaylists()
  return {
    view: {
      ...emptyPlaylists,
      // At once if Sift only has old ones to show.
      refresh: isOld ? 1 : secondsPlaylistsStay,
      sections: [{ items: playlists.map((playlist) => playlistItem(playlist)) }],
    },
  }
}

const emptyPlaylists = { type: "list", title: "Spotify Playlists", placeholder: "Search your playlists", emptyText: "No playlists yet", sections: [] }

// Old ones at first, so that the list opens without waiting. The next time, it gets new ones.
function readPlaylists() {
  const known = readJSON("playlists.json")
  if (known.playlists && Date.now() - known.saved < secondsPlaylistsStay * 1000) return { playlists: known.playlists, isOld: false }
  if (known.playlists && !known.isLoading) {
    saveJSON("playlists.json", { ...known, isLoading: true })
    return { playlists: known.playlists, isOld: true }
  }

  const playlists = askForPages(`me/playlists?limit=${songsPerPage}`).filter(Boolean).map(readPlaylist)
  downloadCovers(playlists, "playlists", false)
  saveJSON("playlists.json", { saved: Date.now(), playlists })
  return { playlists, isOld: false }
}

function askForPages(path) {
  const items = []
  for (let page = 0; page < maximumPages; page++) {
    const answer = ask(`${path}&offset=${page * songsPerPage}`, readAccountToken)
    items.push(...answer.items)
    if (!answer.next) break
  }
  return items
}

const readPlaylist = ({ id, uri, name, owner, images, items, tracks }) => ({
  id, uri, name, owner: owner?.display_name ?? "", count: (items ?? tracks)?.total, coverURL: smallestCover(images),
})

function playlistItem({ id, uri, name, owner, count, coverFile }, controls = []) {
  const songs = count === undefined ? "" : `${count} ${count === 1 ? "song" : "songs"}`
  return {
    id: uri,
    image: coverFile ?? "no-cover",
    lines: [
      { left: [{ text: name || "Untitled" }], right: [{ text: songs, color: "secondary" }] },
      { left: [{ text: owner, color: "secondary" }] },
    ],
    actions: [
      { title: "Play Playlist", run: ["play-playlist", uri] },
      { title: "Show Songs", run: ["songs", id, name] },
      // More would not fit in the menu of the player.
      ...(controls.length ? withoutButtons(controls) : [
        { title: "Copy Link", shortcut: "cmd+shift+c", copy: { text: `https://open.spotify.com/playlist/${id}` } },
        { title: "Disconnect Account", confirm: "Sift will no longer see your playlists and what comes next.", run: ["logout"] },
      ]),
    ],
  }
}

function showPlaylistSongs(id, name) {
  if (!/^\w+$/.test(id)) throw new Error("That isn’t a playlist")
  const songs = askForPages(`playlists/${id}/items?limit=${songsPerPage}`)
    .map((entry) => entry.item ?? entry.track)
    // Local files and podcasts can't be started from here.
    .filter((song) => song?.type === "track" && song.uri.startsWith("spotify:track:"))
    .map(readSong)
  downloadCovers(songs, "songs")
  return {
    view: {
      type: "list",
      title: name,
      placeholder: `Search in ${name}`,
      emptyText: "No songs here",
      sections: [{ title: name, items: songs.map((song, index) => ({ ...songItem({ ...song, albumURI: `spotify:playlist:${id}` }), id: `${index}` })) }],
    },
  }
}

// What Sift knows already, so that nobody has to wait for it.
const knownPlaylists = () => isLoggedIn() ? readJSON("playlists.json").playlists ?? [] : []

function playlistSection(controls) {
  if (!isLoggedIn()) return { items: [loginItem(controls)] }
  let { playlists, hasFailed } = readJSON("playlists.json")
  if (!playlists && !hasFailed) {
    try {
      playlists = readPlaylists().playlists
    } catch {
      // The player works without them, and doesn't ask again with every refresh.
      saveJSON("playlists.json", { hasFailed: true })
    }
  }
  return { title: "Your playlists", items: (playlists ?? []).slice(0, maximumPlaylistsInPlayer).map((playlist) => playlistItem(playlist, controls)) }
}

const findPlaylists = (query) =>
  knownPlaylists().filter(({ name }) => name.toLowerCase().startsWith(query.trim().toLowerCase())).slice(0, maximumFoundPlaylists)

function loginItem(controls = []) {
  const { problem } = readJSON("login.json")
  return {
    id: "login",
    lines: [
      { left: [{ icon: "music.note.list" }, { text: "Show your playlists and what comes next" }] },
      { left: [{ text: problem ?? "Connect your Spotify account in the browser, once", color: problem ? "red" : "secondary" }] },
    ],
    actions: [{ title: "Connect Account", run: ["login"] }, ...withoutButtons(controls)],
  }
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

// Only for Spotify's own pictures, because the addresses come from outside.
const coverName = (url) =>
  /^https:\/\/[\w-]+\.(?:scdn\.co|spotifycdn\.com)\/([\w\-./]{1,200})$/.exec(url ?? "")?.[1].replace(/[./]/g, "_")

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

function downloadCovers(songs, folderName, isNew = true) {
  const folder = isNew ? emptyFolder(folderName) : makeFolder(folderName)
  const covered = songs.filter(({ coverURL }) => coverName(coverURL))
  if (!folder || !covered.length) return

  for (const song of covered) song.coverFile = `${folder}/${coverName(song.coverURL)}`
  // Songs of the same album share one.
  const files = new Map(covered.map(({ coverFile, coverURL }) => [coverFile, coverURL]))
  const missing = [...files].filter(([file]) => !$.NSFileManager.defaultManager.fileExistsAtPath(file))
  if (missing.length) download(missing.map(([file, url]) => ({ file, url })), 3)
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
  if (folder) $.NSFileManager.defaultManager.removeItemAtPathError(folder, $())
  return makeFolder(name)
}

function makeFolder(name) {
  const folder = dataFile(name)
  if (!folder) return null
  $.NSFileManager.defaultManager.createDirectoryAtPathWithIntermediateDirectoriesAttributesError(folder, true, $(), $())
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
  return { view: isPage ? { ...emptyPlayer, emptyText: text, refresh: 10 } : undefined, ...failure(text) }
}
