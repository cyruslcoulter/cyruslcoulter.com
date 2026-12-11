export const defaultSearchAppearance = {
    title: 'Cyrus L Coulter',
    description: 'Personal website of Cyrus L Coulter. See my PC build and find links to connect with me.',
};

export function normalizeSearchAppearance(settings) {
    if (!settings || typeof settings.title !== 'string' || typeof settings.description !== 'string') return null;
    const title = settings.title.trim();
    const description = settings.description.trim();
    if (!title || title.length > 100 || description.length > 240) return null;
    return {
        title: title.replace(/\s+/g, ' '),
        description: description.replace(/\s+/g, ' '),
    };
}
