---
name: android
description: How Stellar's Android extension works - building, running, testing and bundling an Android app (Gradle or Expo) in a terminal tab, the user's emulators (~/.android/avd, as in Android Studio) each in a panel of its own with logcat beside it, phones on USB or Wi-Fi, and tools to see and use a device (screenshot, UI tree, tap, swipe, type, keys, logcat). Use when a message starts with /android or $android, or when asked to build, run or test an Android app, start an emulator, or check something on an Android device.
---

# How Android works

Android is a Stellar extension for Android apps. Its sidebar has **Bouwen** (the project's app: project, module,
variant and device, with Run, Build, Test, Bundle, Clean and Logcat) and **Devices**: the user's emulators and the
phones connected by USB or Wi-Fi. Each emulator runs headless in a panel of its own, its live screen in the middle
(tap, drag, type there) and its logcat beside it. Use the tools below rather than `adb` or `./gradlew` in a shell: they
run in the same terminal tabs and panels the user sees.

## The app

`android_projects` lists the Android apps in the chat's project: Gradle projects (the root, or `android/` in an Expo
or React Native app) with their app modules, `applicationId` and build variants (`debug`, `release`, flavours like
`freeDebug`), and Expo apps without an `android/` folder yet. It also says what the sidebar has chosen; what you
leave out of a tool comes from those choices.

`android_run` with `action`:
- `build`: `./gradlew :app:assemble<Variant>`. `bundle`: an AAB (`bundle<Variant>`). `test`: unit tests
  (`test<Variant>UnitTest`). `clean`.
- `run`: install on a device and open the app (`install<Variant>`, then its launcher activity; a TV app's
  LEANBACK launcher too). An Expo app runs through `npx expo run:android`, which also starts Metro in that tab.
- `wait: true` waits (at most 4 minutes) and gives the last lines and the result: use it, and read the errors from
  those lines. Without it you get the terminal id (read on with `terminal_wait` / `terminal_read`).

## Devices

`android_devices` lists what is connected: the emulators that run and the phones, each with its `serial`. Every
device tool takes `device` (a serial); without it the first one is used.

`android_emulator`: `status` gives all emulators (name, Android version, running or not, serial); `start` starts one
(`avd`, its name from status, e.g. `Pixel_9_API_35`; without it the one used last) and waits until Android has
booted; `stop` stops one. Several can run at once. These are the user's own emulators, the same as in Android Studio:
start the one that fits (a tablet for a tablet layout), don't make new ones unasked; the user makes them with + in
Devices.

## Looking and using

Coordinates are in the pixels of `android_screenshot` (its long edge 1200 px), for every tool.
- `android_screenshot`: what the screen shows.
- `android_ui`: the buttons, fields and texts on screen with their centre (`knop: "Inloggen" #login @ (100, 150)`).
  Faster and more exact than a screenshot to find what to tap; a game or WebView has no tree, then use the screenshot.
- `android_tap`, `android_swipe` (swipe up to scroll down), `android_type` (into the focused field: tap it first;
  plain characters), `android_key` (`back`, `home`, `enter`, `delete`, `recents`, …).
- `android_logcat`: the last lines of the app's logcat while it runs (its `applicationId` from the sidebar, or
  `appId`), else the warnings and errors of the whole device. After a crash, the `FATAL EXCEPTION` and its stack trace
  are there.

A change to check on a device: `android_run` with `run` and `wait: true`, then `android_ui` or `android_screenshot`,
tap through, and `android_logcat` when something fails.
