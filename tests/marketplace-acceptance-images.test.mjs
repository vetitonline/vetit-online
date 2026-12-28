// Offline, no hosted upload or publication claims.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { sellerImageExtension } from '../src/lib/seller/validation.js';
const root = new URL('../supabase/test-project/fixtures/', import.meta.url);
const fixtures = JSON.parse(readFileSync(new URL('marketplace-acceptance-20261228.json', root), 'utf8'));
const images = JSON.parse(readFileSync(new URL('images/manifest.json', root), 'utf8'));
test('every fictional product has a distinct bounded upload-ready PNG matching the asset manifest', () => {
  assert.equal(sellerImageExtension('image/png'), 'png');
  assert.deepEqual(images.map(x => x.file), fixtures.products.map(x => x.photo.file));
  assert.equal(new Set(images.map(x => x.sha256)).size, images.length);
  for (const image of images) {
    const bytes = readFileSync(new URL('images/' + image.file, root));
    assert.equal(bytes.length, image.bytes);
    assert.ok(bytes.length < 3 * 1024 * 1024);
    assert.deepEqual([...bytes.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
    assert.equal(bytes.subarray(12, 16).toString(), 'IHDR');
    assert.equal(bytes.readUInt32BE(16), image.width);
    assert.equal(bytes.readUInt32BE(20), image.height);
    assert.equal(bytes.subarray(-8, -4).toString(), 'IEND');
    assert.equal(createHash('sha256').update(bytes).digest('hex'), image.sha256);
    assert.match(image.source, /AI-generated fictional/);
  }
});
