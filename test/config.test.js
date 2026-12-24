import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeConfig, normalizeUrl } from '../src/config.js';

test('addresses: bare IP, port, host name, web interface page, full URL; credentials refused', () => {
  assert.equal(normalizeUrl('192.0.2.50'), 'http://192.0.2.50');
  assert.equal(normalizeUrl(' 192.0.2.50:8080/ '), 'http://192.0.2.50:8080');
  assert.equal(normalizeUrl('duet.local'), 'http://duet.local');
  assert.equal(normalizeUrl('http://192.0.2.50/#/Job/Status'), 'http://192.0.2.50');
  assert.equal(normalizeUrl('https://example.org/duet/'), 'https://example.org/duet');
  assert.equal(normalizeUrl('http://user:secret@192.0.2.50'), null);
  assert.equal(normalizeUrl('ftp://192.0.2.50'), null);
  assert.equal(normalizeUrl(''), null);
  assert.equal(normalizeUrl(42), null);
});

test('slots: empty ones skipped, invalid ones reported, commands off by default', () => {
  const config = normalizeConfig({
    url_1: '192.0.2.50',
    password_1: ' pw ',
    url_2: 'ftp://x',
    url_3: '192.0.2.52',
    language: 'de',
  });
  assert.deepEqual(config.printers, [
    { slot: 1, url: 'http://192.0.2.50', password: ' pw ' },
    { slot: 3, url: 'http://192.0.2.52', password: '' },
  ]);
  assert.deepEqual(config.invalidSlots, [2]);
  assert.equal(config.language, 'de');
  assert.equal(config.allowControl, false);
  assert.equal(normalizeConfig({ allow_control: true }).allowControl, true);
  assert.equal(normalizeConfig({ allow_control: 'true' }).allowControl, true);
  assert.equal(normalizeConfig({ allow_control: 1 }).allowControl, false);
  assert.equal(normalizeConfig({ language: 'it' }).language, 'fr');
  assert.deepEqual(normalizeConfig(null).printers, []);
});
