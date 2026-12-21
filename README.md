# MT CHATING Android

Capacitor Android wrapper for the prepared MT CHATING app. The Firebase config in `www/index.html` points to `mt-charing`.

## Build an APK using GitHub Actions (recommended on a phone)

1. Create a GitHub repository and upload all files/folders from this project.
2. Open the repository's **Actions** tab.
3. Run **Build MT CHATING Android APK** (or push to `main`).
4. Open the completed workflow and download the `MT-CHATING-debug-apk` artifact.
5. Extract it and install `app-debug.apk` on your Android phone. Permit installation from that source when prompted.

This is a debug APK for testing, not a Play Store release.

## Firebase setup

- Firebase Console → Authentication → Sign-in method → enable Email/Password.
- Confirm Realtime Database is enabled for `mt-charing`.
- Review `database.rules.json`, then from the project directory run:
  ```sh
  firebase use mt-charing
  firebase deploy --only database
  ```
- Do not use open/public database rules. The included rules restrict profile writes, status writes, and chat messages to authenticated users / chat members.
- Verify the Cloudinary unsigned upload preset used in the HTML is enabled and has suitable file size/format restrictions.

## Current scope

The app currently includes email login/registration, profiles, profile photos, online/offline status, and basic real-time text chat. Voice notes, image messages inside chat, read receipts, push notifications, and end-to-end encryption are not included yet.

Firebase client config is not a server secret; database security rules provide access control.
