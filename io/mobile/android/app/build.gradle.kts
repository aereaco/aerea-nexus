plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

android {
    namespace = "io.aerea.nexus.host"
    compileSdk = 35

    defaultConfig {
        applicationId = "io.aerea.nexus.host"
        minSdk = 26
        targetSdk = 35
        versionCode = 1
        versionName = "0.1.0"
        ndk {
            abiFilters += listOf("arm64-v8a", "x86_64")
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = false
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlinOptions {
        jvmTarget = "17"
    }

    androidResources {
        // Android AGP's default ignoreAssetsPattern includes `<dir>_*`, which silently strips
        // Nexus-Shell's `_components/`, `_pages/`, and `_assets/` directories from the APK.
        ignoreAssetsPattern = "!.svn:!.git:!.ds_store:!*.scc:.*:!CVS:!thumbs.db:!picasa.ini:!*~"
    }

    sourceSets {
        getByName("main") {
            jniLibs.srcDirs("src/main/jniLibs")
            assets.srcDirs("src/main/assets", layout.buildDirectory.dir("generated/nexusShellAssets"))
        }
    }
}

val syncNexusShellAssets by tasks.registering(Copy::class) {
    val repoRoot = rootProject.projectDir.resolve("../../..").canonicalFile
    val shellDir = repoRoot.resolve("shell")
    val outDir = layout.buildDirectory.dir("generated/nexusShellAssets")

    into(outDir)
    if (shellDir.resolve("_components").isDirectory) {
        from(shellDir.resolve("_components")) {
            into("_components")
        }
    }
    if (shellDir.resolve("_assets").isDirectory) {
        from(shellDir.resolve("_assets")) {
            into("_assets")
        }
    }
    if (shellDir.resolve("_pages/error.html").isFile) {
        from(shellDir.resolve("_pages/error.html")) {
            into("_pages")
        }
    }
}

tasks.named("preBuild") {
    dependsOn(syncNexusShellAssets)
}

dependencies {
    implementation("androidx.core:core-ktx:1.13.1")
    implementation("androidx.webkit:webkit:1.12.1")
}
