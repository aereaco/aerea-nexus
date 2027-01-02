plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

val resolvedVersionCode: Int = System.getenv("ANDROID_VERSION_CODE")?.toIntOrNull()
    ?: run {
        try {
            val proc = ProcessBuilder("git", "rev-list", "--count", "HEAD")
                .directory(rootProject.projectDir)
                .redirectErrorStream(true)
                .start()
            val count = proc.inputStream.bufferedReader().readText().trim().toIntOrNull() ?: 1
            100 + count
        } catch (_: Exception) {
            100
        }
    }

val resolvedVersionName: String = System.getenv("ANDROID_VERSION_NAME")?.takeIf { it.isNotBlank() }
    ?: run {
        try {
            val proc = ProcessBuilder("git", "rev-parse", "--short=8", "HEAD")
                .directory(rootProject.projectDir)
                .redirectErrorStream(true)
                .start()
            val sha = proc.inputStream.bufferedReader().readText().trim()
            if (sha.isNotBlank()) "0.1.0-beta.$sha" else "0.1.0-beta"
        } catch (_: Exception) {
            "0.1.0-beta"
        }
    }

val releaseKeystorePath: String? = System.getenv("ANDROID_KEYSTORE_PATH")?.takeIf { it.isNotBlank() }
val hasReleaseSigning: Boolean = releaseKeystorePath != null && file(releaseKeystorePath).isFile

android {
    namespace = "io.aerea.nexus.host"
    compileSdk = 35

    defaultConfig {
        applicationId = "io.aerea.nexus.host"
        minSdk = 26
        targetSdk = 35
        versionCode = resolvedVersionCode
        versionName = resolvedVersionName
        ndk {
            abiFilters += listOf("arm64-v8a", "x86_64")
        }
    }

    signingConfigs {
        if (hasReleaseSigning) {
            create("release") {
                storeFile = file(releaseKeystorePath!!)
                storePassword = System.getenv("ANDROID_KEYSTORE_PASSWORD") ?: ""
                keyAlias = System.getenv("ANDROID_KEY_ALIAS") ?: "aerea-android"
                keyPassword = System.getenv("ANDROID_KEY_PASSWORD")
                    ?: (System.getenv("ANDROID_KEYSTORE_PASSWORD") ?: "")
            }
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            if (hasReleaseSigning) {
                signingConfig = signingConfigs.getByName("release")
            }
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
            assets.srcDirs(layout.buildDirectory.dir("generated/nexusShellAssets"))
        }
    }
}

val syncNexusShellAssets by tasks.registering(Copy::class) {
    val repoRoot = rootProject.projectDir.resolve("../../..").canonicalFile
    val hostUiDir = repoRoot.resolve("io/host-ui")
    val shellDir = repoRoot.resolve("shell")
    val outDir = layout.buildDirectory.dir("generated/nexusShellAssets")

    into(outDir)
    if (hostUiDir.isDirectory) {
        from(hostUiDir)
    }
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
