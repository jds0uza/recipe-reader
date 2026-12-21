/**
 * SousChef Browser UI Controller
 * Integrates the deterministic state machine with browser window.speechSynthesis & SpeechRecognition
 */

// --- Deterministic Recipe Scaler (Browser Implementation) ---
const UNICODE_FRACTIONS = {
  '½': 0.5, '⅓': 1 / 3, '⅔': 2 / 3, '¼': 0.25, '¾': 0.75,
  '⅕': 0.2, '⅖': 0.4, '⅗': 0.6, '⅘': 0.8, '⅙': 1 / 6, '⅚': 5 / 6,
  '⅛': 0.125, '⅜': 0.375, '⅝': 0.625, '⅞': 0.875
};

function cleanText(text) {
  if (!text) return '';
  return text
    .replace(/&#39;|&apos;|&rsquo;|&lsquo;/g, "'")
    .replace(/&quot;|&ldquo;|&rdquo;/g, '"')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .replace(/&ndash;/g, '–')
    .replace(/&mdash;/g, '—')
    .replace(/&deg;/g, '°')
    .replace(/&#(\d+);/g, (_, code) => {
      try { return String.fromCharCode(parseInt(code, 10)); } catch { return _; }
    })
    .replace(/&#x([0-9a-f]+);/gi, (_, code) => {
      try { return String.fromCharCode(parseInt(code, 16)); } catch { return _; }
    })
    .replace(/<[^>]+>/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function formatQuantityFraction(qty) {
  if (qty <= 0) return '0';
  const tolerance = 0.04;
  const whole = Math.floor(qty);
  const remainder = qty - whole;
  const fractionMap = [
    [0.125, '1/8'], [0.25, '1/4'], [0.333, '1/3'], [0.375, '3/8'],
    [0.5, '1/2'], [0.625, '5/8'], [0.667, '2/3'], [0.75, '3/4'],
    [0.875, '7/8'], [1.0, '1']
  ];
  if (remainder < tolerance) return whole === 0 ? '0' : `${whole}`;
  for (const [dec, frac] of fractionMap) {
    if (Math.abs(remainder - dec) <= tolerance) {
      if (frac === '1') return `${whole + 1}`;
      return whole > 0 ? `${whole} ${frac}` : frac;
    }
  }
  return (Math.round(qty * 100) / 100).toString();
}

// Declarative unit definitions: [singular, pluralOverride (null defaults to singular + 's'), aliases]
const UNIT_DEFINITIONS = [
  ['teaspoon', null, ['tsp', 'ts']],
  ['tablespoon', null, ['tbsp', 'tbs', 'tb']],
  ['cup', null, ['c']],
  ['ounce', null, ['oz']],
  ['fluid ounce', null, ['fl oz', 'fl. oz', 'fl oz.']],
  ['pound', null, ['lb', 'lbs']],
  ['gram', null, ['g']],
  ['kilogram', null, ['kg', 'kgs']],
  ['milliliter', null, ['ml']],
  ['liter', null, ['l']],
  ['pint', null, ['pt']],
  ['quart', null, ['qt']],
  ['gallon', null, ['gal']],
  ['pinch', 'pinches', []],
  ['dash', 'dashes', []],
  ['clove', null, []],
  ['slice', null, []],
  ['piece', null, []],
  ['sprig', null, []],
  ['stalk', null, []],
  ['can', null, []],
  ['package', null, ['pkg', 'pkgs']],
  ['bunch', 'bunches', []],
  ['head', null, []],
];

const UNIT_EXPANSIONS = {};

for (const [singular, pluralOverride, aliases] of UNIT_DEFINITIONS) {
  const plural = pluralOverride || `${singular}s`;
  const entry = { singular, plural };
  UNIT_EXPANSIONS[singular] = entry;
  UNIT_EXPANSIONS[plural] = entry;
  for (const alias of aliases) {
    UNIT_EXPANSIONS[alias] = entry;
  }
}

function formatUnitForVoice(unit, quantity) {
  if (!unit) return '';
  const trimmed = unit.trim();
  if (!trimmed) return '';

  const isPlural = quantity !== null && quantity > 1;

  if (trimmed === 'T') {
    return isPlural ? 'tablespoons' : 'tablespoon';
  }
  if (trimmed === 't') {
    return isPlural ? 'teaspoons' : 'teaspoon';
  }

  const cleanUnit = trimmed.toLowerCase().replace(/\.+$/, '');
  const match = UNIT_EXPANSIONS[cleanUnit];
  if (match) {
    return isPlural ? match.plural : match.singular;
  }

  return trimmed;
}

function expandTextForSpeech(text) {
  if (!text) return '';

  let result = text;

  // 1. Expand fractions
  const fractionReplacements = [
    [/\b1\/8\b/g, 'one eighth'],
    [/\b1\/4\b/g, 'one quarter'],
    [/\b1\/3\b/g, 'one third'],
    [/\b3\/8\b/g, 'three eighths'],
    [/\b1\/2\b/g, 'one half'],
    [/\b5\/8\b/g, 'five eighths'],
    [/\b2\/3\b/g, 'two thirds'],
    [/\b3\/4\b/g, 'three quarters'],
    [/\b7\/8\b/g, 'seven eighths'],
    [/½/g, 'one half'],
    [/⅓/g, 'one third'],
    [/⅔/g, 'two thirds'],
    [/¼/g, 'one quarter'],
    [/¾/g, 'three quarters'],
  ];
  for (const [pattern, replacement] of fractionReplacements) {
    result = result.replace(pattern, replacement);
  }

  // 2. Expand common unit abbreviations
  result = result.replace(/\b(1|one half|one quarter|one third|three quarters|one eighth)\s*(?:tsp|ts)\.?\b/gi, '$1 teaspoon');
  result = result.replace(/\b(1|one half|one quarter|one third|three quarters|one eighth)\s*(?:tbsp|tbs|tb)\.?\b/gi, '$1 tablespoon');
  result = result.replace(/\b(1|one half|one quarter|one third|three quarters|one eighth)\s*(?:oz)\.?\b/gi, '$1 ounce');
  result = result.replace(/\b(1|one half|one quarter|one third|three quarters|one eighth)\s*(?:lb)\.?\b/gi, '$1 pound');
  result = result.replace(/\b(1|one half|one quarter|one third|three quarters|one eighth)\s*(?:min|mins)\.?\b/gi, '$1 minute');
  result = result.replace(/\b(1|one half|one quarter|one third|three quarters|one eighth)\s*(?:hr|hrs)\.?\b/gi, '$1 hour');

  result = result.replace(/\b(\d+(?:\.\d+)?)\s*(?:tsp|ts|teaspoons?)\.?\b/gi, (_match, num) => {
    return parseFloat(num) <= 1 ? `${num} teaspoon` : `${num} teaspoons`;
  });
  result = result.replace(/\b(\d+(?:\.\d+)?)\s*(?:tbsp|tbs|tb|tablespoons?)\.?\b/gi, (_match, num) => {
    return parseFloat(num) <= 1 ? `${num} tablespoon` : `${num} tablespoons`;
  });
  result = result.replace(/\b(\d+(?:\.\d+)?)\s*(?:oz|ounces?)\.?\b/gi, (_match, num) => {
    return parseFloat(num) <= 1 ? `${num} ounce` : `${num} ounces`;
  });
  result = result.replace(/\b(\d+(?:\.\d+)?)\s*(?:lbs?|pounds?)\.?\b/gi, (_match, num) => {
    return parseFloat(num) <= 1 ? `${num} pound` : `${num} pounds`;
  });
  result = result.replace(/\b(\d+(?:\.\d+)?)\s*(?:min|mins|minutes?)\.?\b/gi, (_match, num) => {
    return parseFloat(num) <= 1 ? `${num} minute` : `${num} minutes`;
  });
  result = result.replace(/\b(\d+(?:\.\d+)?)\s*(?:hr|hrs|hours?)\.?\b/gi, (_match, num) => {
    return parseFloat(num) <= 1 ? `${num} hour` : `${num} hours`;
  });

  // 3. Expand temperatures for natural TTS (e.g. "350 degrees F (176 C)" -> "350 degrees Fahrenheit (176 Celsius)")
  result = result.replace(/\b(\d+(?:\.\d+)?)\s*°\s*F\b/gi, '$1 degrees Fahrenheit');
  result = result.replace(/\b(\d+(?:\.\d+)?)\s*°\s*C\b/gi, '$1 degrees Celsius');
  result = result.replace(/\b(\d+(?:\.\d+)?)\s*(?:degrees?|deg\.?)\s*F\b/gi, '$1 degrees Fahrenheit');
  result = result.replace(/\b(\d+(?:\.\d+)?)\s*(?:degrees?|deg\.?)\s*C\b/gi, '$1 degrees Celsius');
  result = result.replace(/\b(\d+(?:\.\d+)?)\s*°\b/g, '$1 degrees');
  result = result.replace(/\(\s*(\d+(?:\.\d+)?)\s*C\s*\)/gi, '($1 Celsius)');
  result = result.replace(/\b([3-9]\d|\d{3,})\s*F\b(?!\w)/gi, '$1 Fahrenheit');
  result = result.replace(/\b([5-9]\d|\d{3,})\s*C\b(?!\w)/gi, '$1 Celsius');

  return result;
}

// --- Client-Side Recipe Parser (Enables direct parsing on static GitHub Pages) ---
const COMMON_UNITS = [
  'tablespoon', 'tablespoons', 'tbsp', 'tbs', 'tb',
  'teaspoon', 'teaspoons', 'tsp', 'ts',
  'cup', 'cups', 'c',
  'ounce', 'ounces', 'oz',
  'fluid ounce', 'fluid ounces', 'fl oz',
  'pound', 'pounds', 'lb', 'lbs',
  'gram', 'grams', 'g',
  'kilogram', 'kilograms', 'kg',
  'milliliter', 'milliliters', 'ml',
  'liter', 'liters', 'l',
  'pinch', 'pinches',
  'dash', 'dashes',
  'clove', 'cloves',
  'slice', 'slices',
  'piece', 'pieces',
  'sprig', 'sprigs',
  'stalk', 'stalks',
  'can', 'cans',
  'package', 'packages', 'pkg',
  'bunch', 'bunches',
  'head', 'heads'
];

function parseQuantity(str) {
  if (!str) return null;
  const trimmed = str.trim();
  if (!trimmed) return null;

  if (UNICODE_FRACTIONS[trimmed] !== undefined) {
    return UNICODE_FRACTIONS[trimmed];
  }

  let normalized = trimmed;
  for (const [char, val] of Object.entries(UNICODE_FRACTIONS)) {
    if (normalized.includes(char)) {
      normalized = normalized.replace(new RegExp(char, 'g'), ` ${val}`);
    }
  }

  const parts = normalized.trim().split(/\s+/);
  if (parts.length === 2) {
    const whole = parseFloat(parts[0]);
    const frac = parseQuantity(parts[1]);
    if (!isNaN(whole) && frac !== null) {
      return whole + frac;
    }
  }

  if (trimmed.includes('/')) {
    const [num, denom] = trimmed.split('/').map(s => parseFloat(s.trim()));
    if (!isNaN(num) && !isNaN(denom) && denom !== 0) {
      return num / denom;
    }
  }

  const parsed = parseFloat(trimmed);
  return isNaN(parsed) ? null : parsed;
}

function stripOuterParens(text) {
  let s = text.trim();
  let changed = true;
  while (changed && s.startsWith('(') && s.endsWith(')')) {
    let depth = 0;
    let matchedEnd = false;
    for (let i = 0; i < s.length; i++) {
      if (s[i] === '(') depth++;
      else if (s[i] === ')') {
        depth--;
        if (depth === 0) {
          if (i === s.length - 1) matchedEnd = true;
          break;
        }
      }
    }
    if (matchedEnd) {
      s = s.slice(1, -1).trim();
    } else {
      changed = false;
    }
  }
  return s;
}

function cleanIngredientNotes(notes) {
  if (!notes) return undefined;
  let s = stripOuterParens(notes);
  s = s.replace(/^[,;:\-\s]+/, '').trim();
  s = stripOuterParens(s);
  return s || undefined;
}

function extractTrailingParenthetical(str) {
  const s = str.trim();
  if (!s.endsWith(')')) return null;

  let depth = 0;
  for (let i = s.length - 1; i >= 0; i--) {
    if (s[i] === ')') depth++;
    else if (s[i] === '(') {
      depth--;
      if (depth === 0) {
        let startIdx = i;
        while (startIdx > 0 && (s[startIdx - 1] === '(' || (s[startIdx - 1] === ' ' && startIdx > 1 && s[startIdx - 2] === '('))) {
          startIdx--;
        }
        return {
          name: s.slice(0, startIdx).trim(),
          notes: s.slice(startIdx).trim()
        };
      }
    }
  }
  return null;
}

function parseIngredient(rawText, id = `ing-${Math.random().toString(36).substr(2, 9)}`) {
  const clean = cleanText(rawText);
  if (!clean) {
    return { id, raw: rawText, name: rawText, quantity: null, unit: null };
  }

  const dualMeasureRegex = /^(\d+(?:\.\d+)?|\d+\/\d+|\d+\s+\d+\/\d+)\s*([a-z]+)\s*\/\s*(\d+(?:\.\d+)?|\d+\/\d+|\d+\s+\d+\/\d+)\s*([a-z]+)\s+(.*)/i;
  const dualMatch = clean.match(dualMeasureRegex);

  let quantity = null;
  let unit = null;
  let remaining = clean;

  if (dualMatch) {
    quantity = parseQuantity(dualMatch[1]);
    const unit1 = dualMatch[2].toLowerCase();
    const unit2 = dualMatch[4].toLowerCase();
    unit = `${unit1} / ${dualMatch[3]} ${unit2}`;
    remaining = dualMatch[5].trim();
  } else {
    const rangeRegex = /^((?:\d+\s+)?\d+\/\d+|\d+(?:\.\d+)?|[½⅓⅔¼¾⅕⅖⅗⅘⅙⅚⅛⅜⅝⅞])\s*[-–—]\s*((?:\d+\s+)?\d+\/\d+|\d+(?:\.\d+)?|[½⅓⅔¼¾⅕⅖⅗⅘⅙⅚⅛⅜⅝⅞])\s*/i;
    const rangeMatch = remaining.match(rangeRegex);

    if (rangeMatch) {
      quantity = parseQuantity(rangeMatch[2]);
      remaining = remaining.slice(rangeMatch[0].length).trim();
    } else {
      const qtyRegex = /^((?:\d+\s+)?\d+\/\d+|\d+(?:\.\d+)?|[½⅓⅔¼¾⅕⅖⅗⅘⅙⅚⅛⅜⅝⅞])\s*/i;
      const qtyMatch = remaining.match(qtyRegex);

      if (qtyMatch) {
        quantity = parseQuantity(qtyMatch[1].trim());
        remaining = remaining.slice(qtyMatch[0].length).trim();
      }
    }

    const unitMatch = remaining.match(/^([a-z]+(?:\s+[a-z]+)?)\b/i);
    if (unitMatch) {
      const candidateUnit = unitMatch[1].toLowerCase();
      const matched = COMMON_UNITS.find(u => u === candidateUnit || candidateUnit.startsWith(u + ' '));
      if (matched) {
        unit = matched;
        remaining = remaining.slice(unit.length).trim();
        if (remaining.toLowerCase().startsWith('of ')) {
          remaining = remaining.slice(3).trim();
        }
      }
    }
  }

  let candidateName = remaining;
  let notes;

  const trailingParen = extractTrailingParenthetical(remaining);
  if (trailingParen) {
    candidateName = trailingParen.name;
    notes = cleanIngredientNotes(trailingParen.notes);
  } else if (remaining.includes(',')) {
    let commaIdx = -1;
    let depth = 0;
    for (let i = 0; i < remaining.length; i++) {
      if (remaining[i] === '(') depth++;
      else if (remaining[i] === ')') depth = Math.max(0, depth - 1);
      else if (remaining[i] === ',' && depth === 0) {
        commaIdx = i;
        break;
      }
    }
    if (commaIdx !== -1) {
      candidateName = remaining.slice(0, commaIdx).trim();
      notes = cleanIngredientNotes(remaining.slice(commaIdx + 1).trim());
    }
  }

  return {
    id,
    raw: rawText,
    name: candidateName || rawText,
    quantity,
    unit,
    notes
  };
}

function parseIsoDuration(durationStr) {
  if (!durationStr || typeof durationStr !== 'string') return undefined;
  const match = durationStr.match(/P(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?/i);
  if (!match) return undefined;
  const hours = parseInt(match[1] || '0', 10);
  const minutes = parseInt(match[2] || '0', 10);
  return hours * 60 + minutes;
}

function parseRecipeServings(yieldVal) {
  if (typeof yieldVal === 'number' && yieldVal > 0) return yieldVal;
  if (Array.isArray(yieldVal) && yieldVal.length > 0) return parseRecipeServings(yieldVal[0]);
  if (typeof yieldVal === 'string') {
    const match = yieldVal.match(/\d+/);
    if (match) {
      const parsed = parseInt(match[0], 10);
      if (parsed > 0) return parsed;
    }
  }
  return 4;
}

function formatGroupTitle(raw) {
  if (!raw) return '';
  let clean = raw
    .replace(/<[^>]+>/g, '')
    .replace(/[:\-\s]+$/, '')
    .replace(/^[:#\-\s]+/, '')
    .trim();
  if (!clean) return '';
  if (clean === clean.toUpperCase() && clean.length > 2) {
    clean = clean.toLowerCase().split(' ').map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
  }
  return clean;
}

function isIngredientHeader(raw) {
  const clean = (raw || '').trim();
  if (!clean) return false;
  if (/^#{1,4}\s+[^#\n]+$/i.test(clean)) return true;
  if (/^={2,}\s*[^=\n]+\s*={2,}$/.test(clean)) return true;
  if (/^\d/.test(clean)) return false;
  if (/^(?:for\s+the\s+)?([a-z0-9\s/&'-]+):\s*$/i.test(clean)) return true;
  return false;
}

function cleanRecipeDescription(text) {
  if (!text) return '';
  return cleanText(text)
    .replace(/\b(?:watch|see)\s+(?:the\s+)?(?:recipe\s+)?video\s+(?:above|below|here)[^.]*\.?/gi, '')
    .replace(/\b(?:jump|scroll)\s+to\s+(?:the\s+)?recipe[^.]*\.?/gi, '')
    .replace(/\b(?:recipe\s+video\s+above)[^.]*\.?/gi, '')
    .trim()
    .replace(/\s{2,}/g, ' ');
}

function parseRecipeFromSchema(jsonLd, sourceUrl) {
  let recipeObj = jsonLd;

  const isRecipeType = (t) => {
    if (!t) return false;
    if (typeof t === 'string') {
      const lower = t.toLowerCase();
      return lower === 'recipe' || lower.endsWith('/recipe') || lower.endsWith(':recipe');
    }
    if (Array.isArray(t)) {
      return t.some(isRecipeType);
    }
    return false;
  };

  const findRecipe = (node) => {
    if (!node || typeof node !== 'object') return null;
    if (isRecipeType(node['@type'])) return node;
    if (Array.isArray(node['@graph'])) {
      for (const item of node['@graph']) {
        const found = findRecipe(item);
        if (found) return found;
      }
    }
    if (Array.isArray(node)) {
      for (const item of node) {
        const found = findRecipe(item);
        if (found) return found;
      }
    }
    return null;
  };

  recipeObj = findRecipe(recipeObj);

  if (!recipeObj) {
    throw new Error('Valid Schema.org Recipe not found');
  }

  const title = cleanRecipeDescription(recipeObj.name || recipeObj.headline || 'Untitled Recipe');
  const description = cleanRecipeDescription(recipeObj.description || '');
  const servings = parseRecipeServings(recipeObj.recipeYield);

  const rawIngredients = Array.isArray(recipeObj.recipeIngredient) ? recipeObj.recipeIngredient : [];
  const ingredients = [];
  let currentGroup;

  for (let idx = 0; idx < rawIngredients.length; idx++) {
    const raw = cleanText(String(rawIngredients[idx]));
    if (!raw) continue;
    if (isIngredientHeader(raw)) {
      currentGroup = formatGroupTitle(raw);
      continue;
    }
    const ing = parseIngredient(raw, `ing-${ingredients.length + 1}`);
    if (currentGroup) ing.group = currentGroup;
    ingredients.push(ing);
  }

  const rawInstructions = recipeObj.recipeInstructions || [];
  const steps = [];
  const processItem = item => {
    if (typeof item === 'string') {
      const text = cleanText(item);
      if (text) steps.push({ id: steps.length + 1, instruction: text });
    } else if (item && typeof item === 'object') {
      if (item['@type'] === 'HowToStep' || item.text || item.description || item.name) {
        const text = cleanText(item.text || item.description || item.name || '');
        if (text) steps.push({ id: steps.length + 1, instruction: text });
      } else if (item['@type'] === 'HowToSection' && Array.isArray(item.itemListElement)) {
        item.itemListElement.forEach(processItem);
      }
    }
  };

  if (Array.isArray(rawInstructions)) {
    rawInstructions.forEach(processItem);
  } else if (typeof rawInstructions === 'string') {
    rawInstructions
      .split(/\n+/)
      .map(s => cleanText(s.replace(/^\d+[\.\)]\s*/, '')))
      .filter(Boolean)
      .forEach(text => {
        steps.push({ id: steps.length + 1, instruction: text });
      });
  }

  return {
    id: `recipe-${Date.now()}`,
    title,
    description,
    url: sourceUrl || recipeObj.url,
    originalServings: servings,
    currentServings: servings,
    scaleFactor: 1.0,
    ingredients,
    steps,
    prepTimeMinutes: parseIsoDuration(recipeObj.prepTime),
    cookTimeMinutes: parseIsoDuration(recipeObj.cookTime),
    totalTimeMinutes: parseIsoDuration(recipeObj.totalTime),
    source: recipeObj.publisher?.name || 'Recipe Reader'
  };
}

function extractRecipeFromHtml(html, sourceUrl) {
  const jsonLdRegex = /<script\b(?=[^>]*\btype=["']application\/ld\+json(?:;[^"']*)?["'])[^>]*>([\s\S]*?)<\/script>/gi;
  let match;
  while ((match = jsonLdRegex.exec(html)) !== null) {
    try {
      const rawContent = match[1]
        .replace(/<!\[CDATA\[|\]\]>/g, '')
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/^\s*\/\/.*$/gm, '')
        .replace(/<!--[\s\S]*?-->/g, '')
        .trim();

      let parsed;
      try {
        parsed = JSON.parse(rawContent);
      } catch {
        parsed = JSON.parse(cleanText(rawContent));
      }
      return parseRecipeFromSchema(parsed, sourceUrl);
    } catch { }
  }

  // Fallback: If no valid JSON-LD script found, attempt plain-text extraction from HTML body
  const strippedText = html
    .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, '')
    .replace(/<style\b[^<]*(?:(?!<\/style>)<[^<]*)*<\/style>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|h1|h2|h3|h4|h5|h6|tr)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/\r\n|\r/g, '\n');

  try {
    const fallbackRecipe = parseRecipeFromPlainText(strippedText, sourceUrl);
    if (fallbackRecipe && fallbackRecipe.steps.length > 0) {
      return fallbackRecipe;
    }
  } catch { }

  throw new Error('No schema.org/Recipe JSON-LD script found in HTML');
}

function parseRecipeFromPlainText(rawText, sourceUrl) {
  const text = (rawText || '').trim();
  if (!text) return null;

  if (text.startsWith('{') || text.includes('"@type"') || text.includes('<script') || text.includes('<html')) {
    try {
      if (text.startsWith('{')) {
        return parseRecipeFromSchema(JSON.parse(text), sourceUrl || 'Pasted JSON-LD');
      }
      return extractRecipeFromHtml(text, sourceUrl || 'Pasted HTML');
    } catch { }
  }

  const lines = text.split('\n').map(l => l.trim()).filter(Boolean);
  if (lines.length === 0) return null;

  let title = '';
  let servings = 4;
  const ingredients = [];
  const steps = [];

  let mode = 'preamble';
  let currentGroup = undefined;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];

    // Jina AI Reader metadata headers:
    if (/^title:\s*/i.test(line)) {
      title = line.replace(/^title:\s*/i, '').trim();
      continue;
    }
    if (/^(url source|markdown content|published time|author|description):\s*/i.test(line)) {
      continue;
    }
    if (/^\[(?:jump to recipe|print recipe|skip to content)[^\]]*\]/i.test(line)) {
      continue;
    }

    const servingsMatch = line.match(/(?:yield|servings?|serves)\s*[:=-]?\s*(\d+)/i);
    if (servingsMatch) {
      servings = parseInt(servingsMatch[1], 10) || 4;
      continue;
    }

    const cleanHeading = line.replace(/^[#*_~`\s]+|[#*_~`:\s]+$/g, '').trim().toLowerCase();

    // Section detection: Ingredients
    if (/^(ingredients?|what you('ll)? need|shopping list|for the [a-z0-9\s]+)$/i.test(cleanHeading) || /ingredients?$/i.test(cleanHeading)) {
      mode = 'ingredients';
      continue;
    }

    // Section detection: Instructions / Steps
    if (/^(instructions?|directions?|method|steps?|preparation|how to make(?: it)?|step[- ]by[- ]step(?: instructions)?)$/i.test(cleanHeading) ||
      /^(instructions?|directions?|method)/i.test(cleanHeading) ||
      /how to make/i.test(cleanHeading)) {
      mode = 'steps';
      continue;
    }

    if (mode === 'steps') {
      // Check for section terminators
      if (/^(nutrition(?: facts)?|notes?|tips?|chef'?s? tips?|equipment|storage|faqs?|frequently asked questions|reviews?|comments?|leave a (?:reply|comment)|related (?:recipes?|posts?)|you (?:might|may) also like|share this recipe)$/i.test(cleanHeading) ||
        /^(nutrition facts|leave a reply|related recipes)/i.test(cleanHeading)) {
        mode = 'done';
        continue;
      }

      // Step instruction line
      const cleanStep = line
        .replace(/^\d+[\.\)]\s*/, '')
        .replace(/^[-*•]\s*/, '')
        .replace(/^\*{1,2}step\s*\d+[:.]?\*{1,2}\s*/i, '')
        .replace(/^step\s*\d+[:.]?\s*/i, '')
        .trim();

      if (cleanStep && !cleanStep.startsWith('![') && !cleanStep.startsWith('http') && cleanStep.length > 2) {
        steps.push({
          id: steps.length + 1,
          instruction: cleanStep
        });
      }
    } else if (mode === 'ingredients') {
      if (isIngredientHeader(line)) {
        currentGroup = formatGroupTitle(line);
        continue;
      }
      const cleanLine = line
        .replace(/^[-*•]\s*/, '')
        .replace(/^\[\s*\]\s*/, '')
        .trim();

      if (cleanLine && !cleanLine.startsWith('![') && !cleanLine.startsWith('http') && cleanLine.length > 1) {
        const ing = parseIngredient(cleanLine, `ing-${ingredients.length + 1}`);
        if (currentGroup) ing.group = currentGroup;
        ingredients.push(ing);
      }
    } else {
      if (/^\d+[\.\)]\s+[a-zA-Z]/.test(line)) {
        mode = 'steps';
        const cleanStep = line.replace(/^\d+[\.\)]\s*/, '').trim();
        if (cleanStep) steps.push({ id: steps.length + 1, instruction: cleanStep });
      } else if (/^[-*•]\s+/.test(line) || /^(\d+[/\d\s]*\s*(?:cup|tsp|tbsp|oz|g|lb|clove|pinch))/i.test(line)) {
        mode = 'ingredients';
        const cleanLine = line.replace(/^[-*•]\s*/, '').trim();
        ingredients.push(parseIngredient(cleanLine, `ing-${ingredients.length + 1}`));
      } else if (!title && line.length < 90 && !line.startsWith('!') && !line.startsWith('http')) {
        title = line.replace(/^#+\s*/, '').trim();
      }
    }
  }

  if (steps.length === 0) {
    throw new Error('Please include at least one cooking instruction step.');
  }

  return {
    id: `recipe-${Date.now()}`,
    title: title || 'Custom Recipe',
    description: '',
    url: sourceUrl || 'Custom Recipe',
    originalServings: servings,
    currentServings: servings,
    scaleFactor: 1.0,
    ingredients,
    steps,
    prepTimeMinutes: null,
    cookTimeMinutes: null,
    totalTimeMinutes: null,
    source: sourceUrl ? (typeof URL !== 'undefined' ? new URL(sourceUrl, 'https://example.com').hostname : 'Recipe Reader') : 'Recipe Reader'
  };
}

function formatIngredientForVoice(ingredient, scaleFactor = 1.0) {
  if (ingredient.quantity === null) {
    return ingredient.name + (ingredient.notes ? `, ${ingredient.notes}` : '');
  }
  const scaledQty = ingredient.quantity * scaleFactor;
  const formattedFraction = formatQuantityFraction(scaledQty);

  const voiceFractionMap = {
    '1/8': 'one eighth',
    '1/4': 'one quarter',
    '1/3': 'one third',
    '3/8': 'three eighths',
    '1/2': 'one half',
    '5/8': 'five eighths',
    '2/3': 'two thirds',
    '3/4': 'three quarters',
    '7/8': 'seven eighths',
  };

  let spokenQty = formattedFraction;
  for (const [frac, spoken] of Object.entries(voiceFractionMap)) {
    if (formattedFraction.includes(frac)) {
      spokenQty = formattedFraction.replace(frac, spoken);
      break;
    }
  }

  const spokenUnit = formatUnitForVoice(ingredient.unit, scaledQty);
  const unit = spokenUnit ? ` ${spokenUnit}` : '';
  const notes = ingredient.notes ? `, ${ingredient.notes}` : '';
  return `${spokenQty}${unit} of ${ingredient.name}${notes}`;
}

// --- Sound Effects using Web Audio API ---
class WebAudioEffects {
  constructor() {
    this.ctx = null;
  }
  getContext() {
    if (!this.ctx && typeof window !== 'undefined') {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (AudioCtx) this.ctx = new AudioCtx();
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume();
    }
    return this.ctx;
  }
  playClick() {
    try {
      const ctx = this.getContext();
      if (!ctx) return;
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(400, now);
      osc.frequency.exponentialRampToValueAtTime(100, now + 0.05);
      gain.gain.setValueAtTime(0.1, now);
      gain.gain.exponentialRampToValueAtTime(0.01, now + 0.05);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.05);
    } catch { }
  }
  playAlarm() {
    const ctx = this.getContext();
    if (!ctx) return;
    const tones = [880, 1174.66, 880, 1174.66];
    tones.forEach((freq, idx) => {
      const start = ctx.currentTime + idx * 0.18;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, start);
      gain.gain.setValueAtTime(0.2, start);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.3);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.35);
    });
  }
  playMeow() {
    try {
      const ctx = this.getContext();
      if (!ctx) return;
      const now = ctx.currentTime;

      // 1. Dual Vocal Harmonic Oscillators (feline vocal cords)
      const osc1 = ctx.createOscillator();
      const osc2 = ctx.createOscillator();
      const vibrato = ctx.createOscillator();
      const vibratoGain = ctx.createGain();

      // Pitch vibrato: natural feline vocal inflection
      vibrato.frequency.setValueAtTime(6.2, now);
      vibratoGain.gain.setValueAtTime(0, now);
      vibratoGain.gain.linearRampToValueAtTime(10, now + 0.12);
      vibratoGain.gain.linearRampToValueAtTime(0, now + 0.38);
      vibrato.connect(vibratoGain);
      vibratoGain.connect(osc1.frequency);
      vibratoGain.connect(osc2.frequency);

      // Fundamental pitch trajectory ("m -> ee -> oww"):
      // Gentle rise from 440Hz to 680Hz, sweet sustain, then natural curve down to 420Hz
      osc1.type = 'triangle';
      osc1.frequency.setValueAtTime(440, now);
      osc1.frequency.exponentialRampToValueAtTime(680, now + 0.12);
      osc1.frequency.exponentialRampToValueAtTime(650, now + 0.22);
      osc1.frequency.exponentialRampToValueAtTime(420, now + 0.42);

      // Warm 2nd harmonic
      osc2.type = 'sine';
      osc2.frequency.setValueAtTime(880, now);
      osc2.frequency.exponentialRampToValueAtTime(1360, now + 0.12);
      osc2.frequency.exponentialRampToValueAtTime(1300, now + 0.22);
      osc2.frequency.exponentialRampToValueAtTime(840, now + 0.42);

      const oscGain = ctx.createGain();
      oscGain.gain.setValueAtTime(0.7, now);
      osc1.connect(oscGain);
      osc2.connect(oscGain);

      // 2. Breath Texture (subtle pink/white noise for organic breathiness)
      const bufferSize = Math.floor(ctx.sampleRate * 0.45);
      const noiseBuffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
      const output = noiseBuffer.getChannelData(0);
      for (let i = 0; i < bufferSize; i++) {
        output[i] = (Math.random() * 2 - 1) * 0.12;
      }
      const noiseSource = ctx.createBufferSource();
      noiseSource.buffer = noiseBuffer;

      const noiseFilter = ctx.createBiquadFilter();
      noiseFilter.type = 'bandpass';
      noiseFilter.frequency.setValueAtTime(1400, now);
      noiseFilter.Q.setValueAtTime(2.0, now);

      const noiseGain = ctx.createGain();
      noiseGain.gain.setValueAtTime(0.0001, now);
      noiseGain.gain.linearRampToValueAtTime(0.03, now + 0.08);
      noiseGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.38);

      noiseSource.connect(noiseFilter);
      noiseFilter.connect(noiseGain);

      // 3. Formant Vocal Tract Filters (F1 mouth opening, F2 vowel shift)
      const formantF1 = ctx.createBiquadFilter();
      formantF1.type = 'bandpass';
      formantF1.frequency.setValueAtTime(750, now);
      formantF1.frequency.linearRampToValueAtTime(950, now + 0.12);
      formantF1.frequency.exponentialRampToValueAtTime(550, now + 0.42);
      formantF1.Q.setValueAtTime(3.0, now);

      const formantF2 = ctx.createBiquadFilter();
      formantF2.type = 'peaking';
      formantF2.frequency.setValueAtTime(1800, now);
      formantF2.frequency.linearRampToValueAtTime(2100, now + 0.12);
      formantF2.frequency.exponentialRampToValueAtTime(1200, now + 0.42);
      formantF2.gain.setValueAtTime(7, now);
      formantF2.Q.setValueAtTime(2.5, now);

      // 4. Master Output Stage (Soft, gentle kitten-level volume)
      const masterGain = ctx.createGain();
      masterGain.gain.setValueAtTime(0.0001, now);
      masterGain.gain.linearRampToValueAtTime(0.09, now + 0.06);
      masterGain.gain.linearRampToValueAtTime(0.08, now + 0.24);
      masterGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.44);

      // Connect graph
      oscGain.connect(formantF1);
      noiseGain.connect(formantF1);
      formantF1.connect(formantF2);
      formantF2.connect(masterGain);
      masterGain.connect(ctx.destination);

      osc1.start(now);
      osc2.start(now);
      vibrato.start(now);
      noiseSource.start(now);

      const stopTime = now + 0.45;
      osc1.stop(stopTime);
      osc2.stop(stopTime);
      vibrato.stop(stopTime);
      noiseSource.stop(stopTime);
    } catch { }
  }

  playChirp() {
    try {
      const ctx = this.getContext();
      if (!ctx) return;
      const now = ctx.currentTime;

      const osc = ctx.createOscillator();
      const trill = ctx.createOscillator();
      const trillGain = ctx.createGain();
      const filter = ctx.createBiquadFilter();
      const gain = ctx.createGain();

      // Rapid trill modulation (fluttering vocal roll at 25Hz)
      trill.frequency.setValueAtTime(25, now);
      trillGain.gain.setValueAtTime(22, now);
      trillGain.gain.exponentialRampToValueAtTime(4, now + 0.22);
      trill.connect(trillGain);
      trillGain.connect(osc.frequency);

      // Rising friendly inflection (440Hz -> 680Hz)
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(440, now);
      osc.frequency.exponentialRampToValueAtTime(680, now + 0.14);
      osc.frequency.exponentialRampToValueAtTime(620, now + 0.24);

      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(2400, now);
      filter.Q.setValueAtTime(1.5, now);

      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(0.08, now + 0.04);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.25);

      osc.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);

      osc.start(now);
      trill.start(now);
      osc.stop(now + 0.25);
      trill.stop(now + 0.25);
    } catch { }
  }

  playPurr() {
    try {
      const ctx = this.getContext();
      if (!ctx) return;
      const now = ctx.currentTime;

      // Multi-harmonic warm purr (audible and cozy across laptop & mobile speakers)
      const f0 = ctx.createOscillator(); // ~72 Hz fundamental
      const f1 = ctx.createOscillator(); // ~144 Hz 2nd harmonic
      const f2 = ctx.createOscillator(); // ~216 Hz 3rd harmonic
      const flutter = ctx.createOscillator(); // 23 Hz laryngeal flutter
      const flutterGain = ctx.createGain();
      const tremolo = ctx.createGain();
      const filter = ctx.createBiquadFilter();
      const masterGain = ctx.createGain();

      f0.type = 'triangle';
      f0.frequency.setValueAtTime(72, now);
      f0.frequency.linearRampToValueAtTime(76, now + 0.3);
      f0.frequency.linearRampToValueAtTime(70, now + 0.65);

      f1.type = 'sine';
      f1.frequency.setValueAtTime(144, now);
      f1.frequency.linearRampToValueAtTime(152, now + 0.3);
      f1.frequency.linearRampToValueAtTime(140, now + 0.65);

      f2.type = 'sine';
      f2.frequency.setValueAtTime(216, now);

      // 23 Hz diaphragmatic flutter
      flutter.type = 'sine';
      flutter.frequency.setValueAtTime(23, now);
      flutterGain.gain.setValueAtTime(0.42, now);
      flutter.connect(flutterGain);
      flutterGain.connect(tremolo.gain);

      tremolo.gain.setValueAtTime(0.5, now);

      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(380, now);

      masterGain.gain.setValueAtTime(0.0001, now);
      masterGain.gain.linearRampToValueAtTime(0.11, now + 0.08);
      masterGain.gain.linearRampToValueAtTime(0.09, now + 0.45);
      masterGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.68);

      f0.connect(tremolo);
      f1.connect(tremolo);
      f2.connect(tremolo);
      tremolo.connect(filter);
      filter.connect(masterGain);
      masterGain.connect(ctx.destination);

      f0.start(now);
      f1.start(now);
      f2.start(now);
      flutter.start(now);

      const stopTime = now + 0.70;
      f0.stop(stopTime);
      f1.stop(stopTime);
      f2.stop(stopTime);
      flutter.stop(stopTime);
    } catch { }
  }
}

