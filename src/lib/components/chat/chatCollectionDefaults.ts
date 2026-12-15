// A minimal backend omits optional collections such as tools, functions and skills.
// Callers treat a failed load as an empty list so chat setup can still finish.
export const loadChatCollection = async <T>(
	loader: (token: string) => Promise<T>,
	token: string
): Promise<T | any[]> => {
	try {
		return (await loader(token)) ?? [];
	} catch (error) {
		console.error('Unable to load chat collection:', error);
		return [];
	}
};
