import assert from 'node:assert/strict';
import test from 'node:test';
import { getSafeMediaUrl } from './mediaUrlUtil.js';

test('allows HTTPS Cloudinary media URLs', () => {
    assert.equal(
        getSafeMediaUrl('https://res.cloudinary.com/test/image/upload/example.png'),
        'https://res.cloudinary.com/test/image/upload/example.png',
    );
});

test('allows HTTP localhost media only in development mode', () => {
    assert.equal(
        getSafeMediaUrl('http://localhost:3301/media/listening.mp3', { allowLocalHttp: true }),
        'http://localhost:3301/media/listening.mp3',
    );
    assert.equal(
        getSafeMediaUrl('http://localhost:3301/media/listening.mp3'),
        null,
    );
});

test('rejects javascript, data, credentials, and other origins', () => {
    assert.equal(getSafeMediaUrl('javascript:alert(1)'), null);
    assert.equal(getSafeMediaUrl('data:image/png;base64,AAAA'), null);
    assert.equal(getSafeMediaUrl('https://example.com/media.jpg'), null);
    assert.equal(getSafeMediaUrl('https://user:pass@res.cloudinary.com/test/image.png'), null);
});
