const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const { resolveVehicleImageKey } = require('../utils/vehicleImageMatcher');

const VEHICLE_IMAGES_TS = path.join(__dirname, '..', 'utils', 'vehicleImages.ts');
const VEHICLES_ASSET_DIR = path.join(__dirname, '..', 'assets', 'images', 'vehicles');

test('Every require() target in utils/vehicleImages.ts exists cleanly on disk and keys parse', () => {
  const src = fs.readFileSync(VEHICLE_IMAGES_TS, 'utf8');
  const entryRegex = /'([a-z0-9_]+)':\s*require\('([^']+)'\)/g;
  const parsedKeys = new Set();
  let match;
  while ((match = entryRegex.exec(src)) !== null) {
    const [, key, relPath] = match;
    parsedKeys.add(key);
    const abs = path.resolve(path.dirname(VEHICLE_IMAGES_TS), relPath);
    assert.ok(fs.existsSync(abs), `Missing asset file for key "${key}": ${abs}`);
    assert.ok(fs.statSync(abs).size > 4000, `Asset file unexpectedly small for "${key}": ${abs}`);
  }
  assert.ok(parsedKeys.size >= 45, `Expected full vehicleImages map, got ${parsedKeys.size} keys`);
});

test('Zero duplicate fake stock images remain inside assets/images/vehicles', () => {
  const files = fs.readdirSync(VEHICLES_ASSET_DIR).filter((f) => /\.(jpe?g|png|webp)$/i.test(f));
  const seen = new Map();
  for (const f of files) {
    const buf = fs.readFileSync(path.join(VEHICLES_ASSET_DIR, f));
    const md5 = crypto.createHash('md5').update(buf).digest('hex');
    assert.ok(!seen.has(md5), `Duplicate stock file hash: ${f} duplicates ${seen.get(md5)}`);
    seen.set(md5, f);
  }
  assert.ok(files.length >= 48, `Expected >=48 unique stock files, got ${files.length}`);
});

test('All 20 live missing-image fleet vehicles resolve to accurate model and color stock keys', () => {
  const cases = [
    ['Pleasure Red', true, { color: 'Red', vehicleType: 'SUV' }, 'pleasure'],
    ['Nexon Diesel', false, { color: 'Red', model: 'TATA NEXON FRLSP + S DMT' }, 'nexon'],
    ['NTorq 125 Black', true, { color: 'Black', model: 'Ntorq', variant: '125' }, 'ntorq'],
    ['Activa Smart Pearl blue', true, { color: 'Blue', vehicleType: 'Scooter' }, 'activa_6g'],
    ['Ntorq Black panther', true, { color: 'Black', variant: 'Black Panther' }, 'ntorq'],
    ['Ntorq Grey', true, { color: 'Silver', model: 'Ntorq' }, 'ntorq_grey'],
    ['Yamaha Fascino', true, { color: 'Blue', model: 'Fascino' }, 'yamaha_fascino'],
    ['Alto K10 white', false, { color: '', model: 'K10' }, 'alto_k10'],
    ['NTorq Red', true, { color: 'Red', vehicleType: 'Scooter' }, 'ntorq_red'],
    ['NTorq Blue', true, { color: 'Blue', vehicleType: 'Scooter' }, 'ntorq_blue'],
    ['Triber White', false, { color: 'White', model: 'Triber' }, 'triber'],
    ['Ntorq 125 Race Edition', true, { color: 'Black', variant: 'Race Edition' }, 'ntorq'],
    ['Jupiter Blue', true, { color: 'Blue', vehicleType: 'Scooter' }, 'jupiter_blue'],
    ['Jupiter Red', true, { color: 'Red', vehicleType: 'Scooter' }, 'jupiter_red'],
    ['Brezza silver', false, { color: 'Silver' }, 'brezza'],
    ['Xpulse 200 4V', true, { color: '', vehicleType: 'Geared' }, 'xpulse_200'],
    ['Scorpio White', false, { color: 'White', model: 'Scorpio' }, 'scorpio'],
    ['NTorq 150', true, { color: 'White', model: 'Ntorq', variant: '150' }, 'ntorq_white'],
    ['Santro White', false, { color: 'White', model: 'Santro' }, 'santro'],
    ['Scorpio Black', false, { color: 'Black', model: 'Scorpio' }, 'scorpio'],
  ];

  for (const [name, isBike, meta, expected] of cases) {
    assert.strictEqual(
      resolveVehicleImageKey(name, isBike, meta),
      expected,
      `Mismatch for "${name}"`
    );
  }
});

test('Variant aliases, 1-arg booking names, and category defaults resolve cleanly', () => {
  assert.strictEqual(resolveVehicleImageKey('Hunter Rebel Blue', true, { color: 'Blue' }), 'hunter_blue');
  assert.strictEqual(resolveVehicleImageKey('Scram411', true), 'scram_411');
  assert.strictEqual(resolveVehicleImageKey('Xoom red 8422', true), 'xoom');
  assert.strictEqual(resolveVehicleImageKey('Avenis Blue', true), 'avenis');
  assert.strictEqual(resolveVehicleImageKey('Wagon R LXI', false), 'wagonr');
  assert.strictEqual(resolveVehicleImageKey('XUV 300 W8', false), 'xuv300');
  assert.strictEqual(resolveVehicleImageKey('I10 white 1701', false), 'grand_i10');
  assert.strictEqual(resolveVehicleImageKey('Access 125', true), 'activa_6g');
  assert.strictEqual(resolveVehicleImageKey('NTorq 125 Red'), 'ntorq_red');
  assert.strictEqual(resolveVehicleImageKey('Activa 6g'), 'activa_6g');
  assert.strictEqual(resolveVehicleImageKey('Unknown Scooter Model', true, { vehicleType: 'Scooter' }), 'activa_6g');
  assert.strictEqual(resolveVehicleImageKey('Unknown MUV Model', false, { category: 'MUV' }), 'ertiga');
});
