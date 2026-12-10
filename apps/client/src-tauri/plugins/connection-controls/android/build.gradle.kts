import org.gradle.api.DefaultTask
import org.gradle.api.file.DirectoryProperty
import org.gradle.api.file.RegularFileProperty
import org.gradle.api.tasks.InputFile
import org.gradle.api.tasks.OutputDirectory
import org.gradle.api.tasks.PathSensitive
import org.gradle.api.tasks.PathSensitivity
import org.gradle.api.tasks.TaskAction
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
//
// A task class rather than a doLast closure: the release build runs with the
// configuration cache, which refuses to store task actions that capture the
// build script object.
abstract class GenerateBundledFrontendVersion : DefaultTask() {
    @get:InputFile
    @get:PathSensitive(PathSensitivity.RELATIVE)
    abstract val frontendLock: RegularFileProperty

    @get:OutputDirectory
    abstract val generatedSourceDir: DirectoryProperty

    @TaskAction
    fun generate() {
        val lockFile = frontendLock.get().asFile
        // Read the two fields directly: the lock is a flat JSON object this repo
        // writes itself, and a JSON parser would only widen the classpath.
        val lockText = lockFile.readText()
        fun lockField(name: String): String =
            Regex("\"$name\"\\s*:\\s*\"([^\"]*)\"").find(lockText)?.groupValues?.get(1)?.trim().orEmpty()
        val version = lockField("upstreamVersion")
        val commit = lockField("upstreamCommit")
        check(Regex("""^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$""").matches(version)) {
            "${lockFile.path}: upstreamVersion is not a version string: '$version'"
        }
        check(Regex("""^[0-9a-f]{40}$""").matches(commit)) {
            "${lockFile.path}: upstreamCommit is not a full lowercase commit: '$commit'"
        }
        val output = generatedSourceDir.get()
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

val frontendLockFile = file("../../../../frontend.lock.json")
val generatedFrontendSource = layout.buildDirectory.dir("generated/bundled-frontend")

val generateBundledFrontendVersion = tasks.register<GenerateBundledFrontendVersion>(
    "generateBundledFrontendVersion"
) {
    description = "Generate BundledFrontendVersion.kt from apps/client/frontend.lock.json"
    group = "build"
    frontendLock.set(frontendLockFile)
    generatedSourceDir.set(generatedFrontendSource)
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
    systemProperty("bundledFrontendLock", frontendLockFile.absolutePath)
}

dependencies {
    implementation("androidx.core:core-ktx:1.16.0")
    implementation("androidx.activity:activity-ktx:1.9.3")
    implementation("androidx.appcompat:appcompat:1.7.0")
    implementation(project(":tauri-android"))
    testImplementation("junit:junit:4.13.2")
    testImplementation("org.json:json:20240303")
}
