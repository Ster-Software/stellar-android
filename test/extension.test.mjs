import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import i18n from '../i18n.js';

const DIR = path.resolve(import.meta.dirname, '..');

test('the Android extension: its manifest, views and every text in both languages', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(DIR, 'manifest.json'), 'utf8'));
  assert.equal(`${manifest.publisher}.${manifest.name}`, 'ster-software.android');
  for (const file of ['icon.jsx', 'icon.png', 'sidebar/index.jsx', 'panels/emulator/index.jsx', 'main.mjs', 'mcp.mjs']) {
    assert.ok(fs.existsSync(path.join(DIR, file)), file);
  }
  const used = new Set();
  const files = ['main.mjs', 'sidebar/index.jsx', 'sidebar/Build.jsx', 'sidebar/Emulator.jsx', 'sidebar/NewEmulator.jsx', 'sidebar/Devices.jsx', 'panels/emulator/index.jsx', 'panels/emulator/Overlay.jsx', 'panels/emulator/Logcat.jsx'];
  for (const file of files) {
    for (const m of fs.readFileSync(path.join(DIR, file), 'utf8').matchAll(/\bt\('([\w.-]+)'/g)) used.add(m[1]);
  }
  // Keys made from a value: the boot phases, what is missing, the button labels.
  for (const phase of ['creating', 'starting', 'booting']) used.add(`emu.phase.${phase}`);
  for (const what of ['sdk', 'emulator', 'cmdline-tools', 'image']) { used.add(`emu.missing.${what}.title`); used.add(`emu.missing.${what}.text`); }
  for (const c of ['phone', 'tablet', 'wear', 'desktop', 'tv', 'automotive', 'legacy']) used.add(`wizard.category.${c}`);
  for (const step of ['hardware', 'image', 'name']) used.add(`wizard.${step}`);
  for (const key of ['emu.back', 'emu.home', 'emu.overview', 'emu.power', 'emu.starting', 'emu.stopping']) used.add(key);
  for (const ref of JSON.stringify(manifest).matchAll(/%([\w.]+)%/g)) used.add(ref[1]);
  const has = (lang, key) => key.split('.').reduce((node, part) => node?.[part], i18n[lang]) !== undefined;
  for (const key of used) for (const lang of ['nl', 'en']) assert.ok(has(lang, key), `${lang}.${key} ontbreekt in i18n.js`);
  const keys = (node, at = '') => Object.entries(node).flatMap(([k, v]) => (typeof v === 'object' ? keys(v, `${at}${k}.`) : [`${at}${k}`])).sort();
  assert.deepEqual(keys(i18n.en), keys(i18n.nl));
});
