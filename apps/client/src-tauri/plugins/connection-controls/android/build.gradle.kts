import org.gradle.api.tasks.testing.Test
import org.jetbrains.kotlin.gradle.dsl.JvmTarget
import org.jetbrains.kotlin.gradle.tasks.KotlinCompilationTask

plugins {
    id("com.android.library")
    id("org.jetbrains.kotlin.android")
}

// apps/client/frontend.lock.json owns the frontend identity this client ships.
// The expected-version constant is generated from it, so a lock bump can never
// leave Kotlin demanding an older bundle: v0.2.76-v0.2.81 shipped exactly that
// drift (Kotlin pinned 0.12.2, the APK carried 0.13.5) and every connection
// attempt was rejected before the WebView ever navigated.
val frontendLock = file("../../../../frontend.lock.json")
val generatedFrontendSource = layout.buildDirectory.dir("generated/bundled-frontend")

val generateBundledFrontendVersion = tasks.register("generateBundledFrontendVersion") {
    description = "Generate BundledFrontendVersion.kt from apps/client/frontend.lock.json"
    group = "build"
    inputs.file(frontendLock).withPathSensitivity(PathSensitivity.RELATIVE)
    outputs.dir(generatedFrontendSource)
    doLast {
        check(frontendLock.isFile) {
            "Missing ${frontendLock.path}. The bundled frontend version must come from " +
                "apps/client/frontend.lock.json, never from a literal in Kotlin."
        }
        // Read the two fields directly: the lock is a flat JSON object this repo
        // writes itself, and a JSON parser would drag the buildscript classpath
        // into a configuration-cache-sensitive task for no real gain.
        val lockText = frontendLock.readText()
        fun lockField(name: String): String =
            Regex("\"$name\"\\s*:\\s*\"([^\"]*)\"").find(lockText)?.groupValues?.get(1)?.trim().orEmpty()
        val version = lockField("upstreamVersion")
        val commit = lockField("upstreamCommit")
        check(Regex("""^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$""").matches(version)) {
            "frontend.lock.json upstreamVersion is not a version string: '$version'"
        }
        check(Regex("""^[0-9a-f]{40}$""").matches(commit)) {
            "frontend.lock.json upstreamCommit is not a full lowercase commit: '$commit'"
        }
        val output = generatedFrontendSource.get()
            .file("local/openwebui/connectioncontrols/BundledFrontendVersion.kt").asFile
        output.parentFile.mkdirs()
        output.writeText(
            """
            |// Generated from apps/client/frontend.lock.json by
            |// :generateBundledFrontendVersion. Do not edit by hand: an APK must accept
            |// exactly the frontend it ships, and frontend.lock.json owns that identity.
            |package local.openwebui.connectioncontrols
            |
            |internal object BundledFrontendVersion {
            |    const val UPSTREAM_VERSION = "$version"
            |    const val UPSTREAM_COMMIT = "$commit"
            |}
            |
            """.trimMargin()
        )
    }
}

android {
    namespace = "local.openwebui.connectioncontrols"
    compileSdk = 36

    // SvelteKit serves its immutable chunks from /_app. AAPT otherwise drops
    // every directory beginning with an underscore from the APK.
    androidResources {
        // Keep AAPT's developer-file cleanup without its "<dir>_*" rule.
        // The "!" prefix suppresses warnings; it does not make a pattern inclusive.
        ignoreAssetsPatterns.clear()
        ignoreAssetsPatterns.add("!.svn:!.git:!.ds_store:!*.scc:.*:!CVS:!thumbs.db:!picasa.ini:!*~")
    }

    defaultConfig {
        minSdk = 29
        consumerProguardFiles("consumer-rules.pro")
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_1_8
        targetCompatibility = JavaVersion.VERSION_1_8
    }
}

kotlin {
    compilerOptions {
        jvmTarget = JvmTarget.JVM_1_8
    }

    // Source of BundledFrontendVersion.kt. Registered through the Kotlin
    // extension because AGP 8's legacy android.sourceSets accessor casts its own
    // decorated sets to com.android.build.gradle.api.AndroidLibrarySourceSet,
    // a type they no longer implement -- using it fails the APK build outright.
    sourceSets.getByName("main").kotlin.srcDir(generatedFrontendSource)
}

// KotlinCompilationTask is the stable marker every Kotlin compile task
// implements, unlike the version-specific concrete task classes.
tasks.withType<KotlinCompilationTask<*>>().configureEach {
    dependsOn(generateBundledFrontendVersion)
}

// BundledFrontendVersionTest asserts the generated constant still equals the
// lock on disk, so a hand-edited or stale generated file fails the build.
tasks.withType<Test>().configureEach {
    systemProperty("bundledFrontendLock", frontendLock.absolutePath)
}

dependencies {
    implementation("androidx.core:core-ktx:1.16.0")
    implementation("androidx.activity:activity-ktx:1.9.3")
    implementation("androidx.appcompat:appcompat:1.7.0")
    implementation(project(":tauri-android"))
    testImplementation("junit:junit:4.13.2")
    testImplementation("org.json:json:20240303")
}
