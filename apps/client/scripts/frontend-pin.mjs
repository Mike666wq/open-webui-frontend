// The single deliberate pin for the official frontend this client ships.
//
// frontend.lock.json records the bundle that actually goes into the APK; these
// constants are the human decision that the bundle is the right upstream. The
// Android gates used to keep their own copy of the version and drifted, so every
// check now reads this module and scripts/frontend-pin.test.mjs fails when it
// disagrees with frontend.lock.json.
export const frontendRepository = 'Mike666wq/open-webui-frontend';
export const expectedUpstreamVersion = '0.13.5';
export const expectedUpstreamCommit = '926f826eaef6179c092a936eede6c7363e425975';
