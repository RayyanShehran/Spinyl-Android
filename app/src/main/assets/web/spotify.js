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
  const progress = () => {
    const gone = Date.now() - now.at, off = now.off ? now.off * Math.max(0, 1 - gone / Math.max(1500, 3 * Math.abs(now.off))) : 0;
    return Math.max(0, Math.min(now.duration || Infinity, now.position + off + (now.playing ? gone * now.speed : 0)));
  };
  const move = (position, playing = now.playing) => {
    const changed = playing !== now.playing;
    now = { ...now, position, playing, at: Date.now(), off: 0 };
    tell("onprogress");
    if (changed) tell("onplaypause");
  };

  /* After play or pause was asked for, Spotify may first tell of something in between, such as still paused at the new place.
   * That is believed only if nothing else comes. If the music comes from another device, Spotify answers late, and a play that
   * follows a pause closely can get lost: it is still paused then a while later, so it is asked again. */
  const PATIENCE = 4000;
  let asked = null, doubt = 0, again = [], heardPlaying = null, aim = null;
  const settled = () => !!aim?.met && performance.now() - aim.met > 1000; // it did, so what comes now is somebody's wish
  function insist(playing) {
    again.forEach(clearTimeout);
    aim = { playing, met: 0 };
    again = [900, 2000, 3100].map((wait) => setTimeout(() => {
      if (heardPlaying === !playing && !settled()) send(playing ? "play" : "pause");
    }, wait));
  }
  const want = (playing) => { clearTimeout(doubt); asked = { playing, until: performance.now() + PATIENCE }; insist(playing); };

  /* The same for a new place: until Spotify is there it may still tell the old one. { from, at } */
  let left = null, leaving = 0;
  function isOld(state) {
    if (!left || !item || uriOf(state) !== item.uri) return false;
    const gone = Date.now() - left.at;
    return gone < PATIENCE && Math.abs(state.position - progress()) > 2000 && state.position > left.from - 3000 && state.position < left.from + gone + 3000;
  }

  /* Spotify tells of a new song in pieces: the last one jumps to its start or pauses, then nothing plays, then there is a name without
   * its cover or with the last one's, and only then the cover and that it plays. Each piece waits here a moment for the next one, so
   * that the screen changes once. */
  let held = null; // { why, since, timer }
  let sought = 0, songAt = 0; // when a place was asked for, and since when this song is known, if its start was seen
  function waitsFor(state, uri) {
    if (!item || document.hidden || window.Phone.dark) return null; // nobody sees it change
    if (!state?.title) return ["nothing", 700];
    if (uri !== item.uri) {
      if (!state.art) return ["no cover " + uri, 1200];
      const { image_url: art, album_title: album } = item.metadata;
      return state.art === art && (state.album || state.title) !== album ? ["the last cover " + uri, 500] : null;
    }
    if (now.playing && !state.playing) return ["paused", Date.now() - songAt < 1500 ? 900 : Date.now() - sought < PATIENCE ? 1200 : 350];
    return state.position < 1500 && progress() > 4000 && Date.now() - sought > 1500 ? ["from the start", 450] : null;
  }
  function setState(state) {
    const uri = state?.title && uriOf(state), told = Date.now();
    heardPlaying = state ? !!state.playing : null;
    if (aim && heardPlaying === aim.playing) aim.met ||= performance.now();
    else if (aim && !settled()) aim.met = 0; // that was still from before
    clearTimeout(leaving);
    if (state?.title && isOld(state)) {
      const as = state;
      leaving = setTimeout(() => { left = null; setState({ ...as, position: as.position + (as.playing ? Date.now() - told : 0) }); }, left.at + PATIENCE - told);
      state = { ...state, position: progress() };
    }
    if (uri && item && uri !== item.uri && newest !== uri) songAt = told;
    if (uri && uri !== newest) newestAt = told;
    if (uri) newest = uri;
    // The place can still be the last song's: it was told long before this one began
    if (uri && songAt && state.age > told - songAt + 1500) state = { ...state, position: state.playing ? told - songAt : 0 };
    const take = (s) => {
      const wait = waitsFor(s, uri);
      if (!wait) return (held = null), apply(s);
      const since = held?.why === wait[0] ? held.since : told, left = wait[1] - (Date.now() - since);
      held = { why: wait[0], since, timer: setTimeout(() => { held = null; apply(s && { ...s, position: s.position + (s.playing ? Date.now() - told : 0) }); }, Math.max(0, left)) };
    };
    clearTimeout(held?.timer);
    // A song that begins with a pause usually plays a moment later
    if (item && uri && uri !== item.uri && now.playing && !state.playing && !waitsFor(state, uri)) apply({ ...state, playing: true });
    take(state);
  }
  let newest = "", newestAt = 0;
  const albumOf = (state) => state.album || state.title;
  const uriOf = (state) => (/^spotify:track:\w+$/.test(state.id || "") ? state.id : "spotify:track:" + hash(`${state.artist}|${state.title}|${albumOf(state)}`));

  /* Which way the songs go: back to the one before, or on */
  let trail = [], skipped = null, wentBack = false;
  function follow(uri) {
    const mine = skipped && Date.now() - skipped.at < 5000 ? skipped.way : null;
    skipped = null;
    wentBack = mine ? mine === "back" : uri === trail.at(-2);
    if (wentBack) trail = uri === trail.at(-2) ? trail.slice(0, -1) : [uri]; else trail = [...trail.slice(-30), uri];
  }

  /* state: { title, artist, albumArtist, album, id, art, duration, position, speed, playing, age }, or null if nothing plays. age: how
   * long ago Spotify told the position, in ms */
  function apply(state) {
    if (!state?.title) {
      clearTimeout(doubt);
      const had = item;
      item = null;
      now = { ...now, playing: false };
      if (had) tell("songchange"), tell("onplaypause");
      return;
    }
    const artist = state.albumArtist || firstArtist(state.artist || "");
    const album = albumOf(state);
    const next = {
      uri: uriOf(state),
      metadata: {
        title: state.title, artist_name: artist, album_title: album, image_url: state.art || "",
        // Android doesn't tell Spotify's own number of the album, and the engine only needs one that stays the same
        album_uri: "spotify:album:" + hash(`${artist}|${album}`.toLowerCase()),
      },
      artists: state.artist || artist,
    };
    const other = next.uri !== item?.uri, redrawn = !!next.metadata.image_url && next.metadata.image_url !== item?.metadata.image_url;
    clearTimeout(doubt);
    const early = asked && !other && performance.now() < asked.until;
    if (early && !!state.playing !== asked.playing && !settled()) {
      const told = state, at = performance.now();
      doubt = setTimeout(() => { asked = null; apply({ ...told, position: told.position + (told.playing ? performance.now() - at : 0) }); }, asked.until - at);
      state = { ...state, playing: asked.playing };
    } else if (!early || !!state.playing !== asked.playing) asked = null;
    const paused = !!state.playing !== now.playing;
    // A cover that was there stays, also if Spotify takes it back for a moment
    if (!other && !next.metadata.image_url) next.metadata.image_url = item.metadata.image_url;
    if (other) follow(next.uri);
    item = next;
    // Spotify's times jump about a little, more so if another device plays. The lyrics and the arm glide to the new one.
    const position = state.position || 0, off = !other && now.playing && state.playing ? progress() - position : 0;
    now = { playing: !!state.playing, position, at: Date.now(), duration: state.duration || 0, speed: state.speed || 1, off: Math.abs(off) < 1500 ? off : 0 };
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
      seek: (ms) => { left = { from: progress(), at: Date.now() }; sought = Date.now(); send("seek", Math.round(ms)); move(ms); },
      next: () => { skipped = { way: "next", at: Date.now() }; send("next"); },
      back: () => { skipped = { way: "back", at: Date.now() }; send("back"); },
      addEventListener: (event, f) => (heard[event] ??= []).push(f),
    },
  };
  // What Android calls. phone.js adds the rest.
  window.Phone = { send, setState, artists: () => item?.artists || "", wentBack: () => wentBack, insist, knownFor: () => Date.now() - newestAt };
})();
