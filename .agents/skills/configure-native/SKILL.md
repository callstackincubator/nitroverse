---
name: configure-native
description: Use when a module needs Info.plist keys, Android permissions, entitlements or other app-level native configuration. Short skill; automated configuration lands in M4.
---

# Native config

`nitroverse configure` (M4) will read each module's `"nitroverse".nativeConfig` and apply it to an app. Until then:

1. Declare it in the module's `package.json` manifest so the data exists, for example:
   ```json
   "nitroverse": {
     "nativeConfig": {
       "ios": { "infoPlist": { "NSLocationWhenInUseUsageDescription": "Used to show your location." } },
       "android": { "permissions": ["android.permission.ACCESS_FINE_LOCATION"] }
     }
   }
   ```
   (Exact schema is enforced by `bun nv check`; follow its errors.)
2. Apply the same entries by hand in `apps/host` (iOS Info.plist / Android `AndroidManifest.xml` under `apps/host/ios|android`).
3. Document it in the module README ("Native config").

New permissions and entitlements are a stop-and-ask item: justify each one in the PR.
