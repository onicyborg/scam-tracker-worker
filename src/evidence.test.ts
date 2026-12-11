import assert from 'node:assert/strict';
import { test } from 'node:test';
import sharp from 'sharp';
import { magicType, redactImage, safeDerivative } from './evidence';

test('image derivatives strip source metadata and permanently replace selected pixels', async () => {
  const source = await sharp({ create: { width: 8, height: 8, channels: 3, background: '#ff0000' } })
    .withExif({ IFD0: { Copyright: 'private fixture' } }).png().toBuffer();
  assert.equal(magicType(source), 'image/png');
  assert((await sharp(source).metadata()).exif);
  const derivative = await safeDerivative(source);
  assert.equal((await sharp(derivative).metadata()).exif, undefined);
  assert.equal(await redactImage(derivative, [{ left:7, top:7, width:2, height:2 }]), undefined);
  const rendered = await redactImage(derivative, [{ left:0, top:0, width:4, height:4 }]);
  assert(rendered);
  const pixels = await sharp(rendered).removeAlpha().raw().toBuffer();
  assert.deepEqual([...pixels.subarray(0, 3)], [0, 0, 0]);
  assert.deepEqual([...pixels.subarray(12, 15)], [255, 0, 0]);
  assert.equal((await sharp(rendered).metadata()).exif, undefined);
});

test('PDF has a private source and rejects missing trailer', () => {
  assert.equal(magicType(Buffer.from('%PDF-1.4\nfixture\n%%EOF\n')), 'application/pdf');
  assert.equal(magicType(Buffer.from('%PDF-1.4\nfixture')), undefined);
});
