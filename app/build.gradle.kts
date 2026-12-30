plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}
android {
    namespace = "dev.spinyl.mobile"
    compileSdk = 36
    defaultConfig {
        applicationId = "dev.spinyl.mobile"
        minSdk = 31
        targetSdk = 36
        versionCode = 13
        versionName = "0.3.8"
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    buildFeatures { buildConfig = true }
    // The page's files are packed already, and the WebView reads them often
    androidResources { noCompress += listOf("woff2") }
}
kotlin { compilerOptions { jvmTarget = org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17 } }
dependencies {
    implementation("androidx.activity:activity-ktx:1.10.1")
}
