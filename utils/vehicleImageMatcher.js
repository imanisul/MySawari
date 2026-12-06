const bikeModels = require('../constants/bikeModels.json');

const SCOOTER_KEYWORDS = Array.isArray(bikeModels?.scooters) ? bikeModels.scooters : [];
const GEARED_KEYWORDS = Array.isArray(bikeModels?.geared) ? bikeModels.geared : [];

function normalizeText(value) {
  return String(value || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function inferColorBucket(primaryColor, textFallback) {
  const pick = (src) => {
    if (!src) return '';
    if (/\b(red|crimson|maroon)\b/.test(src)) return 'red';
    if (/\b(blue|cyan|navy|rebel)\b/.test(src)) return 'blue';
    if (/\b(grey|gray|silver|titanium|graphite)\b/.test(src)) return 'grey';
    if (/\b(white|pearl)\b/.test(src)) return 'white';
    if (/\b(black|panther|dark)\b/.test(src)) return 'black';
    return '';
  };
  return pick(primaryColor) || pick(textFallback);
}

function isScooterText(text, meta) {
  const vType = normalizeText(meta?.vehicleType);
  if (vType === 'scooter' || vType === 'scooty' || vType === 'moped') return true;
  if (!text) return false;
  return SCOOTER_KEYWORDS.some((kw) => kw && text.includes(String(kw).toLowerCase()));
}

function isTwoWheelerText(text, meta) {
  if (isScooterText(text, meta)) return true;
  const cat = normalizeText(meta?.category);
  const vType = normalizeText(meta?.vehicleType);
  if (cat === 'bike' || vType === 'geared' || vType === 'bike') return true;
  if (!text) return false;
  return GEARED_KEYWORDS.some((kw) => kw && text.includes(String(kw).toLowerCase()));
}

/**
 * Resolves the canonical key inside `vehicleImages` for any MySawari bike, scooter, or car.
 * Keeps backward compatibility with `(vehicleName, isBike)` while supporting color, model,
 * variant, and category metadata.
 */
function resolveVehicleImageKey(vehicleName, isBike, meta) {
  const text = normalizeText([vehicleName, meta?.model, meta?.variant].filter(Boolean).join(' '));
  const compact = text.replace(/\s+/g, '');
  const primaryColor = normalizeText(meta?.color);
  const color = inferColorBucket(primaryColor, text);
  const twoWheeler = typeof isBike === 'boolean' ? isBike : isTwoWheelerText(text, meta);

  // Two-wheelers (specific models + color variants)
  if (text.includes('ntorq')) {
    if (color === 'red') return 'ntorq_red';
    if (color === 'blue') return 'ntorq_blue';
    if (color === 'grey') return 'ntorq_grey';
    if (color === 'white') return 'ntorq_white';
    return 'ntorq';
  }
  if (text.includes('jupiter')) {
    return color === 'red' ? 'jupiter_red' : 'jupiter_blue';
  }
  if (text.includes('activa')) return 'activa_6g';
  if (text.includes('pleasure')) return 'pleasure';
  if (text.includes('fascino')) return 'yamaha_fascino';
  if (text.includes('xoom')) return 'xoom';
  if (text.includes('avenis')) return 'avenis';
  if (text.includes('xpulse')) return 'xpulse_200';
  if (text.includes('hunter')) {
    return color === 'blue' ? 'hunter_blue' : 'hunter_350';
  }
  if (text.includes('scram')) return 'scram_411';
  if (text.includes('jawa') || text.includes('yezdi')) return 'jawa';

  if (twoWheeler) {
    return isScooterText(text, meta) ? 'activa_6g' : 'hunter_350';
  }

  // Cars (compound / variant tokens checked before generic tokens)
  if (compact.includes('altok10') || (/\balto\b/.test(text) && /\bk10\b/.test(text))) return 'alto_k10';
  if (compact.includes('alto800') || (/\balto\b/.test(text) && /\b800\b/.test(text))) return 'alto_800';
  if (/\balto\b/.test(text)) return 'alto_k10';
  if (compact.includes('wagonr')) return 'wagonr';
  if (compact.includes('grandi10') || /\bi10\b/.test(text)) return 'grand_i10';
  if (/\bi20\b/.test(text) || compact.includes('i20')) return 'i20';
  if (compact.includes('xuv300')) return 'xuv300';
  if (text.includes('innova')) return 'innova_hycross';
  if (text.includes('nexon')) return 'nexon';
  if (text.includes('curvv')) return 'curvv';
  if (text.includes('scorpio')) return 'scorpio';
  if (text.includes('creta')) return 'creta';
  if (text.includes('seltos')) return 'seltos';
  if (text.includes('brezza')) return 'brezza';
  if (text.includes('baleno')) return 'baleno';
  if (text.includes('bolero')) return 'bolero';
  if (text.includes('ertiga')) return 'ertiga';
  if (text.includes('exter')) return 'exter';
  if (text.includes('fronx')) return 'fronx';
  if (text.includes('taisor')) return 'taisor';
  if (text.includes('glanza')) return 'glanza';
  if (text.includes('ignis')) return 'ignis';
  if (text.includes('celerio')) return 'celerio';
  if (text.includes('ciaz')) return 'ciaz';
  if (text.includes('amaze')) return 'amaze';
  if (text.includes('aura')) return 'aura';
  if (text.includes('dzire')) return 'dzire';
  if (text.includes('altroz')) return 'altroz';
  if (text.includes('tiago')) return 'tiago';
  if (text.includes('tigor')) return 'tigor';
  if (text.includes('punch')) return 'punch';
  if (text.includes('venue')) return 'venue';
  if (text.includes('magnite')) return 'magnite';
  if (text.includes('rumion')) return 'rumion';
  if (text.includes('swift')) return 'swift';
  if (text.includes('triber')) return 'triber';
  if (text.includes('santro')) return 'santro';

  // Category-aware car fallback
  const body = normalizeText(meta?.category || meta?.vehicleType);
  if (body.includes('muv') || body.includes('mpv')) return 'ertiga';
  if (body.includes('sedan')) return 'amaze';
  if (body.includes('suv') || body.includes('off road') || body.includes('luxury')) return 'creta';
  return 'swift';
}

module.exports = {
  resolveVehicleImageKey,
};
