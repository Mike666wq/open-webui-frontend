import org.gradle.api.tasks.testing.Test
import org.jetbrains.kotlin.gradle.dsl.JvmTarget
import org.jetbrains.kotlin.gradle.tasks.KotlinCompile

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
        @Suppress("UNCHECKED_CAST")
        val lock = groovy.json.JsonSlurper().parseText(frontendLock.readText()) as Map<String, Any?>
        val version = (lock["upstreamVersion"] as? String)?.trim().orEmpty()
        val commit = (lock["upstreamCommit"] as? String)?.trim().orEmpty()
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

    sourceSets.getByName("main").java.srcDir(generatedFrontendSource.get().asFile)

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_1_8
        targetCompatibility = JavaVersion.VERSION_1_8
    }
}

kotlin {
    compilerOptions {
        jvmTarget = JvmTarget.JVM_1_8
    }
}

tasks.withType<KotlinCompile>().configureEach {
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
