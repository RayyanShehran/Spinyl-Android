# Releases

GitHub builds, signs and publishes the app itself.

## Release a version

1. On main, raise `versionCode` and `versionName` in `app/build.gradle.kts`, and write what is new in a file here named after the version, such as `0.3.md`.
2. Open [Release](https://github.com/RayyanShehran/Spinyl-Android/actions/workflows/release.yml), press **Run workflow** and then the green **Run workflow**.

The release is out a few minutes later, with the notes, how to install it and the APK's SHA-256. Nothing is published if the version is out already, its `versionCode` isn't higher than the last one's, its notes are missing, or the key isn't the one that signed the earlier versions. The run then says what is wrong.

With **Only try it** ticked, it builds and signs the app but publishes nothing.

## Set it up once

The key stays in GitHub's secrets, and only a run from main can use it.

1. In the repo's [Settings > Environments](https://github.com/RayyanShehran/Spinyl-Android/settings/environments), press **New environment** and name it `release`.
2. Under **Deployment branches and tags**, choose **Selected branches and tags** and add a rule for the branch `main`.
3. Under **Environment secrets**, add these two. Each line for PowerShell copies one to the clipboard, ready to paste as the value:

   `SIGNING_KEY`, the key file as text:

   ```powershell
   Set-Clipboard ([Convert]::ToBase64String([IO.File]::ReadAllBytes("$HOME\spinyl-signing-key\spinyl-release.jks")))
   ```

   `SIGNING_PASSWORD`, its password:

   ```powershell
   Set-Clipboard (Get-Content "$HOME\spinyl-signing-key\password.txt" -TotalCount 1)
   ```

4. Run the release once with **Only try it** ticked.

Keep your own copy of the key and the password. GitHub never shows a secret again, and without the key no update installs over the app.
