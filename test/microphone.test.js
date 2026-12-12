import test from 'node:test';
import assert from 'node:assert/strict';
import { recorderType } from '../public/voiceprints.js';

test('a recording is made as Opus in WebM where the browser can, else as MP4', () => {
  assert.equal(recorderType(() => true), 'audio/webm;codecs=opus');
  assert.equal(recorderType((type) => type === 'audio/mp4'), 'audio/mp4'); // Safari on an iPhone
  assert.equal(recorderType(() => false), ''); // the browser's own choice
});