// --- Kitchen Timer Parser Helpers ---
function parseDurationSeconds(text) {
  const clean = text.toLowerCase().trim();
  if (!clean) return null;

  if (/\b(?:half\s+(?:an?\s+)?hour)\b/i.test(clean)) return 1800;
  if (/\b(?:quarter\s+(?:of\s+an?\s+)?hour)\b/i.test(clean)) return 900;
  if (/\b(?:an?\s+hour\s+and\s+a\s+half)\b/i.test(clean)) return 5400;
  if (/\b(?:an?\s+hour)\b/i.test(clean) && !/\d+\s*hours?/i.test(clean)) return 3600;
  if (/\b(?:a\s+minute)\b/i.test(clean) && !/\d+\s*minutes?/i.test(clean)) return 60;

  const wordMap = {
    one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
    eleven: 11, twelve: 12, fifteen: 15, twenty: 20, thirty: 30, forty: 40, fortyfive: 45, fifty: 50
  };

  let normalized = clean;
  for (const [w, n] of Object.entries(wordMap)) {
    const rx = new RegExp(`\\b${w}\\s*(minutes?|mins?|hours?|hrs?|seconds?|secs?)\\b`, 'gi');
    normalized = normalized.replace(rx, `${n} $1`);
  }

  let totalSeconds = 0;
  let matchedAny = false;

  const hourMatch = normalized.match(/(\d+(?:\.\d+)?)\s*(?:hours?|hrs?)\b/i);
  if (hourMatch) {
    totalSeconds += Math.round(parseFloat(hourMatch[1]) * 3600);
    matchedAny = true;
  }

  const minMatch = normalized.match(/(\d+(?:\.\d+)?)\s*(?:minutes?|mins?)\b/i);
  if (minMatch) {
    totalSeconds += Math.round(parseFloat(minMatch[1]) * 60);
    matchedAny = true;
  }

  const secMatch = normalized.match(/(\d+(?:\.\d+)?)\s*(?:seconds?|secs?)\b/i);
  if (secMatch) {
    totalSeconds += Math.round(parseFloat(secMatch[1]));
    matchedAny = true;
  }

  return matchedAny && totalSeconds > 0 ? totalSeconds : null;
}

