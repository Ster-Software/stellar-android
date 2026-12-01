# Android voor Stellar Studio

Android-apps (Gradle en Expo) bouwen, starten, testen en bundelen, logcat volgen, en een eigen Android-emulator in een paneel van Stellar Studio.

## Gebruik

Open een map met een Android-project (`settings.gradle`, `build.gradle` of een Expo-app met `eas.json`) en klik op het Android-icoon. Kies het project, de module, de variant en het toestel. Daarna kun je Run, Build, Test, Bundle, Clean en Logcat gebruiken; die draaien in terminaltabs van Stellar, en de uitslag komt ook in de statusbalk.

De sectie **Emulator** start een Android-emulator van Stellar zelf. Die staat in `~/.stellar/android/avd`, draait zonder eigen venster en verschijnt live in het Emulator-paneel: je kunt erop tikken, vegen en typen, en ⌘V plakt. Je eigen emulators in `~/.android/avd` worden nooit gestart of veranderd. Een aangesloten telefoon kun je spiegelen met scrcpy, als dat geïnstalleerd is.

Agents krijgen de tools `android_projects`, `android_run`, `android_devices`, `android_emulator`, `android_screenshot`, `android_ui`, `android_tap`, `android_swipe`, `android_type`, `android_key` en `android_logcat`. In een chat bouwt `/android-build` de app en zet de uitslag in het gesprek. De automatiseringstrigger heet **Een Android-actie is klaar**.

## Vereisten

Stellar Studio 2.0.4 of nieuwer, en de Android SDK met platform-tools, de Emulator, de Command-line Tools en minstens één system image. Ontbreekt het system image, dan installeert het paneel het met één klik.

De emulator luistert alleen op 127.0.0.1 en vraagt om een token. De lokale server van het paneel vraagt om een sleutel die bij elke start nieuw wordt gemaakt.
