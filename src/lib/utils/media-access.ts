export type MicrophoneIssue = 'insecure' | 'denied' | 'not-found' | 'unavailable';

/**
 * LAN deployments over plain HTTP expose no `navigator.mediaDevices`, so
 * microphone capture is impossible until the page is served over HTTPS. Check
 * that before calling getUserMedia so it is not misreported as a denied
 * permission.
 */
export function microphoneAccessIssue(): 'insecure' | null {
	if (typeof window !== 'undefined' && window.isSecureContext === false) return 'insecure';
	if (typeof navigator === 'undefined' || typeof navigator.mediaDevices?.getUserMedia !== 'function')
		return 'insecure';
	return null;
}

export function microphoneErrorKind(error: unknown): Exclude<MicrophoneIssue, 'insecure'> {
	const name =
		typeof error === 'object' && error !== null && 'name' in error
			? String((error as { name?: unknown }).name ?? '')
			: '';
	if (
		name === 'NotAllowedError' ||
		name === 'PermissionDeniedError' ||
		name === 'SecurityError'
	)
		return 'denied';
	if (name === 'NotFoundError' || name === 'DevicesNotFoundError') return 'not-found';
	return 'unavailable';
}

export function microphoneErrorKey(issue: MicrophoneIssue): string {
	if (issue === 'insecure')
		return 'Voice recording requires HTTPS. Upload an audio file instead.';
	if (issue === 'denied')
		return 'Microphone permission was denied. Allow microphone access or upload an audio file instead.';
	if (issue === 'not-found') return 'No microphone was found. Upload an audio file instead.';
	return 'Microphone is unavailable. Upload an audio file instead.';
}

/** Probe microphone permission with an explicit message for each failure. */
export async function probeMicrophoneAccess(): Promise<'ok' | MicrophoneIssue> {
	const issue = microphoneAccessIssue();
	if (issue) return issue;
	try {
		const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
		stream?.getTracks?.().forEach((track) => track.stop());
		return 'ok';
	} catch (error) {
		return microphoneErrorKind(error);
	}
}
