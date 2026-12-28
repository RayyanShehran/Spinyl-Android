// Only for trying Spinyl on an emulator: says that it is Spotify and pretends to play a few songs. Never part of the app.
plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}
android {
    namespace = "com.spotify.music"
    compileSdk = 36
    defaultConfig {
        applicationId = "com.spotify.music"
        minSdk = 31
        targetSdk = 36
        versionName = "fake"
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}
kotlin { compilerOptions { jvmTarget = org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17 } }
