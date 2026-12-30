# Spinyl for Android

Follows what Spotify plays on the same phone and shows that album's real vinyl, spinning, in an app and on a lock screen of its own. For looks only and not commercial. It uses the record engine of the [desktop add-on](https://github.com/RayyanShehran/Spinyl).

Keep this file current and short: a pull request that changes something described here changes it here too.

## Commands

```sh
python3 web/build.py                  # after every change in web/ or engine/. Commit app/src/main/assets/web/ with it.
./gradlew :app:assembleDebug
node test/app.mjs controls            # one part. All at once time out on a slow computer.
node test/arm.mjs && node test/motion.mjs
```

Part names are at the end of `test/app.mjs`. The tests use made-up songs in a browser. Unlocking, notifications and how smooth it is have to be tried on a phone.

## Where things are

- `app/src/main/java/dev/spinyl/mobile/`: `NowPlaying.kt` reads and controls Spotify and opens the lock screen (`Player`), `Page.kt` has the one web page that the app and the lock screen share, `LockActivity.kt` the lock screen, which can become the app, `MainActivity.kt` the app.
- `web/phone.js` and `phone.css`: everything on the screen. `clock.js`: the clock's fonts and matching a screenshot. `spotify.js`: stands in for the parts of Spotify's desktop app that the engine asks.
- `engine/`: the desktop's code, unchanged. `web/build.py` puts it together with `web/`.
- `releases/README.md`: how to release.

## Rules

- Never edit `engine/`. Change it in the desktop repo, or for the phone only with a `swap()` in `web/build.py`.
- Discogs photos: not commercial, not shown once six hours old, also right after the phone slept (`takeOffOld`), always with the "Data provided by Discogs" link. Requests name the app and its version (`Page.kt`), and their "not affiliated" notice stays in Settings.
- Keep the service's name `NowPlaying`, the id `dev.spinyl.mobile`, the signing key and the stored names that start with `real-vinyl`. Otherwise people lose their access, updates or settings.
- No keys, tokens, real covers, record photos or lyrics in the repo.

## Decided

- Playlists and search stay in Spotify.
- Real vinyls in a color that suits the cover first, plain black last. An album with only a black one gets a made-up one, and the black one stays in the crate. Made-up ones have their own crate. Their first pictures are drafts that look like the finished ones (`test/app.mjs drafts`).
- New albums are looked up on Wi-Fi only, unless changed in Settings.
- When a real vinyl isn't there, nothing pops up. A ring beside "Real" shows it, and the real crate names the reason (`waitsFor`, `PH_WAITS`). Short messages for other things can be swiped or tapped away.
- Lock screen: three looks, a tap goes around them, and it stays on the last one. The tonearm plays and skips, so there are no buttons. The phone's status bar is hidden there, and a swipe down brings it. The battery is beside the date, as a little vinyl whose ring is the charge, without the percentage sideways. A swipe up or back shows the phone's own lock screen at once, without asking for the PIN. Ten minutes after the music stopped it is gone, and a few seconds after Spotify has no song any more, also when the phone was asleep meanwhile (`longPaused`, `noSong`). A paused song that Spotify still has can stay.
- Unlocking with a finger or a face goes straight through to what was open, on any Android phone. It should feel as without Spinyl: the lock screen comes out of the dark, and is gone before it is seen if the phone is unlocked already.
- Notifications are the phone's own. Spinyl doesn't read or draw them.
- One color for the clock, text and icons everywhere. The first dot in Settings follows the album, the others never change. Where one can't be read, the background gets darker (`phColors`).
- Only a tap on the vinyl or its cover changes the view.
- The buttons for choosing a vinyl and for the lyrics are icons without words, as big as the skip buttons.
- While more real vinyls load, faint ones stand behind the first in the crate, and one that stays alone moves to the middle (`more`, `lone`). With the upright lyrics, the cover is the round label of a faint vinyl until the real one is there, never a square cut off by the edge (`node test/app.mjs faint`).
- Lyrics: the vinyl goes down and they are above it, and a tap on it closes them. They turn with the phone, inside the page (`tilt`), but only as its own rotation setting allows (`followRotation`), like the lock screen. A tap on a line spins the vinyl along (`spinAlong`). While the phone turns the vinyl goes straight along the screen (`besideLyrics`). Sideways a tap on the vinyl changes its size, and the lit lyrics button in the corner closes them. There is no X.
- The Discogs link curves along the vinyl's edge on every screen that shows one playing, clear of the arm (`AROUND`, `node test/arm.mjs link`).
- A long song name gets smaller. The vinyl, its cover and the arm keep one place and size with every name.
- Quick taps make one movement to the last target. The app moves at the lock screen's speed.
- Settings are big words and dots, not Android's usual switches. The vinyl spins in the middle at the bottom, without its arm.

## Easy to get wrong

- What looks fine in a desktop browser can flash or stop on a phone. Don't repaint moving things in each frame, and draw what comes next at almost no opacity before it is needed.
- Anything slow on the page stops a song change halfway: reading pixels, `toDataURL`, sorting colors. Workers do that (`aside` in `web/build.py`, `paintGround`). A vinyl still coming out when the next song starts goes on with that on its way out (`left`, `node test/motion.mjs halfway`).
- Spotify first gives a gray record icon in place of a new cover. `NowPlaying.kt` and `web/build.py` both recognize it, in the same way.
- After an update Android connects the notification listener late, so `Player` reads the media session itself. Without the listener Spinyl sleeps a moment after it was left, and no lock screen opens: `NowPlaying` asks for it again (`renewSoon`).
- While another device plays, Spotify can go quiet on the phone or start a second media session, and Android tells of neither. So `Player` follows all of its sessions, looks again when the screen changes (`look`), stops a song whose end is long past (`endedAt`) and holds on to Spotify's service (`keepAwake`), also with the screen off.
- Android tells of the screen going off only once it is all the way off, and after a quick off and on only when it is on again: the phone's lock screen or the last app was seen first. So `Player` looks by itself while music plays (`glance`).
- `MediaController.playbackState` says for a playing song that it was told just now, however long ago that was. Only `told`, from the callback, has the real time.
- Why the lock screen stays away on a Galaxy S24 FE until the app is opened isn't known. Emulators recover from a quiet Spotify and from killing Spinyl. `Diary.kt` keeps what happened: hold the app's icon > Share report.
- Spotify can keep a media session without a song, for a moment or for good. The lock screen keeps the last song for that moment (`SONGLESS`), and play goes out as the phone's play button.
- With its screen off the phone sleeps between songs, and a search stops halfway. A new song keeps it awake until the page says that its vinyl is there (`stayAwake`, `test/app.mjs dark`).
- When the screen comes on, Spotify may only then tell of a skip on another device. The lock screen stays dark, half a second or so at most, until the page has the right song in place (`settlePage` in `LockActivity.kt`, `settle` and `setDark` in `web/phone.js`). A change nobody saw makes no movement: `arrive` ends all of them, also the arm's fading.
- Being connected doesn't mean that there is internet, and a server may never answer. Every request needs a time limit, and what failed is tried again by itself (`soonAgain`, `networkChanged`, `node test/app.mjs offline unreachable retries silent words`).
- When Spotify plays on another device it answers late: a play right after a pause can get lost, and the old place comes back for a moment. `web/spotify.js` waits, asks again and lets the time glide (`insist`, `isOld`). `node test/app.mjs remote` plays that device.