function extractStepTimers(instruction) {
  if (!instruction) return [];
  const results = [];
  const seenSeconds = new Set();

  const rangeRegex = /\b(\d+(?:\.\d+)?)\s*(?:to|-)\s*(\d+(?:\.\d+)?)\s*(minutes?|mins?|hours?|hrs?|seconds?|secs?)\b/gi;
  let rangeMatch;
  while ((rangeMatch = rangeRegex.exec(instruction)) !== null) {
    const val1 = parseFloat(rangeMatch[1]);
    const val2 = parseFloat(rangeMatch[2]);
    const unit = rangeMatch[3].toLowerCase();
    const multiplier = unit.startsWith('h') ? 3600 : unit.startsWith('s') ? 1 : 60;
    const unitLabel = unit.startsWith('h') ? 'hr' : unit.startsWith('s') ? 'sec' : 'min';

    const s1 = Math.round(val1 * multiplier);
    if (!seenSeconds.has(s1) && s1 > 0) {
      seenSeconds.add(s1);
      results.push({ durationSeconds: s1, label: `${val1} ${unitLabel}`, text: rangeMatch[0] });
    }
    const s2 = Math.round(val2 * multiplier);
    if (!seenSeconds.has(s2) && s2 > 0) {
      seenSeconds.add(s2);
      results.push({ durationSeconds: s2, label: `${val2} ${unitLabel}`, text: rangeMatch[0] });
    }
  }

  const singleRegex = /\b(?:for|simmer|bake|cook|boil|roast|rest|chill|wait|steep)?\s*(?:about\s+|approximately\s+)?(\d+(?:\.\d+)?)\s*(minutes?|mins?|hours?|hrs?|seconds?|secs?)\b/gi;
  let singleMatch;
  while ((singleMatch = singleRegex.exec(instruction)) !== null) {
    const val = parseFloat(singleMatch[1]);
    const unit = singleMatch[2].toLowerCase();
    const multiplier = unit.startsWith('h') ? 3600 : unit.startsWith('s') ? 1 : 60;
    const unitLabel = unit.startsWith('h') ? 'hr' : unit.startsWith('s') ? 'sec' : 'min';
    const s = Math.round(val * multiplier);
    if (!seenSeconds.has(s) && s > 0) {
      seenSeconds.add(s);
      results.push({ durationSeconds: s, label: `${val} ${unitLabel}`, text: singleMatch[0].trim() });
    }
  }

  return results;
}

