package local.openwebui.connectioncontrols

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * CI gate: the identity compiled into the APK must equal frontend.lock.json.
 *
 * The build generates [BundledFrontendVersion] from the lock, so these assertions
 * fail as soon as the generated file is stale, hand-edited, or wired to the wrong
 * lock. That is the failure mode that shipped v0.2.76-v0.2.81: Kotlin demanded
 * frontend 0.12.2 while the APK carried 0.13.5, so every connection died before
 * the first navigation and the UI could only say "connection failed".
 */
class BundledFrontendVersionTest {
    private fun lockFile(): File {
        System.getProperty("bundledFrontendLock")?.let { return File(it) }
        // Direct IDE test runs do not get the Gradle system property.
        var directory: File? = File(System.getProperty("user.dir") ?: ".").absoluteFile
        var depth = 0
        while (depth < 8) {
            val current = directory ?: break
            val candidate = File(current, "frontend.lock.json")
            if (candidate.isFile) return candidate
            directory = current.parentFile
            depth++
        }
        error("Could not locate apps/client/frontend.lock.json (expected -DbundledFrontendLock)")
    }

    @Test fun generatedConstantEqualsTheCheckedInLock() {
        val lock = JSONObject(lockFile().readText())
        assertEquals(lock.getString("upstreamVersion"), BundledFrontendVersion.UPSTREAM_VERSION)
        assertEquals(lock.getString("upstreamCommit"), BundledFrontendVersion.UPSTREAM_COMMIT)
    }

    @Test fun generatedIdentityIsAUsableManifestVersionAndCommit() {
        assertTrue(
            BundledFrontendVersion.UPSTREAM_VERSION,
            Regex("""^\d+\.\d+\.\d+""").containsMatchIn(BundledFrontendVersion.UPSTREAM_VERSION),
        )
        assertTrue(
            BundledFrontendVersion.UPSTREAM_COMMIT,
            Regex("""^[0-9a-f]{40}$""").matches(BundledFrontendVersion.UPSTREAM_COMMIT),
        )
    }
}
