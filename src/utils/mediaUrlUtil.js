export const getSafeMediaUrl = (value, { allowLocalHttp = false } = {}) => {
    if (typeof value !== 'string' || !value.trim()) return null;

    try {
        const url = new URL(value);
        if (url.username || url.password) return null;
        if (url.hostname === 'res.cloudinary.com') {
            return url.protocol === 'https:' ? url.href : null;
        }
        if (
            allowLocalHttp &&
            url.protocol === 'http:' &&
            (url.hostname === 'localhost' || url.hostname === '127.0.0.1')
        ) {
            return url.href;
        }
        return null;
    } catch {
        return null;
    }
};
