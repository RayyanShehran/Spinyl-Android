# The record engine

These files are copied unchanged from the `src` folder of [Spinyl](https://github.com/RayyanShehran/Spinyl) for the desktop, at commit `b08f050`. They find the record, cut it out of its photo, choose the one that suits the cover, draw the made-up ones and keep Discogs' rules.

Don't edit them here. Change them in the desktop repo, then copy them over and run `python web/build.py`.

`web/build.py` puts the engine together with the phone's own screens (`web/phone.js`). From `ui.js` it takes only the part before the desktop's layout: the arm's pictures and measures, the cover's colors and the background.