// --- Voice Command Intent Matcher ---
function parseVoiceCommand(text) {
  const clean = text.trim().toLowerCase();
  if (!clean) return { action: 'UNKNOWN', rawTranscript: text };

  // Cancel / Clear Timer: "cancel timer", "stop timer", "clear timer"
  if (
    /\b(?:cancel|clear|delete|remove)\s+(?:the\s+)?timer\b/i.test(clean) ||
    /^(?:cancel|stop)\s+(?:the\s+)?timer$/i.test(clean)
  ) {
    return { action: 'CANCEL_TIMER', rawTranscript: text };
  }

  // Check Timer: "check timer", "how much time is left", "time left", "timer status"
  if (
    /\b(?:check\s+timer|timer\s+status|how\s+much\s+time(?:\s+is)?\s+left|how\s+long\s+left|time\s+left(?:\s+on\s+timer)?|is\s+the\s+timer\s+done)\b/i.test(clean) ||
    /^(?:timer|check\s+timers?)$/i.test(clean)
  ) {
    return { action: 'CHECK_TIMER', rawTranscript: text };
  }

  // Set Timer: requires explicit imperative command (e.g. "set a timer for 10 minutes", "start 5 minute timer", "pasta timer 8 minutes", "set the timer")
  // Must NOT trigger on descriptive utterances like "starting a 10 minute timer", "Step 3 bake for 10 minutes", or "timer is done"
  const isExcludedTimerPhrase =
    /^(?:starting|your|there\s+is|here\s+is)\b/i.test(clean) ||
    /\b(?:done|completed|finished|cancelled|canceled|started|remaining|running)\b/i.test(clean) ||
    /^step\s+\d+/i.test(clean);

  const isSetTimerCommand =
    !isExcludedTimerPhrase &&
    (/^(?:please\s+)?(?:set|start|create|begin|new)\s+(?:a\s+|the\s+)?(?:([a-z0-9\s]+?)\s+)?timer\b/i.test(clean) ||
      /^(?:please\s+)?(?:set|start)\s+(?:a\s+|the\s+)?(.+?)\s+timer$/i.test(clean) ||
      /^(?:please\s+)?(?:([a-z0-9\s]+?)\s+)?timer\s+(?:for\s+)?(\d+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fifteen|twenty|thirty|forty|fifty|half|quarter)/i.test(clean) ||
      /^(?:please\s+)?(\d+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fifteen|twenty|thirty|forty|fifty|half|quarter)\s+(?:minute|min|hour|second|sec)s?\s+timer$/i.test(clean));

  if (isSetTimerCommand) {
    const durationSeconds = parseDurationSeconds(clean);
    let timerLabel = 'Timer';
    const labelMatch = clean.match(/(?:set|start|create)\s+(?:a\s+|the\s+)?([a-z0-9\s]+?)\s+timer/i);
    const labelAfterMatch = clean.match(/timer\s+for\s+([a-z]+)\s+for/i);
    const prefixLabelMatch = clean.match(/^([a-z]+)\s+timer/i);

    let rawLabel = '';
    if (labelAfterMatch && labelAfterMatch[1]) {
      rawLabel = labelAfterMatch[1].trim();
    } else if (labelMatch && labelMatch[1]) {
      rawLabel = labelMatch[1].trim();
    } else if (prefixLabelMatch && prefixLabelMatch[1]) {
      rawLabel = prefixLabelMatch[1].trim();
    }

    const cleanedLabel = rawLabel
      .replace(/\b(?:minutes?|mins?|seconds?|secs?|hours?|hrs?|\d+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fifteen|twenty|thirty|forty|fifty|half|quarter|a|the|kitchen|cooking|new|quick)\b/gi, '')
      .trim();

    if (cleanedLabel) {
      timerLabel = cleanedLabel;
    }

    return {
      action: 'SET_TIMER',
      payload: { durationSeconds, timerLabel },
      rawTranscript: text
    };
  }

  // Stop / Pause / Silence (Top priority to interrupt assistant speech)
  // Matches any utterance containing stop, pause, quiet, silence, halt, etc.
  if (/\b(stop|pause|halt|be\s+quiet|quiet|shut\s+up|silence|cancel|stop\s+talking|mute|stfu)\b/i.test(clean)) {
    return { action: 'STOP', rawTranscript: text };
  }

  if (
    /^(next|next\s+(?:steps?|up|one|please)|go\s+next|continue|done|finished|what(?:'?s|\s+is)\s+next|move\s+on|proceed|start|start\s+recipe|start\s+cooking|begin|begin\s+recipe|begin\s+cooking|let'?s\s+(?:cook|start|begin))$/i.test(clean) ||
    /\b(next\s+(?:steps?|up|one)|what(?:'?s|\s+is)\s+next|start\s+recipe|start\s+cooking|begin\s+recipe)\b/i.test(clean)
  ) {
    return { action: 'NEXT_STEP', rawTranscript: text };
  }
  if (/^(back|previous|previous\s+step|go\s+back|last\s+step)$/i.test(clean) || /\b(previous\s+step|go\s+back)\b/i.test(clean)) {
    return { action: 'PREVIOUS_STEP', rawTranscript: text };
  }
  if (/^(repeat|repeat\s+step|say\s+that?\s+again|say\s+again|what\s+was\s+that|again|one\s+more\s+time)$/i.test(clean) || /\b(repeat\s+step|say\s+again)\b/i.test(clean)) {
    return { action: 'REPEAT_STEP', rawTranscript: text };
  }

  // Jump to step: "jump to step 4", "go to step 2", "step 3"
  // Strictly anchored so instructions being read aloud (e.g. "Step 3: In a bowl...") aren't self-interpreted as jumps
  const jumpMatch =
    clean.match(/^(?:please\s+)?(?:can\s+you\s+)?(?:jump\s+to|go\s+to|skip\s+to|take\s+me\s+to)\s+(?:step\s+)?(\d+)$/i) ||
    clean.match(/^step\s+(\d+)$/i);
  if (jumpMatch) {
    return { action: 'JUMP_TO_STEP', payload: { stepIndex: parseInt(jumpMatch[1], 10) }, rawTranscript: text };
  }

  if (/\b(?:list|read|what\s+are)\s+(?:the\s+)?ingredients\b/i.test(clean) || clean === 'ingredients') {
    return { action: 'LIST_INGREDIENTS', rawTranscript: text };
  }

  const queryMatch = clean.match(/(?:how\s+(?:much|many)|amount\s+of|quantity\s+of|check)\s+([a-z\s]+?)(?:\s+do\s+i\s+need|\s+left)?\??$/i);
  if (queryMatch) {
    return { action: 'QUERY_INGREDIENT', payload: { ingredientName: queryMatch[1].trim() }, rawTranscript: text };
  }

  return { action: 'UNKNOWN', rawTranscript: text };
}

// --- Speech Synthesis Manager (Hybrid: ElevenLabs Streaming + Browser Speech Fallback) ---
class SpeechManager {
  constructor() {
    this.synth = window.speechSynthesis;
    this.isSpeaking = false;
    this.echoDecayUntil = 0;
    this.currentSpokenText = '';
    this.audioContext = null;
    this.currentElevenSource = null;
    this.elevenAbortController = null;
    this.currentUtterance = null;
    this.chunkTimer = null;
    this.speechSessionId = 0;
    this.loadSettings();
  }

  loadSettings() {
    this.elevenKey = localStorage.getItem('souschef_eleven_key') || '';
    this.elevenVoiceId = 'EXAVITQu4vr4xnSDxMaL'; // Default: Bella (Expressive, Warm)
    this.elevenModelId = 'eleven_turbo_v2_5';
    this.provider = localStorage.getItem('souschef_voice_provider') || (this.elevenKey ? 'elevenlabs' : 'browser');
  }

  get isElevenLabsActive() {
    return this.provider === 'elevenlabs' && Boolean(this.elevenKey && this.elevenKey.trim().length > 10);
  }

  setProvider(provider) {
    if (provider === 'elevenlabs' && (!this.elevenKey || this.elevenKey.trim().length <= 10)) {
      return false;
    }
    this.provider = provider === 'elevenlabs' ? 'elevenlabs' : 'browser';
    localStorage.setItem('souschef_voice_provider', this.provider);
    return true;
  }

  async speak(text, onEnd) {
    if (!text || !text.trim()) {
      if (onEnd) onEnd();
      return;
    }

    this.stop();
    const sessionId = this.speechSessionId;
    this.currentSpokenText = text.toLowerCase();

    // 1. Try ElevenLabs streaming if API key is configured
    if (this.isElevenLabsActive) {
      try {
        await this.speakElevenLabs(text, onEnd, sessionId);
        return;
      } catch (err) {
        // If stopped/interrupted while fetching or decoding, do NOT fall back to browser voice
        if (sessionId !== this.speechSessionId || err?.name === 'AbortError') {
          return;
        }
        console.warn('ElevenLabs speech failed, falling back to browser voice:', err);
        if (window.app?.recordAudit) {
          window.app.recordAudit(`⚠️ ElevenLabs failed (${err.message}). Using browser speech fallback.`);
        }
        // Fall through to browser speech fallback
      }
    }

    if (sessionId !== this.speechSessionId) return;

    // 2. Default / Fallback: Browser built-in SpeechSynthesis
    this.speakBrowser(text, onEnd, sessionId);
  }

  async speakElevenLabs(text, onEnd, sessionId) {
    this.isSpeaking = true;
    const indicator = document.getElementById('speechStatusIndicator');
    if (indicator) indicator.style.display = 'inline-flex';

    if (!this.audioContext) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      this.audioContext = new AudioCtx();
    }
    if (this.audioContext.state === 'suspended') {
      await this.audioContext.resume();
    }
    if (sessionId !== this.speechSessionId) return;

    const controller = new AbortController();
    this.elevenAbortController = controller;

    const response = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${this.elevenVoiceId}/stream`, {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'xi-api-key': this.elevenKey.trim(),
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        text,
        model_id: this.elevenModelId,
        voice_settings: {
          stability: 0.5,
          similarity_boost: 0.75
        }
      })
    });

    if (sessionId !== this.speechSessionId) return;

    if (!response.ok) {
      let errMsg = `HTTP ${response.status}`;
      try {
        const errJson = await response.json();
        if (errJson.detail?.message) errMsg = errJson.detail.message;
      } catch { }
      throw new Error(`ElevenLabs API: ${errMsg}`);
    }

    const arrayBuffer = await response.arrayBuffer();
    if (sessionId !== this.speechSessionId) return;

    const audioBuffer = await this.audioContext.decodeAudioData(arrayBuffer);
    if (sessionId !== this.speechSessionId) return;

    return new Promise((resolve) => {
      if (sessionId !== this.speechSessionId) {
        resolve();
        return;
      }
      const source = this.audioContext.createBufferSource();
      source.buffer = audioBuffer;
      source.connect(this.audioContext.destination);
      this.currentElevenSource = source;

      source.onended = () => {
        if (sessionId !== this.speechSessionId) {
          resolve();
          return;
        }
        this.isSpeaking = false;
        this.currentElevenSource = null;
        this.elevenAbortController = null;
        this.echoDecayUntil = Date.now() + 850;
        if (indicator) indicator.style.display = 'none';
        setTimeout(() => {
          if (sessionId === this.speechSessionId && !this.isSpeaking) {
            this.currentSpokenText = '';
          }
        }, 900);
        if (onEnd) onEnd();
        resolve();
      };

      source.start(0);
    });
  }

  speakBrowser(text, onEnd, sessionId) {
    if (!this.synth) {
      if (onEnd) onEnd();
      return;
    }

    // Clear any wedged paused state on macOS Chrome/Safari before speaking
    try {
      if (this.synth.paused) this.synth.resume();
    } catch { }

    const utterance = new SpeechSynthesisUtterance(text);
    this.currentUtterance = utterance;
    utterance.rate = 1.0;
    utterance.pitch = 1.0;
    // Split into sentences so long steps don't hit Chrome's ~15s TTS cutoff
    // and brief pauses between sentences give the mic clean windows to hear "stop".
    const chunks = text
      .split(/(?<=[.!?])\s+/)
      .map(s => s.trim())
      .filter(Boolean);

    // Pick a natural English voice if available
    if (chunks.length === 0) {
      if (onEnd) onEnd();
      return;
    }

    const voices = this.synth.getVoices();
    const naturalVoice = voices.find(v => v.lang.startsWith('en') && (v.name.includes('Natural') || v.name.includes('Google') || v.name.includes('Samantha')));
    if (naturalVoice) utterance.voice = naturalVoice;

    this.isSpeaking = true;
    const indicator = document.getElementById('speechStatusIndicator');
    if (indicator) indicator.style.display = 'inline-flex';

    utterance.onstart = () => {
    const speakChunk = (index) => {
      if (sessionId !== this.speechSessionId) return;
      this.isSpeaking = true;
      if (indicator) indicator.style.display = 'inline-flex';
    };

    utterance.onend = () => {
      if (sessionId !== this.speechSessionId) return;
      this.isSpeaking = false;
      this.currentUtterance = null;
      this.echoDecayUntil = Date.now() + 850;
      if (indicator) indicator.style.display = 'none';
      setTimeout(() => {
        if (sessionId === this.speechSessionId && !this.isSpeaking) {
          this.currentSpokenText = '';
      const utterance = new SpeechSynthesisUtterance(chunks[index]);
      this.currentUtterance = utterance;
      utterance.rate = 1.0;
      utterance.pitch = 1.0;
      if (naturalVoice) utterance.voice = naturalVoice;

      utterance.onstart = () => {
        if (sessionId !== this.speechSessionId) return;
        this.isSpeaking = true;
        if (indicator) indicator.style.display = 'inline-flex';
      };

      utterance.onend = () => {
        if (sessionId !== this.speechSessionId) return;
        if (index + 1 < chunks.length) {
          this.chunkTimer = setTimeout(() => speakChunk(index + 1), 220);
          return;
        }
      }, 900);
      if (onEnd) onEnd();
    };
        this.isSpeaking = false;
        this.currentUtterance = null;
        this.echoDecayUntil = Date.now() + 850;
        if (indicator) indicator.style.display = 'none';
        setTimeout(() => {
          if (sessionId === this.speechSessionId && !this.isSpeaking) {
            this.currentSpokenText = '';
          }
        }, 900);
        if (onEnd) onEnd();
      };

    utterance.onerror = (e) => {
      if (sessionId !== this.speechSessionId) return;
      this.isSpeaking = false;
      this.currentUtterance = null;
      this.echoDecayUntil = Date.now() + 300;
      if (indicator) indicator.style.display = 'none';
      if (e.error !== 'interrupted' && e.error !== 'canceled') {
        console.error('TTS error:', e);
      }
      if (onEnd && e.error !== 'interrupted' && e.error !== 'canceled') {
        onEnd();
      }
      utterance.onerror = (e) => {
        if (sessionId !== this.speechSessionId) return;
        this.isSpeaking = false;
        this.currentUtterance = null;
        this.echoDecayUntil = Date.now() + 300;
        if (indicator) indicator.style.display = 'none';
        if (e.error !== 'interrupted' && e.error !== 'canceled') {
          console.error('TTS error:', e);
        }
        if (onEnd && e.error !== 'interrupted' && e.error !== 'canceled') {
          onEnd();
        }
      };

      this.synth.speak(utterance);
    };

    this.synth.speak(utterance);
    speakChunk(0);
  }

  stop() {
    this.speechSessionId += 1;
    clearTimeout(this.chunkTimer);
    this.chunkTimer = null;
    this.isSpeaking = false;
    this.echoDecayUntil = Date.now() + 250;
    this.currentSpokenText = '';
    const indicator = document.getElementById('speechStatusIndicator');
    if (indicator) indicator.style.display = 'none';

    // Abort any in-flight ElevenLabs audio fetch
    if (this.elevenAbortController) {
      try {
        this.elevenAbortController.abort();
      } catch { }
      this.elevenAbortController = null;
    }

    // Stop active ElevenLabs Web Audio playback
    if (this.currentElevenSource) {
      try {
        this.currentElevenSource.onended = null;
        this.currentElevenSource.stop(0);
        this.currentElevenSource.disconnect();
      } catch { }
      this.currentElevenSource = null;
    }

    // Stop active browser SpeechSynthesis (avoid pause() before cancel(), which wedges macOS Chrome)
    if (this.synth) {
      if (this.currentUtterance) {
        this.currentUtterance.onstart = null;
        this.currentUtterance.onend = null;
        this.currentUtterance.onerror = null;
        this.currentUtterance = null;
      }
      try {
        if (this.synth.paused) this.synth.resume();
        this.synth.cancel();
      } catch { }
    }
  }
}

// --- Voice Settings Modal Controller (BYOK ElevenLabs) ---
class VoiceSettingsModalManager {
  constructor(speechManager, app) {
    this.speech = speechManager;
    this.app = app;
    this.modal = document.getElementById('voiceSettingsModal');
    this.apiKeyInput = document.getElementById('inputElevenApiKey');
    this.toggleVisBtn = document.getElementById('btnToggleApiKeyVis');
    this.fetchBtn = document.getElementById('btnFetchVoices');
    this.statusTitle = document.getElementById('modalVoiceStatusTitle');
    this.statusSub = document.getElementById('modalVoiceStatusSub');
    this.modalDot = document.getElementById('modalVoiceDot');
    this.statusCard = document.getElementById('voiceStatusCard');
    this.headerDot = document.getElementById('headerVoiceDot');
    this.btnDefault = document.getElementById('btnVoiceDefault');
    this.btnEleven = document.getElementById('btnVoiceEleven');

    this.init();
  }

  init() {
    const openBtn = document.getElementById('btnVoiceSettings');
    const closeBtn = document.getElementById('btnCloseVoiceModal');
    const saveBtn = document.getElementById('btnSaveVoiceSettings');
    const clearBtn = document.getElementById('btnClearElevenKey');
    const testBtn = document.getElementById('btnTestVoice');

    if (this.btnDefault) {
      this.btnDefault.addEventListener('click', () => {
        this.speech.setProvider('browser');
        this.updateUi();
        this.app?.recordAudit('🎙️ Switched to default browser voice.');
      });
    }

    if (this.btnEleven) {
      this.btnEleven.addEventListener('click', () => {
        if (!this.speech.elevenKey || this.speech.elevenKey.trim().length <= 10) {
          this.open();
        } else {
          this.speech.setProvider('elevenlabs');
          this.updateUi();
          this.app?.recordAudit('🎙️ Switched to ElevenLabs voice: Bella.');
        }
      });
    }

    if (openBtn) openBtn.addEventListener('click', () => this.open());
    if (closeBtn) closeBtn.addEventListener('click', () => this.close());
    if (this.modal) {
      this.modal.addEventListener('click', (e) => {
        if (e.target === this.modal) this.close();
      });
    }

    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && this.modal && !this.modal.classList.contains('hidden')) {
        this.close();
      }
    });

    if (this.toggleVisBtn && this.apiKeyInput) {
      this.toggleVisBtn.addEventListener('click', () => {
        const isPass = this.apiKeyInput.type === 'password';
        this.apiKeyInput.type = isPass ? 'text' : 'password';
        this.toggleVisBtn.textContent = isPass ? '🙈' : '👁️';
      });
    }

    if (this.fetchBtn) {
      this.fetchBtn.addEventListener('click', () => {
        const key = (this.apiKeyInput?.value || '').trim();
        if (key) this.verifyApiKey(key);
      });
    }

    if (this.apiKeyInput) {
      this.apiKeyInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          const key = (this.apiKeyInput?.value || '').trim();
          if (key) this.verifyApiKey(key);
        }
      });
    }

    if (saveBtn) saveBtn.addEventListener('click', () => this.save());
    if (clearBtn) clearBtn.addEventListener('click', () => this.clear());
    if (testBtn) testBtn.addEventListener('click', () => this.testVoice());

    this.updateUi();
  }

  async verifyApiKey(keyToUse) {
    const key = (keyToUse || this.apiKeyInput?.value || this.speech.elevenKey || '').trim();
    if (!key) return false;

    if (this.statusTitle) this.statusTitle.textContent = 'Connecting to ElevenLabs...';
    if (this.statusSub) this.statusSub.textContent = 'Verifying API key...';
    if (this.fetchBtn) {
      this.fetchBtn.disabled = true;
      this.fetchBtn.textContent = 'Checking...';
    }

    try {
      const res = await fetch('https://api.elevenlabs.io/v1/user', {
        headers: { 'xi-api-key': key }
      });

      if (!res.ok) {
        let errMsg = `HTTP ${res.status}`;
        try {
          const errData = await res.json();
          if (errData.detail?.message) errMsg = errData.detail.message;
        } catch { }
        throw new Error(errMsg);
      }

      if (this.statusTitle) this.statusTitle.textContent = 'ElevenLabs Connected!';
      if (this.statusSub) this.statusSub.textContent = 'API key verified. Narrator voice set to Bella (Warm & Expressive).';
      if (this.modalDot) this.modalDot.className = 'voice-status-dot active-eleven';
      if (this.statusCard) this.statusCard.classList.remove('error');
      return true;
    } catch (err) {
      console.warn('ElevenLabs key verification failed:', err);
      if (this.statusTitle) this.statusTitle.textContent = 'API Key Rejected';
      if (this.statusSub) this.statusSub.textContent = `${err.message}. Please check your key at elevenlabs.io`;
      if (this.modalDot) this.modalDot.className = 'voice-status-dot has-error';
      if (this.statusCard) this.statusCard.classList.add('error');
      return false;
    } finally {
      if (this.fetchBtn) {
        this.fetchBtn.disabled = false;
        this.fetchBtn.textContent = 'Connect';
      }
    }
  }

  open() {
    if (!this.modal) return;
    this.speech.loadSettings();
    if (this.apiKeyInput) this.apiKeyInput.value = this.speech.elevenKey;
    const radioBrowser = document.getElementById('radioProviderBrowser');
    const radioEleven = document.getElementById('radioProviderEleven');
    if (radioBrowser) radioBrowser.checked = !this.speech.isElevenLabsActive;
    if (radioEleven) radioEleven.checked = this.speech.isElevenLabsActive;
    this.updateUi();
    this.modal.classList.remove('hidden');
    if (this.apiKeyInput) this.apiKeyInput.focus();
  }

  close() {
    if (!this.modal) return;
    this.modal.classList.add('hidden');
  }

  async save() {
    const key = (this.apiKeyInput?.value || '').trim();
    const radioEleven = document.getElementById('radioProviderEleven');
    const wantsEleven = radioEleven ? radioEleven.checked : true;

    if (key) {
      const isValid = await this.verifyApiKey(key);
      if (isValid === false) {
        return;
      }
      localStorage.setItem('souschef_eleven_key', key);
      localStorage.setItem('souschef_eleven_voice', 'EXAVITQu4vr4xnSDxMaL');
      localStorage.setItem('souschef_voice_provider', wantsEleven ? 'elevenlabs' : 'browser');
    } else {
      localStorage.removeItem('souschef_eleven_key');
      localStorage.removeItem('souschef_eleven_voice');
      localStorage.setItem('souschef_voice_provider', 'browser');
    }

    this.speech.loadSettings();
    this.updateUi();
    this.close();

    if (this.speech.isElevenLabsActive) {
      this.app?.recordAudit('🎙️ Activated ElevenLabs voice: Bella');
    } else {
      this.app?.recordAudit('🎙️ Switched to default browser voice.');
    }
  }

  clear() {
    localStorage.removeItem('souschef_eleven_key');
    localStorage.removeItem('souschef_eleven_voice');
    localStorage.setItem('souschef_voice_provider', 'browser');
    if (this.apiKeyInput) this.apiKeyInput.value = '';
    this.speech.loadSettings();
    this.updateUi();
    if (this.statusCard) this.statusCard.classList.remove('error');
    this.app?.recordAudit('🗑️ ElevenLabs API key removed. Using default browser voice.');
  }

  async testVoice() {
    const testBtn = document.getElementById('btnTestVoice');
    if (testBtn) {
      testBtn.disabled = true;
      testBtn.textContent = '⏳ Speaking...';
    }

    const key = (this.apiKeyInput?.value || this.speech.elevenKey || '').trim();
    const radioEleven = document.getElementById('radioProviderEleven');
    const testWithEleven = radioEleven ? radioEleven.checked : Boolean(key);

    if (testWithEleven && key) {
      try {
        if (this.statusTitle) this.statusTitle.textContent = 'Testing ElevenLabs (Bella)...';
        if (this.statusSub) this.statusSub.textContent = 'Streaming audio from ElevenLabs API...';

        this.speech.elevenKey = key;
        this.speech.elevenVoiceId = 'EXAVITQu4vr4xnSDxMaL';

        await this.speech.speakElevenLabs('Ready to cook hands-free.');

        if (this.statusTitle) this.statusTitle.textContent = 'ElevenLabs Audio Working!';
        if (this.statusSub) this.statusSub.textContent = 'Successfully played audio using Bella.';
        if (this.modalDot) this.modalDot.className = 'voice-status-dot active-eleven';
        if (this.statusCard) this.statusCard.classList.remove('error');
      } catch (err) {
        console.error('Test voice error:', err);
        if (this.statusTitle) this.statusTitle.textContent = 'ElevenLabs Playback Failed';
        if (this.statusSub) this.statusSub.textContent = `${err.message}. Falling back to browser voice.`;
        if (this.modalDot) this.modalDot.className = 'voice-status-dot has-error';
        if (this.statusCard) this.statusCard.classList.add('error');
        this.speech.speakBrowser('ElevenLabs failed to connect. Falling back to browser speech.');
      }
    } else {
      this.speech.speakBrowser('Ready to cook hands-free with default browser speech.');
    }

    if (testBtn) {
      testBtn.disabled = false;
      testBtn.textContent = '🔊 Test Voice';
    }
  }

  updateUi() {
    const isEleven = this.speech.isElevenLabsActive;
    const hasKey = Boolean(this.speech.elevenKey && this.speech.elevenKey.trim().length > 10);

    if (this.btnDefault) {
      this.btnDefault.classList.toggle('is-active', !isEleven);
      this.btnDefault.setAttribute('aria-pressed', (!isEleven).toString());
    }
    if (this.btnEleven) {
      this.btnEleven.classList.toggle('is-active', isEleven);
      this.btnEleven.setAttribute('aria-pressed', isEleven.toString());
    }

    if (this.headerDot) {
      this.headerDot.classList.toggle('active-eleven', isEleven);
    }

    if (this.modalDot) {
      this.modalDot.classList.toggle('active-eleven', isEleven);
    }

    const radioBrowser = document.getElementById('radioProviderBrowser');
    const radioEleven = document.getElementById('radioProviderEleven');
    if (radioBrowser) radioBrowser.checked = !isEleven;
    if (radioEleven) radioEleven.checked = isEleven;

    if (this.statusTitle) {
      if (isEleven) {
        this.statusTitle.textContent = 'ElevenLabs Active (Bella)';
      } else if (hasKey) {
        this.statusTitle.textContent = 'Default Voice Active (ElevenLabs standby)';
      } else {
        this.statusTitle.textContent = 'Default Browser Voice Active';
      }
    }
    if (this.statusSub) {
      if (isEleven) {
        this.statusSub.textContent = 'Ultra-realistic streaming voice enabled';
      } else if (hasKey) {
        this.statusSub.textContent = 'Using default offline browser voice. ElevenLabs key is saved.';
      } else {
        this.statusSub.textContent = 'Zero-setup offline speech synthesis';
      }
    }
  }
}

// --- Browser SpeechRecognition Listener with Memory Management & Inactivity Sleep ---
class VoiceRecognitionManager {
  constructor(speechManager, onIntent) {
    this.speechManager = speechManager;
    this.onIntent = onIntent;
    this.recognition = null;
    this.isListening = false;
    this.shouldKeepListening = false;
    this.restartTimeout = null;
    this.inactivityInterval = null;
    this.lastActionTime = 0;
    this.lastActionType = null;
    this.lastInteractionTime = Date.now();
    this.INACTIVITY_TIMEOUT_MS = 5 * 60 * 1000; // 5-minute auto-shutoff to protect memory & CPU

    const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
    this.SpeechRec = SpeechRec;

    if (!SpeechRec) {
      setTimeout(() => {
        const micStatus = document.getElementById('micStatusText');
        const displayEl = document.getElementById('liveTranscriptDisplay');
        if (micStatus) {
          micStatus.innerText = 'Browser Not Supported';
          micStatus.style.color = 'var(--accent-danger)';
        }
        if (displayEl) {
          displayEl.innerHTML = '⚠️ <strong>Web Speech API is not supported in this browser.</strong><br/>Please open <code>http://localhost:3000</code> in <strong>Google Chrome</strong>, <strong>Safari</strong>, or <strong>Edge</strong>.';
        }
      }, 100);
    }

    // 1. Inactivity Watchdog: automatically shut off mic after 5 minutes of silence/inactivity
    this.inactivityInterval = setInterval(() => {
      if (this.isListening) {
        const idleTime = Date.now() - this.lastInteractionTime;
        if (idleTime > this.INACTIVITY_TIMEOUT_MS) {
          this.sleep('💤 Mic paused after 5 min of inactivity to save memory. Tap mic or press M to resume.');
        }
      }
    }, 15000);

    // 2. Page Visibility Listener: pause speech recognition when browser tab is minimized or hidden
    document.addEventListener('visibilitychange', () => {
      if (document.hidden && this.isListening) {
        this.sleep('💤 Mic paused (tab in background). Tap mic or press M when you return.');
      }
    });

    // 3. User interaction listener to reset inactivity watchdog
    ['click', 'keydown', 'touchstart'].forEach(evt => {
      window.addEventListener(evt, () => this.bumpActivity(), { passive: true });
    });
  }

  bumpActivity() {
    this.lastInteractionTime = Date.now();
  }

  initRecognizer() {
    if (!this.SpeechRec) return null;

    if (this.recognition) {
      try {
        this.recognition.onstart = null;
        this.recognition.onresult = null;
        this.recognition.onerror = null;
        this.recognition.onend = null;
        this.recognition.abort();
      } catch { }
      this.recognition = null;
    }

    const rec = new this.SpeechRec();
    rec.continuous = true;
    rec.interimResults = true;
    rec.maxAlternatives = 5;
    rec.lang = 'en-US';

    rec.onstart = () => {
      this.isListening = true;
      this.bumpActivity();
      this.updateUi();
      const displayEl = document.getElementById('liveTranscriptDisplay');
      if (displayEl) {
        displayEl.innerText = '🎙️ Listening... Say "Next", "Repeat", "Stop"';
      }
    };

    rec.onresult = (event) => {
      this.bumpActivity();
      const normalize = (s) => (s || '').toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();

      for (let i = event.resultIndex; i < event.results.length; ++i) {
        const item = event.results[i];
        const transcript = item[0].transcript.trim();
        if (!transcript) continue;
        const displayEl = document.getElementById('liveTranscriptDisplay');

        let intent = parseVoiceCommand(transcript);
        let matchedTranscript = transcript;

        // Check runner-up speech hypotheses for STOP first, then any recognized command
        if (item.length > 1) {
          if (intent.action !== 'STOP') {
            for (let a = 1; a < item.length; ++a) {
              const altText = item[a].transcript.trim();
              const altIntent = parseVoiceCommand(altText);
              if (altIntent.action === 'STOP') {
                intent = altIntent;
                matchedTranscript = altText;
                break;
              }
            }
          }
          if (intent.action === 'UNKNOWN') {
            for (let a = 1; a < item.length; ++a) {
              const altText = item[a].transcript.trim();
              const altIntent = parseVoiceCommand(altText);
              if (altIntent.action !== 'UNKNOWN') {
                intent = altIntent;
                matchedTranscript = altText;
                break;
              }
            }
          }
        }

        const now = Date.now();
        const isAssistantSpeaking = Boolean(
          this.speechManager && (this.speechManager.isSpeaking || now < this.speechManager.echoDecayUntil)
        );

        // 1. High-priority STOP command: interrupts assistant mid-sentence (interim OR final)
        if (intent.action === 'STOP') {
          if (now - this.lastActionTime < 600 && this.lastActionType === 'STOP') {
            return;
          }
          if (displayEl) displayEl.innerText = `🛑 Heard: "${matchedTranscript}" [STOP]`;
          this.lastActionTime = now;
          this.lastActionType = 'STOP';
          this.onIntent(intent);
          return;
        }

        // 2. Smart echo cancellation with voice barge-in support:
        // Allow user commands while the assistant is speaking, unless the phrase is echo from what is being read aloud.
        if (isAssistantSpeaking) {
          const spokenNorm = normalize(this.speechManager?.currentSpokenText);
          const heardNorm = normalize(matchedTranscript);
          const isEcho =
            intent.action === 'UNKNOWN' ||
            (spokenNorm && heardNorm && spokenNorm.includes(heardNorm));

          if (isEcho) {
            console.log(`[Echo Cancellation] Ignored speaker output: "${transcript}"`);
            continue;
          }

          // Allow explicit multi-word navigation barge-ins immediately on interim results,
          // and all other non-echo commands once finalized.
          const isExplicitInterimBargeIn = /\b(next\s+(?:steps?|up|one)|previous\s+step|go\s+back|last\s+step|repeat\s+step|say\s+again|one\s+more\s+time)\b/i.test(matchedTranscript);
          if (!item.isFinal && !isExplicitInterimBargeIn) {
            if (displayEl) displayEl.innerText = `Listening: "${transcript}..."`;
            continue;
          }

          if (now - this.lastActionTime < 1100 && this.lastActionType === intent.action) {
            console.log(`[Debounce] Ignored duplicate barge-in ${intent.action}`);
            return;
          }
          this.lastActionTime = now;
          this.lastActionType = intent.action;
          this.speechManager.stop();
          if (displayEl) displayEl.innerText = `Heard: "${matchedTranscript}"`;
          this.onIntent(intent);
          return;
        }

        // 3. Standard command handling when assistant is quiet
        if (item.isFinal) {
          if (now - this.lastActionTime < 1100 && this.lastActionType === intent.action) {
            console.log(`[Debounce] Ignored duplicate ${intent.action}`);
            return;
          }
          this.lastActionTime = now;
          this.lastActionType = intent.action;

          if (displayEl) displayEl.innerText = `Heard: "${matchedTranscript}"`;
          this.onIntent(intent);
        } else {
          if (displayEl) displayEl.innerText = `Listening: "${transcript}..."`;
        }
      }
    };

    rec.onend = () => {
      if (this.shouldKeepListening) {
        clearTimeout(this.restartTimeout);
        this.restartTimeout = setTimeout(() => {
          if (this.shouldKeepListening && this.recognition) {
            try {
              this.recognition.start();
            } catch (err) {
              if (err.name !== 'InvalidStateError') {
                console.warn('Recognition resume error:', err);
              }
            }
          }
        }, 250);
      } else {
        this.isListening = false;
        this.updateUi();
      }
    };

    rec.onerror = (err) => {
      console.warn('Speech recognition error event:', err.error);
      const micStatus = document.getElementById('micStatusText');
      const displayEl = document.getElementById('liveTranscriptDisplay');

      if (err.error === 'not-allowed' || err.error === 'service-not-allowed') {
        this.stop();
        if (micStatus) {
          micStatus.innerText = 'Permission Blocked';
          micStatus.style.color = 'var(--accent-danger)';
        }
        if (displayEl) {
          if (window.location.protocol === 'file:') {
            displayEl.innerHTML = '⚠️ <strong>Speech disabled on file://</strong><br/>Run <code>npm start</code> and open <a href="http://localhost:3000" style="color:var(--accent-primary)">http://localhost:3000</a>';
          } else {
            displayEl.innerHTML = '⚠️ <strong>Microphone Blocked</strong>: Click the tune/lock icon 🔒 next to the URL in your address bar, set Microphone to <strong>"Allow"</strong>, and reload.';
          }
        }
      } else if (err.error === 'audio-capture') {
        this.stop();
        if (displayEl) displayEl.innerText = '⚠️ No microphone input detected on your machine.';
      } else if (err.error === 'network') {
        if (displayEl) displayEl.innerText = '⚠️ Speech network error. Retrying...';
      }
    };

    this.recognition = rec;
    return rec;
  }

  toggle() {
    if (!this.SpeechRec) {
      alert('SpeechRecognition is not supported in this browser. You can still test all voice intents using the clickable cheat-sheet buttons!');
      return;
    }
    if (this.isListening) {
      this.stop();
    } else {
      this.start();
    }
  }

  start() {
    this.bumpActivity();
    const displayEl = document.getElementById('liveTranscriptDisplay');

    if (!this.SpeechRec) {
      const msg = 'Speech recognition is not supported in this browser (e.g. Firefox). Please use Google Chrome, Safari, or Microsoft Edge.';
      if (displayEl) displayEl.innerText = `⚠️ ${msg}`;
      alert(msg);
      return;
    }

    if (window.location.protocol === 'file:') {
      if (displayEl) {
        displayEl.innerHTML = '⚠️ <strong>Microphone blocked on file://</strong><br/>Please open via <strong><a href="http://localhost:3000" style="color:var(--accent-primary)">http://localhost:3000</a></strong>';
      }
      alert('Microphone speech recognition is blocked by browser security on file:// URLs.\n\nPlease open http://localhost:3000 in Chrome or Safari.');
      return;
    }

    this.shouldKeepListening = true;
    if (!this.recognition) {
      this.initRecognizer();
    }

    if (this.recognition) {
      try {
        this.recognition.start();
        this.isListening = true;
        this.updateUi();
        if (displayEl) displayEl.innerText = 'Requesting mic access...';
      } catch (e) {
        if (e.name === 'InvalidStateError') {
          this.isListening = true;
          this.updateUi();
        } else {
          console.warn('SpeechRecognition start error:', e);
          if (displayEl) displayEl.innerText = `⚠️ Recognition failed: ${e.message || e.name}`;
        }
      }
    }
  }

  sleep(reasonText) {
    this.stop();
    if (this.app?.showCatBubble) {
      this.app.showCatBubble('Zzz... 💤', 2200);
    }
    if (this.recognition) {
      try {
        this.recognition.onstart = null;
        this.recognition.onresult = null;
        this.recognition.onerror = null;
        this.recognition.onend = null;
        this.recognition.abort();
      } catch { }
      this.recognition = null;
    }
    const micStatus = document.getElementById('micStatusText');
    const displayEl = document.getElementById('liveTranscriptDisplay');
    const micHint = document.getElementById('micHintText');
    if (micStatus) {
      micStatus.innerText = 'Mic paused (Kitty sleeping)';
      micStatus.style.color = '';
    }
    if (micHint) {
      micHint.innerText = 'Wake up Kitty to resume';
    }
    if (displayEl && reasonText) {
      displayEl.innerText = reasonText;
    }
  }

  stop() {
    this.shouldKeepListening = false;
    clearTimeout(this.restartTimeout);
    this.isListening = false;
    if (this.recognition) {
      try {
        this.recognition.stop();
      } catch { }
    }
    this.updateUi();
  }

  updateUi() {
    const micBtn = document.getElementById('btnToggleMic');
    const micStatus = document.getElementById('micStatusText');
    const micHint = document.getElementById('micHintText');

    if (this.isListening) {
      if (micBtn) micBtn.classList.add('active');
      if (micStatus) {
        micStatus.innerText = 'Listening Continuously (Kitty awake!)';
        micStatus.style.color = 'var(--terracotta)';
      }
      if (micHint) micHint.innerText = 'Tap Kitty to pause listening';
    } else {
      if (micBtn) micBtn.classList.remove('active');
      if (micStatus) {
        micStatus.innerText = 'Mic off (Kitty sleeping)';
        micStatus.style.color = '';
      }
      if (micHint) micHint.innerText = 'Wake up Kitty to listen';
    }
  }
}

// --- Kitchen Timer Manager ---
class KitchenTimerManager {
  constructor(app) {
    this.app = app;
    this.timers = [];
    this.timerInterval = null;
    this.alarmLoopTimer = null;
    this.container = document.getElementById('activeTimersContainer');
    this.listEl = document.getElementById('activeTimersList');
  }

  createTimer(durationSeconds, label = 'Timer', stepId = null) {
    if (!durationSeconds || durationSeconds <= 0) return null;

    // Deduplication guard: ignore duplicate timer creation within 3 seconds
    const now = Date.now();
    if (this.lastCreatedTime && (now - this.lastCreatedTime < 3000) && this.lastCreatedDuration === durationSeconds && this.lastCreatedStepId === stepId) {
      console.log('[Timer Guard] Ignored duplicate timer creation within 3 seconds.');
      return null;
    }
    this.lastCreatedTime = now;
    this.lastCreatedDuration = durationSeconds;
    this.lastCreatedStepId = stepId;

    const id = 'timer_' + Date.now() + '_' + Math.floor(Math.random() * 1000);
    const timer = {
      id,
      label,
      durationSeconds,
      remainingSeconds: durationSeconds,
      endTime: now + durationSeconds * 1000,
      status: 'running',
      stepId
    };

    this.timers.push(timer);
    this.startTicker();
    this.render();

    const readable = this.formatDurationReadable(durationSeconds);
    const isStepTimer = label && label.toLowerCase().startsWith('step ');
    const cleanSpokenName = (label && label !== 'Timer' && !isStepTimer) ? `${label} ` : '';
    this.app.speech.speak(`${readable} ${cleanSpokenName}timer started.`);
    this.app.recordAudit(`⏱️ Timer started: "${label}" (${readable})`);
    return timer;
  }

  startTicker() {
    if (this.timerInterval) return;
    this.timerInterval = setInterval(() => {
      this.tick();
    }, 1000);
  }

  stopTickerIfIdle() {
    if (this.timers.length === 0) {
      clearInterval(this.timerInterval);
      this.timerInterval = null;
    }
  }

  tick() {
    const now = Date.now();
    let hasRinging = false;

    this.timers.forEach(t => {
      if (t.status === 'running') {
        t.remainingSeconds = Math.max(0, Math.round((t.endTime - now) / 1000));
        if (t.remainingSeconds <= 0) {
          t.status = 'ringing';
          this.onTimerCompleted(t);
        }
      }
      if (t.status === 'ringing') {
        hasRinging = true;
      }
    });

    if (hasRinging) {
      this.startAlarmLoop();
    } else {
      this.stopAlarmLoop();
    }

    this.render();
  }

  onTimerCompleted(timer) {
    const readable = this.formatDurationReadable(timer.durationSeconds);
    const name = timer.label && timer.label !== 'Timer' ? timer.label : `${readable}`;
    this.app.recordAudit(`🔔 Timer finished: "${name}"`);
    this.app.speech.speak(`Ding! Your ${name} timer is done!`);
    this.app.soundEffects.playAlarm();
  }

  startAlarmLoop() {
    if (this.alarmLoopTimer) return;
    this.alarmLoopTimer = setInterval(() => {
      this.app.soundEffects.playAlarm();
    }, 1800);
  }

  stopAlarmLoop() {
    if (this.alarmLoopTimer) {
      clearInterval(this.alarmLoopTimer);
      this.alarmLoopTimer = null;
    }
  }

  stopRingingTimers() {
    let stoppedAny = false;
    this.timers.forEach(t => {
      if (t.status === 'ringing') {
        t.status = 'completed';
        stoppedAny = true;
      }
    });
    this.timers = this.timers.filter(t => t.status !== 'completed');
    this.stopAlarmLoop();
    this.stopTickerIfIdle();
    this.render();
    return stoppedAny;
  }

  cancelTimer(timerId = null, speakAnnouncement = true) {
    if (!timerId) {
      if (this.timers.length === 0) {
        if (speakAnnouncement) this.app.speech.speak('There are no active timers to cancel.');
        return;
      }
      const removed = this.timers.pop();
      if (speakAnnouncement) {
        const isStep = removed.label && removed.label.toLowerCase().startsWith('step ');
        const name = (removed.label && removed.label !== 'Timer' && !isStep) ? `${removed.label} timer` : 'timer';
        this.app.speech.speak(`${name} cancelled.`);
      }
      this.app.recordAudit(`⏱️ Timer cancelled: "${removed.label}"`);
    } else {
      const idx = this.timers.findIndex(t => t.id === timerId);
      if (idx !== -1) {
        const [removed] = this.timers.splice(idx, 1);
        if (speakAnnouncement) {
          const isStep = removed.label && removed.label.toLowerCase().startsWith('step ');
          const name = (removed.label && removed.label !== 'Timer' && !isStep) ? `${removed.label} timer` : 'timer';
          this.app.speech.speak(`${name} cancelled.`);
        }
        this.app.recordAudit(`⏱️ Timer cancelled: "${removed.label}"`);
      }
    }
    this.stopAlarmLoop();
    this.stopTickerIfIdle();
    this.render();
  }

  checkTimer() {
    const active = this.timers.filter(t => t.status === 'running' || t.status === 'paused');
    if (active.length === 0) {
      this.app.speech.speak('You do not have any active timers running right now.');
      return;
    }

    if (active.length === 1) {
      const t = active[0];
      const rem = this.formatDurationReadable(t.remainingSeconds);
      const name = t.label && t.label !== 'Timer' ? `${t.label} timer` : 'timer';
      this.app.speech.speak(`There is ${rem} remaining on your ${name}.`);
    } else {
      const summaries = active.map(t => {
        const rem = this.formatDurationReadable(t.remainingSeconds);
        return `${t.label}: ${rem}`;
      });
      this.app.speech.speak(`You have ${active.length} active timers: ${summaries.join(', ')}.`);
    }
  }

  togglePause(timerId) {
    const t = this.timers.find(x => x.id === timerId);
    if (!t) return;
    if (t.status === 'running') {
      t.status = 'paused';
    } else if (t.status === 'paused') {
      t.status = 'running';
      t.endTime = Date.now() + t.remainingSeconds * 1000;
    }
    this.render();
  }

  formatTimeDigital(totalSecs) {
    const m = Math.floor(totalSecs / 60);
    const s = totalSecs % 60;
    const h = Math.floor(m / 60);
    if (h > 0) {
      const remM = m % 60;
      return `${h}:${String(remM).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
    }
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }

  formatDurationReadable(secs) {
    if (secs < 60) return `${secs} second${secs === 1 ? '' : 's'}`;
    const m = Math.floor(secs / 60);
    const s = secs % 60;
    const h = Math.floor(m / 60);
    const remM = m % 60;

    const parts = [];
    if (h > 0) parts.push(`${h} hour${h === 1 ? '' : 's'}`);
    if (remM > 0) parts.push(`${remM} minute${remM === 1 ? '' : 's'}`);
    if (s > 0) parts.push(`${s} second${s === 1 ? '' : 's'}`);
    return parts.join(' and ') || '0 seconds';
  }

  render() {
    if (!this.container || !this.listEl) return;
    if (this.timers.length === 0) {
      this.container.hidden = true;
      this.listEl.innerHTML = '';
      return;
    }

    this.container.hidden = false;
    this.listEl.innerHTML = this.timers.map(t => {
      const isRinging = t.status === 'ringing';
      const isPaused = t.status === 'paused';
      const timeDisplay = isRinging ? 'DONE!' : this.formatTimeDigital(t.remainingSeconds);

      return `
        <div class="timer-card ${isRinging ? 'is-ringing' : ''}" data-id="${t.id}">
          <div class="timer-info">
            <span class="timer-name">${t.label}</span>
            <span class="timer-time">${timeDisplay}</span>
          </div>
          <div class="timer-actions">
            ${isRinging ? `
              <button class="btn-timer-action btn-timer-stop" data-action="stop" data-id="${t.id}">Stop</button>
            ` : `
              <button class="btn-timer-action" data-action="toggle" data-id="${t.id}">
                ${isPaused ? 'Resume' : 'Pause'}
              </button>
              <button class="btn-timer-action" data-action="cancel" data-id="${t.id}" title="Cancel timer">✕</button>
            `}
          </div>
        </div>
      `;
    }).join('');

    this.listEl.querySelectorAll('.btn-timer-action').forEach(btn => {
      btn.addEventListener('click', (e) => {
        const id = e.currentTarget.dataset.id;
        const action = e.currentTarget.dataset.action;
        if (action === 'stop') {
          this.stopRingingTimers();
        } else if (action === 'toggle') {
          this.togglePause(id);
        } else if (action === 'cancel') {
          this.cancelTimer(id, false);
        }
      });
    });
  }
}

// --- App State & UI Bindings ---
class RecipeApp {
  constructor() {
    this.soundEffects = new WebAudioEffects();
    this.speech = new SpeechManager();
    this.voiceRecognition = new VoiceRecognitionManager(this.speech, (intent) => this.handleVoiceIntent(intent));
    this.voiceRecognition.app = this;
    this.timerManager = new KitchenTimerManager(this);
    this.voiceSettings = new VoiceSettingsModalManager(this.speech, this);
    this.catBubbleTimer = null;

    // Core State Machine variables
    this.status = 'IDLE';
    this.recipe = null;
    this.currentStepIndex = -1;
    this.history = [];

    this.bindEvents();
    if (!this.checkUrlHashForRecipe()) {
      this.loadSampleRecipe();
    }
  }

  checkUrlHashForRecipe() {
    const hash = window.location.hash;
    if (!hash) return false;

    if (hash.startsWith('#recipe=')) {
      try {
        const raw = decodeURIComponent(hash.slice(8));
        const recipe = parseRecipeFromPlainText(raw);
        if (recipe && recipe.steps.length > 0) {
          this.recordAudit(`Loaded recipe from bookmarklet: ${recipe.title}`);
          this.loadRecipe(recipe);
          window.history.replaceState(null, '', window.location.pathname);
          return true;
        }
      } catch (e) {
        console.warn('Failed to load recipe from hash:', e);
      }
    } else if (hash.startsWith('#url=')) {
      const targetUrl = decodeURIComponent(hash.slice(5));
      if (targetUrl) {
        window.history.replaceState(null, '', window.location.pathname);
        this.fetchRecipeFromUrl(targetUrl);
        return true;
      }
    }
    return false;
  }

  bindEvents() {
    // Protocol warning check for browser security on file://
    if (window.location.protocol === 'file:') {
      const banner = document.getElementById('fileProtocolWarning');
      if (banner) banner.style.display = 'block';
    }

    // Navigation buttons
    const nextBtn = document.getElementById('btnNextStep');
    if (nextBtn) {
      nextBtn.addEventListener('click', () => {
        try { this.soundEffects.playClick(); } catch { }
        // Auto-engage voice mode on first user interaction if not listening yet
        if (this.voiceRecognition && !this.voiceRecognition.isListening && window.location.protocol !== 'file:') {
          try {
            this.voiceRecognition.start();
          } catch (e) {
            console.warn('Voice auto-start failed:', e);
          }
        }
        this.next_step();
      });
    }

    const prevBtn = document.getElementById('btnPrevStep');
    if (prevBtn) {
      prevBtn.addEventListener('click', () => {
        try { this.soundEffects.playClick(); } catch { }
        this.previous_step();
      });
    }

    const repeatBtn = document.getElementById('btnRepeatStep');
    if (repeatBtn) {
      repeatBtn.addEventListener('click', () => {
        try { this.soundEffects.playClick(); } catch { }
        this.repeat_step();
      });
    }

    const stopBtn = document.getElementById('btnStopSpeech');
    if (stopBtn) {
      stopBtn.addEventListener('click', () => {
        try { this.soundEffects.playClick(); } catch { }
        this.handleVoiceIntent({ action: 'STOP', rawTranscript: 'Manual Stop Button' });
      });
    }

    // Mic Toggle (Button & Subtitle Hint)
    const toggleMic = () => {
      if (!this.voiceRecognition.isListening) {
        // Randomly choose between a sweet meow, friendly chirp, or cozy purr
        const wakeVariants = [
          { sound: () => this.soundEffects.playMeow(), text: 'Meow! 🐾' },
          { sound: () => this.soundEffects.playChirp(), text: 'Mrrp! ✨' },
          { sound: () => this.soundEffects.playPurr(), text: 'Purrr... 💕' },
          { sound: () => this.soundEffects.playChirp(), text: 'Prrr! 🐾' }
        ];
        const chosen = wakeVariants[Math.floor(Math.random() * wakeVariants.length)];
        chosen.sound();
        this.showCatBubble(chosen.text, 2200);
      } else {
        this.soundEffects.playPurr();
        this.showCatBubble('Zzz... 💤', 1800);
      }
      this.voiceRecognition.toggle();
    };
    document.getElementById('btnToggleMic').addEventListener('click', toggleMic);
    const micHint = document.getElementById('micHintText');
    if (micHint) micHint.addEventListener('click', toggleMic);

    // Direct Browser Mic Permission Request & Diagnostic Helper
    const forceBtn = document.getElementById('btnForceMicPrompt');
    const diagBox = document.getElementById('diagnosticInfo');

    if (forceBtn && diagBox) {
      forceBtn.addEventListener('click', async () => {
        diagBox.style.display = 'block';
        diagBox.innerHTML = '<span style="color:var(--accent-info)">[Running Voice Diagnostics...]</span><br/>';

        // 1. Origin & Protocol check
        const isFile = window.location.protocol === 'file:';
        diagBox.innerHTML += `• Protocol: <code>${window.location.protocol}//</code> ${isFile ? '<strong style="color:var(--accent-danger)">❌ BLOCKED on file:// (Must run npm start & open http://localhost:3000)</strong>' : '<strong style="color:var(--accent-secondary)">✅ OK (Valid Web Origin)</strong>'}<br/>`;

        // 2. Web Speech Recognition API check
        const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
        diagBox.innerHTML += `• Speech Engine: ${SpeechRec ? '<strong style="color:var(--accent-secondary)">✅ SpeechRecognition Available</strong>' : '<strong style="color:var(--accent-danger)">❌ Missing (Firefox/Unsupported)</strong>'}<br/>`;

        // 3. MediaDevices API
        if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
          diagBox.innerHTML += `• Audio Devices API: <strong style="color:var(--accent-danger)">❌ navigator.mediaDevices is undefined</strong><br/>`;
          return;
        }

        // 4. Permission query if available
        if (navigator.permissions && navigator.permissions.query) {
          try {
            const p = await navigator.permissions.query({ name: 'microphone' });
            const pColor = p.state === 'granted' ? 'var(--accent-secondary)' : (p.state === 'denied' ? 'var(--accent-danger)' : 'var(--accent-primary)');
            diagBox.innerHTML += `• Permission Query State: <strong style="color:${pColor}">${p.state.toUpperCase()}</strong><br/>`;
          } catch (e) {
            diagBox.innerHTML += `• Permission Query: ${e.message}<br/>`;
          }
        }

        // 5. Explicitly invoke getUserMedia to trigger the browser prompt
        try {
          diagBox.innerHTML += `• Requesting <code>getUserMedia({ audio: true })</code>...<br/>`;
          const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
          const track = stream.getAudioTracks()[0];
          diagBox.innerHTML += `• Audio Device: <strong style="color:var(--accent-secondary)">✅ ${track ? track.label || 'Default Microphone' : 'Active'}</strong><br/>`;
          track.stop();
          diagBox.innerHTML += `<strong style="color:var(--accent-secondary)">🎉 Permission GRANTED! Starting voice recognition now...</strong><br/>`;
          this.voiceRecognition.start();
        } catch (err) {
          console.error('Diagnostic mic error:', err);
          diagBox.innerHTML += `• Browser Result: <strong style="color:var(--accent-danger)">${err.name}</strong> - ${err.message}<br/>`;

          if (err.name === 'NotAllowedError') {
            diagBox.innerHTML += `<br/>👉 <strong>HOW TO UNBLOCK:</strong><br/>1. Look at the top of your browser directly to the left of <strong>localhost:3000</strong>.<br/>2. Click the <strong>tune / sliders icon 🔒</strong> in the address bar.<br/>3. Switch <strong>Microphone</strong> from <em>Block</em> to <strong>Allow</strong>.<br/>4. Refresh the page (⌘+R).`;
          } else if (err.name === 'NotFoundError') {
            diagBox.innerHTML += `<br/>👉 <strong>HOW TO FIX:</strong> No microphone input device was detected on your machine. Please plug in or select a microphone in macOS System Settings.`;
          }
        }
      });
    }

    // Keyboard shortcuts:
    // 'm' -> toggle mic
    // Space or Escape or 's' -> instantly STOP speech
    // ArrowRight / ArrowLeft -> next / previous step
    window.addEventListener('keydown', (e) => {
      if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA' || e.target.tagName === 'SELECT')) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === 'm' || e.key === 'M') {
        toggleMic();
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        this.next_step();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        this.previous_step();
      } else if (e.key === ' ' || e.key === 'Escape' || e.key === 's' || e.key === 'S') {
        if (this.speech && (this.speech.isSpeaking || window.speechSynthesis?.speaking || window.speechSynthesis?.pending)) {
          e.preventDefault();
          this.handleVoiceIntent({ action: 'STOP', rawTranscript: 'Keyboard Stop' });
        }
      }
    });

    // Voice Cheat Sheet Pills (Clickable testing)
    document.querySelectorAll('.voice-chip').forEach(chip => {
      chip.addEventListener('click', (e) => {
        const cmd = e.target.dataset.cmd;
        document.getElementById('liveTranscriptDisplay').innerText = `Simulated Voice: "${cmd}"`;
        const intent = parseVoiceCommand(cmd);
        this.handleVoiceIntent(intent);
      });
    });

    // Loader Tabs & Recipe Input Modes
    const tabUrl = document.getElementById('tabUrlMode');
    const tabText = document.getElementById('tabTextMode');
    const urlContainer = document.getElementById('urlModeContainer');
    const textContainer = document.getElementById('textModeContainer');

    this.switchLoaderTab = (mode) => {
      if (mode === 'url') {
        tabUrl?.classList.add('active');
        tabUrl?.setAttribute('aria-selected', 'true');
        tabText?.classList.remove('active');
        tabText?.setAttribute('aria-selected', 'false');
        if (urlContainer) urlContainer.hidden = false;
        if (textContainer) textContainer.hidden = true;
      } else {
        tabText?.classList.add('active');
        tabText?.setAttribute('aria-selected', 'true');
        tabUrl?.classList.remove('active');
        tabUrl?.setAttribute('aria-selected', 'false');
        if (urlContainer) urlContainer.hidden = true;
        if (textContainer) textContainer.hidden = false;
        document.getElementById('recipeTextInput')?.focus();
      }
    };

    tabUrl?.addEventListener('click', () => {
      this.clearLoaderFeedback();
      this.switchLoaderTab('url');
    });
    tabText?.addEventListener('click', () => {
      this.clearLoaderFeedback();
      this.switchLoaderTab('text');
    });

    // URL Loading
    const urlInput = document.getElementById('recipeUrlInput');
    document.getElementById('btnLoadUrl')?.addEventListener('click', () => {
      const url = urlInput?.value.trim();
      if (!url) {
        this.showLoaderFeedback('Enter a recipe URL to import.', 'error');
        urlInput?.focus();
        return;
      }
      this.clearLoaderFeedback();
      this.fetchRecipeFromUrl(url);
    });
    urlInput?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        const url = urlInput?.value.trim();
        if (url) {
          this.clearLoaderFeedback();
          this.fetchRecipeFromUrl(url);
        }
      }
    });

    // Plain Text Recipe Loading
    document.getElementById('btnLoadText')?.addEventListener('click', () => {
      const text = document.getElementById('recipeTextInput')?.value.trim();
      if (!text) {
        this.showLoaderFeedback('Paste some recipe text or instructions first.', 'error');
        return;
      }
      try {
        const recipe = parseRecipeFromPlainText(text);
        if (recipe) {
          this.clearLoaderFeedback();
          this.recordAudit(`Loaded custom recipe: ${recipe.title}`);
          this.loadRecipe(recipe);
        }
      } catch (err) {
        this.showLoaderFeedback(err.message || 'Could not parse a recipe from the pasted text.', 'error');
      }
    });
  }

  showLoaderFeedback(message, type = 'info') {
    const el = document.getElementById('loaderFeedback');
    if (!el) return;
    el.textContent = message;
    el.className = `loader-feedback is-${type}`;
    el.hidden = false;
  }

  clearLoaderFeedback() {
    const el = document.getElementById('loaderFeedback');
    if (!el) return;
    el.textContent = '';
    el.hidden = true;
  }

  showCatBubble(text, durationMs = 2200) {
    const bubble = document.getElementById('catBubble');
    if (!bubble) return;
    bubble.innerText = text;
    bubble.classList.add('visible');
    clearTimeout(this.catBubbleTimer);
    this.catBubbleTimer = setTimeout(() => {
      bubble.classList.remove('visible');
    }, durationMs);
  }

  // --- Core State Machine Transitions ---
  loadRecipe(recipeData) {
    this.speech.stop();
    const recipe = JSON.parse(JSON.stringify(recipeData));
    if (recipe.title) recipe.title = cleanText(recipe.title);
    if (recipe.description) recipe.description = cleanText(recipe.description);
    if (Array.isArray(recipe.steps)) {
      recipe.steps.forEach(s => {
        if (s.instruction) s.instruction = cleanText(s.instruction);
      });
    }
    if (Array.isArray(recipe.ingredients)) {
      recipe.ingredients.forEach(i => {
        if (i.name) i.name = cleanText(i.name);
        if (i.notes) i.notes = cleanText(i.notes);
        if (i.group) i.group = cleanText(i.group);
      });
    }
    this.recipe = recipe;
    this.currentStepIndex = -1;
    this.status = 'READY';
    this.recordAudit(`Loaded recipe: "${this.recipe.title}" (${this.recipe.steps.length} steps)`);
    this.render();
  }

  next_step() {
    if (!this.recipe) return;

    if (this.status === 'READY' || this.status === 'COMPLETED' || this.currentStepIndex === -1) {
      const wasCompleted = this.status === 'COMPLETED';
      this.currentStepIndex = 0;
      this.status = 'READING_STEP';
      this.recordAudit(wasCompleted ? `Restarted recipe at step 1.` : `Started recipe at step 1.`);
    } else if (this.currentStepIndex >= this.recipe.steps.length - 1) {
      this.status = 'COMPLETED';
      this.recordAudit(`Finished recipe! All steps completed.`);
      this.showCatBubble('Purr-fect! 🎉', 4500);
      this.speech.speak('Congrats! Enjoy your meal!');
      this.render();
      return;
    } else {
      this.currentStepIndex += 1;
      this.status = 'READING_STEP';
      this.recordAudit(`Advanced to step ${this.currentStepIndex + 1}.`);
    }

    this.render();
    this.speakCurrentStep();
  }

  previous_step() {
    if (!this.recipe || this.currentStepIndex <= 0) {
      this.currentStepIndex = 0;
      this.repeat_step();
      return;
    }

    this.currentStepIndex -= 1;
    this.status = 'READING_STEP';
    this.recordAudit(`Moved back to step ${this.currentStepIndex + 1}.`);
    this.render();
    this.speakCurrentStep();
  }

  repeat_step() {
    if (!this.recipe) return;
    if (this.currentStepIndex === -1) {
      this.next_step();
      return;
    }
    this.status = 'READING_STEP';
    this.recordAudit(`Repeating step ${this.currentStepIndex + 1}.`);
    this.render();
    this.speakCurrentStep();
  }

  jump_to_step(stepNumber) {
    if (!this.recipe) return;
    const targetIdx = stepNumber - 1;
    if (targetIdx < 0 || targetIdx >= this.recipe.steps.length) {
      this.speech.speak(`Step ${stepNumber} does not exist in this recipe.`);
      return;
    }
    // Prevent acoustic loop if already reading or on this step
    if (this.currentStepIndex === targetIdx && (this.status === 'READING_STEP' || this.speech.isSpeaking)) {
      console.log(`[Jump Guard] Already on step ${stepNumber}, ignoring redundant jump.`);
      return;
    }
    this.currentStepIndex = targetIdx;
    this.status = 'READING_STEP';
    this.recordAudit(`Jumped to step ${stepNumber}.`);
    this.render();
    this.speakCurrentStep();
  }

  query_ingredient(name) {
    if (!this.recipe) return;
    const cleanName = name.toLowerCase().trim();
    const found = this.recipe.ingredients.find(i =>
      i.name.toLowerCase().includes(cleanName) || cleanName.includes(i.name.toLowerCase())
    );

    if (found) {
      const spoken = formatIngredientForVoice(found, 1.0);
      const text = `You need ${spoken}.`;
      this.recordAudit(`Queried "${name}": ${text}`);
      this.speech.speak(text);
    } else {
      const text = `I could not find ${name} in the ingredients list.`;
      this.recordAudit(`Queried "${name}": Not found.`);
      this.speech.speak(text);
    }
  }

  speakCurrentStep() {
    const step = this.recipe.steps[this.currentStepIndex];
    if (!step) return;

    const textToSpeak = `Step ${step.id}. ${expandTextForSpeech(cleanText(step.instruction))}`;
    this.speech.speak(textToSpeak, () => {
      this.status = 'AWAITING_INPUT';
      this.updateStatusBadge();
    });
  }

  handleVoiceIntent(intent) {
    this.recordAudit(`Voice command: [${intent.action}] "${intent.rawTranscript}"`);

    switch (intent.action) {
      case 'STOP':
        const stoppedTimer = this.timerManager?.stopRingingTimers();
        this.speech.stop();
        this.status = 'AWAITING_INPUT';
        this.updateStatusBadge();
        if (stoppedTimer) {
          this.recordAudit(`🔔 Timer alarm silenced.`);
        }
        this.recordAudit(`🛑 Stopped speaking (Voice: "${intent.rawTranscript}")`);
        const liveEl = document.getElementById('liveTranscriptDisplay');
        if (liveEl) liveEl.innerText = '🛑 Stopped. Ready for next command.';
        break;
      case 'SET_TIMER':
        if (intent.payload?.durationSeconds) {
          this.timerManager?.createTimer(
            intent.payload.durationSeconds,
            intent.payload.timerLabel || 'Timer'
          );
        } else {
          // Contextual step timer: "set the timer", "start timer" without explicit seconds
          let startedStepTimer = false;
          if (this.recipe && this.recipe.steps && this.currentStepIndex >= 0 && this.recipe.steps[this.currentStepIndex]) {
            const currentStep = this.recipe.steps[this.currentStepIndex];
            const detected = extractStepTimers(currentStep.instruction);
            if (detected.length > 0) {
              this.timerManager?.createTimer(
                detected[0].durationSeconds,
                `Step ${currentStep.id} (${detected[0].label})`,
                currentStep.id
              );
              startedStepTimer = true;
            }
          }
          if (!startedStepTimer) {
            this.speech.speak('How long should I set the timer for? Please specify a duration, like 10 minutes.');
          }
        }
        break;
      case 'CHECK_TIMER':
        this.timerManager?.checkTimer();
        break;
      case 'CANCEL_TIMER':
        this.timerManager?.cancelTimer();
        break;
      case 'NEXT_STEP':
        this.next_step();
        break;
      case 'PREVIOUS_STEP':
        this.previous_step();
        break;
      case 'REPEAT_STEP':
        this.repeat_step();
        break;
      case 'JUMP_TO_STEP':
        if (intent.payload?.stepIndex) this.jump_to_step(intent.payload.stepIndex);
        break;
      case 'QUERY_INGREDIENT':
        if (intent.payload?.ingredientName) this.query_ingredient(intent.payload.ingredientName);
        break;
      case 'LIST_INGREDIENTS':
        if (this.recipe) {
          const summary = `This recipe has ${this.recipe.ingredients.length} ingredients, including ${this.recipe.ingredients.slice(0, 3).map(i => i.name).join(', ')}.`;
          this.speech.speak(summary);
        }
        break;
      default:
        console.log('Unrecognized voice intent:', intent.rawTranscript);
    }
  }

  updateStatusBadge(status = this.status) {
    const badge = document.getElementById('stateStatusBadge');
    if (!badge) return;
    const labels = {
      'IDLE': 'Ready',
      'READY': 'Ready',
      'READING_STEP': 'Reading step',
      'AWAITING_INPUT': 'Listening for commands',
      'COMPLETED': 'Finished'
    };
    badge.innerText = labels[status] || status;
  }

  // --- Rendering UI Updates ---
  render() {
    if (!this.recipe) return;

    // Header & Meta: Render clean cooking metrics under title - no blog fluff
    document.getElementById('recipeTitleDisplay').innerText = this.recipe.title;

    const descEl = document.getElementById('recipeDescDisplay');
    if (descEl) {
      const metaParts = [];
      if (this.recipe.prepTimeMinutes) metaParts.push(`Prep: ${this.recipe.prepTimeMinutes}m`);
      if (this.recipe.cookTimeMinutes) metaParts.push(`Cook: ${this.recipe.cookTimeMinutes}m`);
      if (this.recipe.totalTimeMinutes) metaParts.push(`Total: ${this.recipe.totalTimeMinutes}m`);
      metaParts.push(`${this.recipe.steps.length} guided steps`);
      descEl.innerText = `⏱️ ${metaParts.join(' • ')}`;
    }

    const servingCount = this.recipe.currentServings;
    document.getElementById('servingsDisplay').innerText = `${servingCount} ${servingCount === 1 ? 'Serving' : 'Servings'}`;
    this.updateStatusBadge();

    // Render Ingredients List
    const ingListEl = document.getElementById('ingredientsList');
    document.getElementById('ingredientCount').innerText = `${this.recipe.ingredients.length} items`;
    ingListEl.innerHTML = '';

    // Group ingredients by their .group (preserving order)
    const sections = [];
    let currentSection = null;

    this.recipe.ingredients.forEach(ing => {
      const groupName = ing.group ? ing.group.trim() : '';
      if (!currentSection || currentSection.title !== groupName) {
        currentSection = { title: groupName, items: [] };
        sections.push(currentSection);
      }
      currentSection.items.push(ing);
    });

    sections.forEach(section => {
      const sectionEl = document.createElement('div');
      sectionEl.className = 'ingredient-section';

      if (section.title) {
        const titleEl = document.createElement('h4');
        titleEl.className = 'ingredient-group-title';
        titleEl.innerText = section.title;
        sectionEl.appendChild(titleEl);
      }

      const ul = document.createElement('ul');
      ul.className = 'ingredient-grid';

      section.items.forEach(ing => {
        const li = document.createElement('li');
        li.className = 'ingredient-item';

        const checkbox = document.createElement('input');
        checkbox.type = 'checkbox';
        checkbox.addEventListener('change', () => li.classList.toggle('checked', checkbox.checked));

        const span = document.createElement('span');
        span.className = 'ingredient-text';

        const qtyStr = ing.quantity !== null ? formatQuantityFraction(ing.quantity) : '';
        const unitStr = ing.unit ? ` ${ing.unit}` : '';

        let cleanName = (ing.name || '').trim()
          .replace(/&#39;|&apos;/g, "'")
          .replace(/&quot;/g, '"')
          .replace(/&amp;/g, '&')
          .replace(/&lt;/g, '<')
          .replace(/&gt;/g, '>');

        let cleanNotes = (ing.notes || '').trim()
          .replace(/&#39;|&apos;/g, "'")
          .replace(/&quot;/g, '"')
          .replace(/&amp;/g, '&')
          .replace(/&lt;/g, '<')
          .replace(/&gt;/g, '>');

        // If cleanName ends with a parenthetical and cleanNotes is empty, extract it client-side
        if (!cleanNotes && cleanName.endsWith(')')) {
          let depth = 0;
          for (let i = cleanName.length - 1; i >= 0; i--) {
            if (cleanName[i] === ')') depth++;
            else if (cleanName[i] === '(') {
              depth--;
              if (depth === 0) {
                let startIdx = i;
                while (startIdx > 0 && (cleanName[startIdx - 1] === '(' || (cleanName[startIdx - 1] === ' ' && startIdx > 1 && cleanName[startIdx - 2] === '('))) {
                  startIdx--;
                }
                cleanNotes = cleanName.slice(startIdx).trim();
                cleanName = cleanName.slice(0, startIdx).trim();
                break;
              }
            }
          }
        }

        // Clean dangling punctuation or open parens from cleanName
        cleanName = cleanName.replace(/[,;:\-\s(]+$/, '').replace(/^[\s(]+/, '').trim();

        // Clean outer parens and leading punctuation from notes
        if (cleanNotes) {
          let stripped = true;
          while (stripped && cleanNotes.startsWith('(') && cleanNotes.endsWith(')')) {
            let depth = 0;
            let matchedEnd = false;
            for (let i = 0; i < cleanNotes.length; i++) {
              if (cleanNotes[i] === '(') depth++;
              else if (cleanNotes[i] === ')') {
                depth--;
                if (depth === 0) {
                  if (i === cleanNotes.length - 1) matchedEnd = true;
                  break;
                }
              }
            }
            if (matchedEnd) {
              cleanNotes = cleanNotes.slice(1, -1).trim();
            } else {
              stripped = false;
            }
          }
          cleanNotes = cleanNotes.replace(/^[,;:\-\s]+/, '').trim();
          while (cleanNotes.startsWith('(') && cleanNotes.endsWith(')')) {
            cleanNotes = cleanNotes.slice(1, -1).trim();
          }
        }

        let notesStr = '';
        if (cleanNotes) {
          notesStr = ` <em class="ingredient-notes">${cleanNotes}</em>`;
        }

        const space = (qtyStr || unitStr) ? ' ' : '';
        span.innerHTML = `<span class="ingredient-qty">${qtyStr}${unitStr}</span>${space}<span class="ingredient-name">${cleanName}</span>${notesStr}`;

        li.appendChild(checkbox);
        li.appendChild(span);
        ul.appendChild(li);
      });

      sectionEl.appendChild(ul);
      ingListEl.appendChild(sectionEl);
    });

    // Render Step Reader
    const stepCounterEl = document.getElementById('stepCounterDisplay');
    const instructionEl = document.getElementById('stepInstructionText');
    const progressBar = document.getElementById('stepProgressBar');
    const nextBtn = document.getElementById('btnNextStep');

    if (this.currentStepIndex === -1) {
      if (stepCounterEl) stepCounterEl.innerText = `Ready • ${this.recipe.steps.length} Steps Total`;
      if (instructionEl) instructionEl.innerText = `Click "Start recipe" or say "Next" to begin Step 1.`;
      if (progressBar) progressBar.style.width = '0%';
      if (nextBtn) nextBtn.innerHTML = '<span>Start recipe</span><svg><use href="#icon-forward"></use></svg>';
    } else if (this.status === 'COMPLETED') {
      if (stepCounterEl) stepCounterEl.innerText = 'Completed! 🎉';
      if (instructionEl) instructionEl.innerHTML = `<div class="completed-banner"><h2>All Done!</h2></div>`;
      if (progressBar) progressBar.style.width = '100%';
      if (nextBtn) nextBtn.innerHTML = '<span>Restart</span><svg><use href="#icon-repeat"></use></svg>';
    } else {
      const step = this.recipe.steps[this.currentStepIndex];
      if (stepCounterEl) stepCounterEl.innerText = `Step ${step.id} of ${this.recipe.steps.length}`;
      if (instructionEl) instructionEl.innerText = cleanText(step.instruction);

      const pct = Math.round(((this.currentStepIndex + 1) / this.recipe.steps.length) * 100);
      if (progressBar) progressBar.style.width = `${pct}%`;

      const isFinal = this.currentStepIndex === this.recipe.steps.length - 1;
      if (nextBtn) {
        nextBtn.innerHTML = `<span>${isFinal ? 'Finish recipe' : 'Next step'}</span><svg><use href="#icon-forward"></use></svg>`;
      }
    }

    document.getElementById('btnToggleMic')?.classList.toggle('celebrating', this.status === 'COMPLETED');

    // Render detected step timer suggestions
    const timerSuggestionContainer = document.getElementById('stepTimerSuggestion');
    const timerChipsContainer = document.getElementById('stepTimerChips');
    if (timerSuggestionContainer && timerChipsContainer) {
      if (this.status !== 'COMPLETED' && this.currentStepIndex >= 0 && this.recipe.steps[this.currentStepIndex]) {
        const currentStep = this.recipe.steps[this.currentStepIndex];
        const detected = extractStepTimers(currentStep.instruction);
        if (detected.length > 0) {
          timerChipsContainer.innerHTML = detected.map(d => `
            <button class="btn-step-timer" data-seconds="${d.durationSeconds}" data-label="Step ${currentStep.id} (${d.label})" title="Start a ${d.label} timer for Step ${currentStep.id}">
              <svg><use href="#icon-timer"></use></svg>
              <span>${d.label} timer</span>
            </button>
          `).join('');
          timerChipsContainer.querySelectorAll('.btn-step-timer').forEach(b => {
            b.addEventListener('click', (e) => {
              const sec = parseInt(e.currentTarget.dataset.seconds, 10);
              const lbl = e.currentTarget.dataset.label;
              if (this.timerManager) {
                this.timerManager.createTimer(sec, lbl, currentStep.id);
              }
            });
          });
          timerSuggestionContainer.hidden = false;
        } else {
          timerSuggestionContainer.hidden = true;
          timerChipsContainer.innerHTML = '';
        }
      } else {
        timerSuggestionContainer.hidden = true;
        timerChipsContainer.innerHTML = '';
      }
    }
  }

  recordAudit(text) {
    const time = new Date().toLocaleTimeString();
    this.history.unshift(`[${time}] ${text}`);
    if (this.history.length > 30) this.history.pop();

    const el = document.getElementById('auditLogDisplay');
    if (el) {
      el.innerHTML = this.history.map(item => `<div class="audit-entry">${item}</div>`).join('');
    }
  }

  async fetchRecipeFromUrl(rawUrl) {
    const input = (rawUrl || '').trim();
    if (!input) return;

    // 1. Direct plain text recipe or JSON-LD/HTML markup pasted into URL input
    if (input.includes('\n') || input.startsWith('{') || input.includes('"@type"') || input.includes('<script') || input.includes('<html')) {
      try {
        this.recordAudit('Parsing pasted recipe content...');
        const recipe = parseRecipeFromPlainText(input);
        if (recipe && recipe.steps.length > 0) {
          this.loadRecipe(recipe);
          return;
        }
      } catch (err) {
        console.warn('Direct markup parse failed:', err);
      }
    }

    // Normalize URL
    let targetUrl = input;
    if (!/^https?:\/\//i.test(targetUrl)) {
      targetUrl = `https://${targetUrl}`;
    }

    const btn = document.getElementById('btnLoadUrl');
    const originalBtnHtml = btn ? btn.innerHTML : '';
    if (btn) {
      btn.disabled = true;
      btn.innerHTML = '<span>Loading...</span>';
    }

    try {
      this.recordAudit(`Fetching recipe: ${targetUrl}`);

      // 2. Localhost Node server backend (if running npm start locally)
      const isLocalhost = window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1';
      if (isLocalhost) {
        try {
          const res = await fetch('/api/parse-recipe', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ url: targetUrl })
          });
          if (res.ok) {
            const data = await res.json();
            if (data.success && data.recipe) {
              this.loadRecipe(data.recipe);
              return;
            }
          }
        } catch (e) {
          console.warn('Local API fetch failed, trying client-side fallback:', e);
        }
      }

      // 3. Client-side extraction via multi-gateway CORS proxies (for GitHub Pages & static hosting)
      // Note: We use simple GET requests without custom headers so proxies don't fail CORS preflight
      const proxyGateways = [
        {
          name: 'Jina AI Reader',
          url: `https://r.jina.ai/${targetUrl}`,
          extract: async (res) => res.text()
        },
        {
          name: 'AllOrigins',
          url: `https://api.allorigins.win/get?url=${encodeURIComponent(targetUrl)}`,
          extract: async (res) => {
            const data = await res.json();
            return data.contents;
          }
        },
        {
          name: 'CodeTabs',
          url: `https://api.codetabs.com/v1/proxy?quest=${encodeURIComponent(targetUrl)}`,
          extract: async (res) => res.text()
        }
      ];

      for (const proxy of proxyGateways) {
        try {
          this.recordAudit(`Attempting extraction via ${proxy.name}...`);
          const response = await fetch(proxy.url);
          if (response.ok) {
            const content = await proxy.extract(response);
            if (content && content.length > 100) {
              // Attempt 1: Schema.org JSON-LD extraction
              try {
                const recipe = extractRecipeFromHtml(content, targetUrl);
                if (recipe && recipe.steps.length > 0) {
                  this.recordAudit(`Extracted via ${proxy.name}: ${recipe.title}`);
                  this.loadRecipe(recipe);
                  return;
                }
              } catch { }

              // Attempt 2: Markdown / Plain Text extraction (e.g. from Jina Reader)
              try {
                const recipe = parseRecipeFromPlainText(content, targetUrl);
                if (recipe && recipe.steps.length > 0) {
                  this.recordAudit(`Extracted via ${proxy.name}: ${recipe.title}`);
                  this.loadRecipe(recipe);
                  return;
                }
              } catch { }
            }
          }
        } catch (proxyErr) {
          console.warn(`Proxy ${proxy.name} failed:`, proxyErr);
        }
      }

      // 4. Friendly inline fallback when a recipe site blocks scraping
      const isGitHubPages = window.location.hostname.endsWith('github.io');
      if (isGitHubPages || !isLocalhost) {
        if (this.switchLoaderTab) this.switchLoaderTab('text');
        this.showLoaderFeedback(
          'That site blocked automated import. Switched to Paste text — copy the recipe from the page and click Start Cooking.',
          'info'
        );
      } else {
        this.showLoaderFeedback(
          'Could not extract a recipe from that URL. Double-check the link or paste the recipe text instead.',
          'error'
        );
      }
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.innerHTML = originalBtnHtml;
      }
    }
  }

  loadSampleRecipe() {
    const sampleRecipe = {
      id: 'recipe-cookies',
      title: 'Classic Chewy Chocolate Chip Cookies',
      description: 'Golden edges with a soft, chewy center loaded with melted chocolate chunks.',
      originalServings: 24,
      currentServings: 24,
      scaleFactor: 1.0,
      prepTimeMinutes: 15,
      cookTimeMinutes: 10,
      totalTimeMinutes: 30,
      ingredients: [
        { id: 'ing-1', raw: '2 1/4 cups all-purpose flour', name: 'all-purpose flour', quantity: 2.25, unit: 'cups' },
        { id: 'ing-2', raw: '1 tsp baking soda', name: 'baking soda', quantity: 1, unit: 'tsp' },
        { id: 'ing-3', raw: '1/2 tsp fine sea salt', name: 'fine sea salt', quantity: 0.5, unit: 'tsp' },
        { id: 'ing-4', raw: '1 cup unsalted butter, softened', name: 'unsalted butter', quantity: 1, unit: 'cup', notes: 'softened' },
        { id: 'ing-5', raw: '3/4 cup granulated sugar', name: 'granulated sugar', quantity: 0.75, unit: 'cup' },
        { id: 'ing-6', raw: '3/4 cup packed brown sugar', name: 'packed brown sugar', quantity: 0.75, unit: 'cup' },
        { id: 'ing-7', raw: '2 large eggs, room temperature', name: 'eggs', quantity: 2, unit: 'piece', notes: 'room temperature' },
        { id: 'ing-8', raw: '2 tsp pure vanilla extract', name: 'vanilla extract', quantity: 2, unit: 'tsp' },
        { id: 'ing-9', raw: '2 cups semi-sweet chocolate chips', name: 'chocolate chips', quantity: 2, unit: 'cups' }
      ],
      steps: [
        { id: 1, instruction: 'Preheat oven to 375°F (190°C) and line two large baking sheets with parchment paper.' },
        { id: 2, instruction: 'In a medium bowl, whisk together the flour, baking soda, and salt. Set dry mixture aside.' },
        { id: 3, instruction: 'In a large stand mixer, beat the softened butter, granulated sugar, and brown sugar until creamy and light, about 2 minutes.' },
        { id: 4, instruction: 'Add eggs one at a time, beating well after each addition, then stir in vanilla extract.' },
        { id: 5, instruction: 'Gradually blend in flour mixture on low speed, then fold in the chocolate chips with a spatula.' },
        { id: 6, instruction: 'Drop rounded tablespoons of dough onto prepared baking sheets, leaving 2 inches between cookies.' },
        { id: 7, instruction: 'Bake for 9 to 11 minutes until golden brown around the edges but still soft in the center.' },
        { id: 8, instruction: 'Cool on baking sheets for 2 minutes, then transfer cookies to wire racks to cool completely.' }
      ]
    };

    this.loadRecipe(sampleRecipe);
  }
}

