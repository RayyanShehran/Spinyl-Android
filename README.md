# Spinyl for Android

Shows the real vinyl record of the album you play in Spotify, spinning with the music. This is the phone version of
[Spinyl](https://github.com/RayyanShehran/Spinyl). Playlists and search stay in Spotify: Spinyl follows what plays there.

- **The app**: the record with its tonearm, and a tap brings the cover. Skip, pause, and drag the line or the tonearm to move through the song. *Vinyl* opens two record crates, one with the real vinyls and one with those made up from the cover: pull the front one down for the next, and tap the one you want, or use your own photo. The made-up ones come in each of the cover's colors. Black pressings are looked for when the crates are opened, and come after those in color.
- **Lyrics**: a tap turns the page on its side, with the record beside the lines. Scroll them with a finger. A tap on a line jumps there.
- **The lock screen**: opens when the screen turns off while music plays. Each tap goes to the next of its three types: the record, the record with its cover, and the record very large. The clock looks like Samsung's, and its font can be picked from the ones on the phone. It stays on the one you left. The next song comes in from the right and the one before from the left, with everything changing together. A tap on the tonearm plays or pauses, and it can be dragged here too. The small vinyl at the top right opens the app after the fingerprint or PIN. Swipe up or go back for the phone's own lock screen. Android's status bar stays, so notifications show there and under a pull down from the top, as in any app. Turn the screen off and on to come back.

## Install

1. Build it (see below), or take a finished APK, and open it on the phone. It needs Android 12 or later.
2. Open Spinyl and follow the three steps:
   - **See what Spotify plays.** Turn on notification access. Android only tells apps with that access what is playing. Spinyl doesn't read notifications. If the switch is greyed out, tap *It's greyed out*, open the menu at the top right and choose *Allow restricted settings*. Android asks for that with every app that doesn't come from a store.
   - **Show the lock screen.** Allow Spinyl to appear on top of other apps. Without it Android doesn't let the lock screen open by itself.
   - **Find more records.** Add a free token from your [Discogs settings](https://www.discogs.com/settings/developers). Without one only the Cover Art Archive is searched.

Your phone's own lock stays as it is: a PIN or fingerprint is still asked for.

## Build

You need JDK 17 or later and the Android SDK (platform 36). Android Studio brings both.

```
./gradlew :app:assembleDebug
```

The APK is then in `app/build/outputs/apk/debug/`. A debug build is signed with a key of your own computer, so one from another computer has to be removed before yours can be installed.

## How it is made

| Folder | What is in it |
| --- | --- |
| `engine/` | The desktop add-on's own code, unchanged: finding, cutting and choosing records. See `engine/README.md`. |
| `web/` | The phone's page: `phone.js` and `phone.css` are what you see, `spotify.js` stands in for the parts of Spotify's desktop app that the engine asks. |
| `app/` | The Android app. It shows the page, follows Spotify through Android's media controls and opens the lock screen. |
| `test/` | Checks of the page in a browser, with made-up songs. |
| `fakespotify/` | A stand-in for Spotify with made-up songs, only for testing on an emulator. Don't install it on a phone with Spotify. |

After a change in `engine/` or `web/`, run `python3 web/build.py`. It puts the page together in `app/src/main/assets/web/`.

```
python3 web/build.py --check   # the built page is up to date
node test/app.mjs              # what the app does, also with and without Wi-Fi
node test/arm.mjs              # the arm: with the song and under the finger, on every screen
node test/motion.mjs           # every movement, frame by frame, and the screen going off and on
```

The tests need [Playwright](https://playwright.dev) with its Chromium.

## What it asks, and whom

The song's artist, album and title go to [Discogs](https://www.discogs.com) and [MusicBrainz](https://musicbrainz.org) with the [Cover Art Archive](https://coverartarchive.org) for the record, and to [LRCLIB](https://lrclib.net) for the lyrics, only when you open them. Nothing else leaves the phone. On mobile data new albums aren't looked for and get a made-up vinyl until the phone is on Wi-Fi, unless you choose *Any network* in the settings. Another phone's hotspot usually counts as mobile data. Vinyls that were found before still show there, and only a Discogs photo that has run out is loaded again. The Discogs token is stored in the app and sent only to Discogs.

This application uses Discogs' API but is not affiliated with, sponsored or endorsed by Discogs. 'Discogs' is a trademark of Zink Media, LLC. Discogs photos may not be used commercially, are not shown when they are more than six hours out of date, and always have a "Data provided by Discogs" link next to them. Spinyl is not affiliated with Spotify.

The fonts are Figtree, Inter and Bevan, under the SIL Open Font License (`web/fonts/`).
