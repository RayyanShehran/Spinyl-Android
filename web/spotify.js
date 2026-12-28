// Stands in for the parts of Spotify's desktop app that the engine asks: what is playing, the controls and the lyrics.
// On the phone they come from Android's media controls (NowPlaying.kt) and from LRCLIB.
(() => {
  const app = window.Android; // see Page.kt
  const send = (what, value = null) => app?.send(JSON.stringify({ what, value }));
  const heard = {};
  const tell = (event) => heard[event]?.forEach((f) => f());
  const hash = (text) => {
    let a = 0x811c9dc5, b = 0x1000193;
    for (const c of text) { const n = c.codePointAt(0); a = Math.imul(a ^ n, 16777619); b = Math.imul(b ^ n, 0x5bd1e995) ^ (b >>> 15); }
    return (a >>> 0).toString(16).padStart(8, "0") + (b >>> 0).toString(16).padStart(8, "0");
  };
  // Android gives all artists in one line, and Discogs only knows the first. Some names have a comma of their own.
  const WHOLE = /^(tyler, the creator|earth, wind (&|and) fire|crosby, stills(,|\s)|emerson, lake|blood, sweat|peter, paul|me, myself)/i;
  const firstArtist = (names) => WHOLE.test(names) ? names.match(/^(tyler, the creator|earth, wind (?:&|and) fire)/i)?.[0] || names : names.split(", ")[0];

  // The time of day, as performance.now() stands still while the phone sleeps with its screen off
  let now = { playing: false, position: 0, at: Date.now(), duration: 0, speed: 1 };
  let item = null;
  const progress = () => Math.max(0, Math.min(now.duration || Infinity, now.position + (now.playing ? (Date.now() - now.at) * now.speed : 0)));
  const move = (position, playing = now.playing) => {
    const changed = playing !== now.playing;
    now = { ...now, position, playing, at: Date.now() };
    tell("onprogress");
    if (changed) tell("onplaypause");
  };

  // After play or pause was asked for, Spotify may first tell of something in between, such as still paused at the new place.
  // That is believed only if nothing else comes.
  let asked = null, doubt = 0;
  const want = (playing) => { clearTimeout(doubt); asked = { playing, until: performance.now() + 1500 }; };

  /* state: { title, artist, albumArtist, album, id, art, duration, position, speed, playing }, or null if nothing plays */
  function setState(state) {
    if (!state?.title) {
      clearTimeout(doubt);
      const had = item;
      item = null;
      now = { ...now, playing: false };
      if (had) tell("songchange"), tell("onplaypause");
      return;
    }
    const artist = state.albumArtist || firstArtist(state.artist || "");
    const album = state.album || state.title;
    const next = {
      uri: /^spotify:track:\w+$/.test(state.id || "") ? state.id : "spotify:track:" + hash(`${state.artist}|${state.title}|${album}`),
      metadata: {
        title: state.title, artist_name: artist, album_title: album, image_url: state.art || "",
        // Android doesn't tell Spotify's own number of the album, and the engine only needs one that stays the same
        album_uri: "spotify:album:" + hash(`${artist}|${album}`.toLowerCase()),
      },
      artists: state.artist || artist,
    };
    const other = next.uri !== item?.uri, redrawn = next.metadata.image_url !== item?.metadata.image_url;
    clearTimeout(doubt);
    if (asked && !other && !!state.playing !== asked.playing && performance.now() < asked.until) {
      const told = state, at = performance.now();
      doubt = setTimeout(() => { asked = null; setState({ ...told, position: told.position + (told.playing ? performance.now() - at : 0) }); }, asked.until - at);
      state = { ...state, playing: asked.playing };
    } else asked = null;
    const paused = !!state.playing !== now.playing;
    item = next;
    now = { playing: !!state.playing, position: state.position || 0, at: Date.now(), duration: state.duration || 0, speed: state.speed || 1 };
    if (other || redrawn) tell("songchange");
    if (paused || other) tell("onplaypause");
    tell("onprogress");
  }

  /* ---- lyrics, in the form in which Spotify's desktop app gives them ---- */
  const LRCLIB = "https://lrclib.net/api/";
  const notFound = () => Object.assign(new Error("404"), { status: 404 });
  const ask = async (path, query) => {
    const r = await fetch(LRCLIB + path + "?" + new URLSearchParams(query), { signal: AbortSignal.timeout(9000) });
    if (r.status === 404) return null;
    if (!r.ok) throw Object.assign(new Error("LRCLIB " + r.status), { status: r.status });
    return r.json();
  };
  const plainTitle = (t) => t.replace(/\s[-–]\s.*\b(remaster(ed)?|version|edit|mix|mono|stereo|live|single|bonus)\b.*$/i, "").replace(/\s*[([](feat|ft|with)\b.*?[)\]]/i, "").trim() || t;
  const timed = (text) => (text || "").split("\n").flatMap((line) => {
    const words = line.replace(/^(\s*\[[^\]]*\])+/, "").trim();
    return [...line.matchAll(/\[(\d+):(\d+(?:\.\d+)?)\]/g)].map((m) => ({ startTimeMs: Math.round((+m[1] * 60 + +m[2]) * 1000), words }));
  }).sort((a, b) => a.startTimeMs - b.startTimeMs);
  async function findLyrics() {
    const { metadata: m } = item, seconds = Math.round(now.duration / 1000), title = plainTitle(m.title);
    let best = await ask("get", { track_name: m.title, artist_name: m.artist_name, album_name: m.album_title, duration: seconds });
    if (!best?.syncedLyrics) {
      const near = ((await ask("search", { track_name: title, artist_name: m.artist_name })) || []).filter((l) => Math.abs(l.duration - seconds) <= 3);
      best = near.sort((a, b) => !!b.syncedLyrics - !!a.syncedLyrics || Math.abs(a.duration - seconds) - Math.abs(b.duration - seconds)).find((l) => l.syncedLyrics || (!best && l.plainLyrics)) || best;
    }
    if (!best || best.instrumental) throw notFound();
    const lines = timed(best.syncedLyrics);
    if (lines.length) return { syncType: "LINE_SYNCED", lines, providerDisplayName: "LRCLIB" };
    if (!best.plainLyrics) throw notFound();
    return { syncType: "UNSYNCED", lines: best.plainLyrics.split("\n").map((words) => ({ words })), providerDisplayName: "LRCLIB" };
  }

  window.Spicetify = {
    Platform: {},
    Queue: { nextTracks: [] },
    showNotification: (text, bad) => window.Phone.onNote?.(text, bad),
    CosmosAsync: { get: async () => ({ lyrics: await findLyrics() }) }, // only the lyrics are asked for this way
    Player: {
      get data() { return { item }; },
      getDuration: () => now.duration,
      getProgress: progress,
      isPlaying: () => now.playing,
      // Shown at once. Android tells a moment later what really happened.
      play: () => { send("play"); want(true); move(progress(), true); },
      pause: () => { send("pause"); want(false); move(progress(), false); },
      seek: (ms) => { send("seek", Math.round(ms)); move(ms); },
      next: () => send("next"),
      back: () => send("back"),
      addEventListener: (event, f) => (heard[event] ??= []).push(f),
    },
  };
  // What Android calls. phone.js adds the rest.
  window.Phone = { send, setState, artists: () => item?.artists || "" };
})();