// --- Screen Wake Lock Support (Keeps screen awake while cooking) ---
class ScreenWakeLockManager {
  constructor() {
    this.wakeLock = null;
    this.init();
  }

  init() {
    const wakeLockBtn = document.getElementById('btnWakeLock');
    if (wakeLockBtn) {
      if ('wakeLock' in navigator) {
        wakeLockBtn.addEventListener('click', () => this.toggleWakeLock(wakeLockBtn));
        document.addEventListener('visibilitychange', async () => {
          if (this.wakeLock !== null && document.visibilityState === 'visible') {
            try {
              this.wakeLock = await navigator.wakeLock.request('screen');
            } catch (err) {
              console.warn('Re-acquiring wake lock failed:', err);
            }
          }
        });
      } else {
        const control = wakeLockBtn.closest('.assistant-wake-control') || wakeLockBtn;
        control.style.display = 'none'; // Unsupported browser
      }
    }
  }

  async toggleWakeLock(btn) {
    const label = document.getElementById('wakeLockLabel');
    try {
      if (!this.wakeLock) {
        this.wakeLock = await navigator.wakeLock.request('screen');
        btn.setAttribute('aria-pressed', 'true');
        btn.classList.add('is-active');
        if (label) {
          label.textContent = 'Screen stays awake';
        } else {
          btn.innerText = '👁️ Screen stays awake';
        }

        this.wakeLock.addEventListener('release', () => {
          this.wakeLock = null;
          btn.setAttribute('aria-pressed', 'false');
          btn.classList.remove('is-active');
          if (label) {
            label.textContent = 'Keep screen awake';
          } else {
            btn.innerText = '👁️ Keep screen awake';
          }
        });
      } else {
        await this.wakeLock.release();
        this.wakeLock = null;
        btn.setAttribute('aria-pressed', 'false');
        btn.classList.remove('is-active');
        if (label) {
          label.textContent = 'Keep screen awake';
        } else {
          btn.innerText = '👁️ Keep screen awake';
        }
      }
    } catch (err) {
      console.warn('Wake Lock error:', err);
      const msg = document.getElementById('wakeLockMessage');
      if (msg) {
        msg.textContent = 'Could not keep screen awake';
        setTimeout(() => { msg.textContent = ''; }, 3000);
      }
    }
  }
}

// Initialize Application when DOM is ready
window.addEventListener('DOMContentLoaded', () => {
  // Unregister any stale Service Worker from earlier versions so updates show immediately
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.getRegistrations().then((registrations) => {
      registrations.forEach((reg) => reg.unregister());
    }).catch(() => { });
  }
  window.app = new RecipeApp();
  window.screenManager = new ScreenWakeLockManager();
});
