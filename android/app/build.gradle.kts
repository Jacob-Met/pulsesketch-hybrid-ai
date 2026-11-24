plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

val bundle = rootProject.file("../dist")
val syncInstrument by tasks.registering(Sync::class) {
    from(bundle)
    into(layout.buildDirectory.dir("generated/instrumentAssets"))
    doFirst { require(bundle.resolve("index.html").isFile) { "Run bun run build in the repository root first." } }
}
android {
    namespace = "studio.pulsesketch"
    compileSdk = 36
    defaultConfig {
        applicationId = "studio.pulsesketch"
        minSdk = 26
        targetSdk = 35
        versionCode = 1
        versionName = "1.0"
    }
    sourceSets["main"].assets.srcDir(syncInstrument)
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}
kotlin { jvmToolchain(17) }
tasks.named("preBuild") {
    dependsOn(syncInstrument)
    doFirst { require(bundle.resolve("main.js").isFile) { "Build the web instrument with Bun before assembling the Android app." } }
}
dependencies {
    implementation("androidx.webkit:webkit:1.14.0")
    implementation("com.google.mlkit:genai-prompt:1.0.0-beta4")
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.10.2")
}
