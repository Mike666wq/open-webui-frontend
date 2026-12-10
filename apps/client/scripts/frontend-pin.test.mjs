import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import {
  expectedUpstreamCommit,
  expectedUpstreamVersion,
  frontendRepository,
} from './frontend-pin.mjs';

const read = (relative) => readFile(fileURLToPath(new URL(relative, import.meta.url)), 'utf8');

const policy = '../src-tauri/plugins/connection-controls/android/src/main/java/local/openwebui/connectioncontrols/BundledFrontendPolicy.kt';
const gradle = '../src-tauri/plugins/connection-controls/android/build.gradle.kts';

test('the pinned frontend identity matches the checked-in lock', async () => {
  const lock = JSON.parse(await read('../frontend.lock.json'));
  assert.equal(lock.sourceRepository, frontendRepository);
  assert.equal(
    lock.upstreamVersion,
    expectedUpstreamVersion,
    'frontend.lock.json and scripts/frontend-pin.mjs disagree: bump the pin and the lock together',
  );
  assert.equal(
    lock.upstreamCommit,
    expectedUpstreamCommit,
    'frontend.lock.json and scripts/frontend-pin.mjs disagree: bump the pin and the lock together',
  );
  assert.equal(
    JSON.parse(await read('../../../frontend.upstream.json')).upstreamVersion,
    expectedUpstreamVersion,
    'frontend.upstream.json and the client pin disagree on the upstream frontend version',
  );
});

test('the Android gate compares against the generated constant, never a literal', async () => {
  const source = await read(policy);
  assert.match(
    source,
    /upstreamVersion != BundledFrontendVersion\.UPSTREAM_VERSION/,
    'BundledFrontendPolicy.kt must compare the manifest version with BundledFrontendVersion.UPSTREAM_VERSION',
  );
  assert.doesNotMatch(
    source,
    /require\(upstreamVersion == "/,
    'a hardcoded upstream version literal is how v0.2.76-v0.2.81 shipped an APK that rejected its own bundled frontend',
  );
});

test('the Android build generates that constant from frontend.lock.json', async () => {
  const source = await read(gradle);
  assert.match(source, /frontend\.lock\.json/, 'build.gradle.kts must read apps/client/frontend.lock.json');
  assert.match(source, /generateBundledFrontendVersion/, 'build.gradle.kts must keep the generator task wired in');
  assert.match(source, /BundledFrontendVersion\.kt/, 'build.gradle.kts must generate BundledFrontendVersion.kt');
});

test('the generated source reaches Kotlin without the AGP legacy source-set API', async () => {
  const source = await read(gradle);
  assert.match(
    source,
    /sourceSets\.getByName\("main"\)\.kotlin\.srcDir\(generatedFrontendSource\)/,
    'the generated directory must be registered on the Kotlin main source set',
  );
  // AGP 8 casts its decorated android source sets to a legacy type they no
  // longer implement, so `android { sourceSets.getByName("main").java.srcDir() }`
  // throws at configuration time and fails the APK build.
  assert.doesNotMatch(
    source,
    /sourceSets\.getByName\("main"\)\.java\.srcDir\(/,
    'android.sourceSets[*].java.srcDir() crashes AGP 8: use the Kotlin source set instead',
  );
});
