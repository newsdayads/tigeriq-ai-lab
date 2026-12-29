import test from 'node:test';
import assert from 'node:assert';
import { validateArticle, moderateImage } from './editorial-v2.mjs';

test('validateArticle should return true for valid sample article', async () => {
  const sampleArticle = { title: 'Test Article', content: 'AI news content' };
  const result = await validateArticle(sampleArticle);
  assert.strictEqual(result, true);
});

test('moderateImage should return true for valid sample image', async () => {
  const sampleImage = { url: 'https://example.com/image.jpg' };
  const result = await moderateImage(sampleImage);
  assert.strictEqual(result, true);
});
