# Spinyl for Android

Spinyl shows the real vinyl record of the album you play in Spotify, spinning with the music, in its own app and on the lock screen. You still search and pick music in Spotify, and Spinyl follows what plays there.

This is the phone version of [Spinyl](https://github.com/RayyanShehran/Spinyl) for the Spotify desktop app.

![Spinyl, the real vinyl of what you play, for Android with Spotify: three phones with two of the lock screens and the app, in front of a clear record with blue splatter and two silver chains](docs/spinyl.jpg)

*Two of the three lock screens, and the app, taken from the app's page in a browser. Record photo and cover of Cameron Winter's "Heavy Metal" from the [Cover Art Archive](https://musicbrainz.org/release/779ce930-01bb-4d79-bd4b-a0bea84da781). They belong to their owners.*

## Install

You need Android 12 or later and the Spotify app.

1. On your phone, download the APK from the [latest release](https://github.com/RayyanShehran/Spinyl-Android/releases/latest).
2. Open it. If Android asks, allow your browser or file app to install apps.
3. Open Spinyl and follow its setup.

You can also [build it yourself](#build).

### If Play Protect blocks it

In some countries Google Play Protect blocks every app from outside the Play Store that asks for notification access, with the message "App blocked to protect your device". Spinyl needs that access to see what Spotify plays.

To install it anyway:

1. Check that the APK is from this repo's [releases](https://github.com/RayyanShehran/Spinyl-Android/releases).
2. Open the Play Store, tap your profile picture, then **Play Protect** and **Settings** (the gear), and turn off **Scan apps with Play Protect**.
3. Install Spinyl.
4. Turn **Scan apps with Play Protect** back on right away. It protects you from harmful apps.

An update may need the same steps. More about the block is on [Google's page](https://developers.google.com/android/play-protect/warning-dev-guidance).

### Setup

Spinyl asks for three things when you first open it:

1. **See what Spotify plays:** turn on notification access. Android only tells apps with that access what is playing. Spinyl doesn't read your notifications.
2. **Show the lock screen:** let Spinyl appear on top of other apps. Without it, Android doesn't let the lock screen open by itself.
3. **Find more records:** add a free token from your [Discogs settings](https://www.discogs.com/settings/developers). You can skip this, but then only the Cover Art Archive is searched and far fewer albums get a real record.

If the switch for notification access is greyed out, tap **It's greyed out**, open the menu at the top right and choose **Allow restricted settings**. Android asks for that with apps that don't come from a store.

Xiaomi, Redmi and POCO phones get one more step, **Allow it on your Xiaomi**: turn on "Show on Lock screen" and "Display pop-up windows while running in the background". Without them the lock screen can't open.

After **Start** you can set the lock screen's clock to look like your phone's own (see [The clock](#the-clock)).

Your phone's own lock stays as it is, and still asks for your PIN or fingerprint.

## Use it

### The app

- **Record:** tap it, or its cover, to go through three views: a big record at the edge of the screen, the whole record in the center, and the record with its album cover. While a new album's record isn't ready, its cover shows alone in the middle.
- **Tonearm:** tap it to pause or play. Drag it across the record to move through the song, in over the label for the next song, or outward for the previous one.
- **Previous and next:** skip as fast as you like. Several quick skips make one movement, straight to the last song. Quick taps on the record do the same with its views.
- **Vinyl** (the record icon): opens two crates, **Real** and **Made up**. Pull the front record down to see the next one, and tap the one you want. Made-up records are drawn from the album cover, and you can pick which of its colors they use. **My photo** uses a picture of your own.
- **Lyrics** (the icon with three lines): the record slides down and the lyrics come above it. Scroll through them, or tap a line to jump there. Tap the record to bring it back up. Turn the phone on its side and the lyrics are beside the record, if auto-rotate is on. There a tap on the record switches between a big one and the whole one, and the lit button in the corner closes the lyrics.
- **Settings** (top right): the lock screen and its clock, the tonearm's color, whether new records may load on mobile data, and the color of the clock and text. **A** matches the album, and the other colors stay the same for every album.

### The lock screen

It opens when the screen turns off while music plays.

- **Record or cover:** tap it to go through the three looks: the record, the record with its cover, and a very large record. Quick taps go straight to the last one, and it stays on the one you left.
- **Tonearm:** works as in the app, so you can pause and skip from here. Quick skips make one movement here too.
- **Small record at the top right:** opens the app, after your fingerprint or PIN.
- **Fingerprint or face:** unlocks the phone straight to what you had open, as usual.
- **Swipe up or go back** for the phone's own lock screen. Turn the screen off and on to return to Spinyl's.
- **Notifications:** pull down from the top, as in any app.

### The clock

Open **Settings** and tap the clock next to **Clock on the lock screen**.

- **Size:** drag the corner of the clock.
- **One line or two:** tap the clock.
- **Font:** pick one from the row.
- **Match a screenshot:** choose a screenshot of your phone's own lock screen, and Spinyl sets all three from it. The screenshot stays on the phone.

## If something goes wrong

| Problem | What to do |
| --- | --- |
| The lock screen doesn't open | Check that music is playing, that **Lock screen** is on in Spinyl's settings, and that Android lets Spinyl appear on top of other apps. On a Xiaomi, also check the two switches from [Install](#install) |
| It says nothing is playing | Check that Spinyl still has notification access, then play something in Spotify |
| Many albums get a made-up record | Add a Discogs token. New albums are also only looked up on Wi-Fi, unless you choose **Any network** in the settings. Another phone's hotspot usually counts as mobile data |
| It shows the wrong record | Tap the record icon left of the play buttons and pick another one, or use your own photo |
| Play Protect blocks the install | See [If Play Protect blocks it](#if-play-protect-blocks-it) |
| The new APK won't install | The Spinyl on your phone was probably signed with another key, as test versions from before 0.1 and ones you build yourself are. Remove the old app first. Its settings and saved records go with it |

## Build

You need JDK 17 or later and the Android SDK (platform 36). [Android Studio](https://developer.android.com/studio) brings both: open this folder in it once, so it sets up the SDK. Then run this in the folder:

```
./gradlew :app:assembleDebug
```

In PowerShell, start it with `.\gradlew` instead. The APK is then `app/build/outputs/apk/debug/app-debug.apk`.

## Change the code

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

## Privacy

- The artist and album of the song go to [MusicBrainz](https://musicbrainz.org), and to [Discogs](https://www.discogs.com) if you added a token, to find the record. Its photos come from Discogs and the [Cover Art Archive](https://coverartarchive.org).
- The title, artist, album and length go to [LRCLIB](https://lrclib.net) when you open the lyrics.
- **Find a photo** opens a Google image search for the album in your browser.
- The Discogs token is stored in the app and sent only to Discogs.
- Requests to these sites name the app and its version, as Discogs asks.

## Photos and credits

Discogs photos are for non-commercial use only, aren't shown once they are six hours old, and carry a "Data provided by Discogs" link. After that the app loads the same photo again, also on mobile data.

This application uses Discogs' API but is not affiliated with, sponsored or endorsed by Discogs. 'Discogs' is a trademark of Zink Media, LLC. Spinyl isn't affiliated with Spotify either.

The app's fonts are Figtree, Inter and Bevan. The lock screen's clock has 15 more, with only their digits. All are under the SIL Open Font License, except Roboto Slab, which is under the Apache License 2.0. The license texts are in `web/fonts/`.
