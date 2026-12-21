/**
 * Deterministic Recipe Scaler
 * Handles quantity scaling and formatted text generation for display and TTS readout.
 * Note: Raw parsing methods (parseIngredient, parseQuantity) are located in recipe-parser.ts
 * and re-exported here for backwards compatibility.
 */

import type { Ingredient } from './types.ts';

// Re-export parsing methods from recipe-parser.ts for backwards compatibility
export {
  UNICODE_FRACTIONS,
  COMMON_UNITS,
  parseQuantity,
  cleanHtmlEntities,
  stripOuterParens,
  cleanIngredientNotes,
  extractTrailingParenthetical,
  parseIngredient
} from './recipe-parser.ts';

/**
 * Converts a decimal quantity into a human-friendly cooking fraction
 */
export function formatQuantityFraction(qty: number): string {
  if (qty <= 0) return '0';

  const tolerance = 0.04;
  const whole = Math.floor(qty);
  const remainder = qty - whole;

  const fractionMap: Array<[number, string]> = [
    [0.125, '1/8'],
    [0.25, '1/4'],
    [0.333, '1/3'],
    [0.375, '3/8'],
    [0.5, '1/2'],
    [0.625, '5/8'],
    [0.667, '2/3'],
    [0.75, '3/4'],
    [0.875, '7/8'],
    [1.0, '1'],
  ];

  if (remainder < tolerance) {
    return whole === 0 ? '0' : `${whole}`;
  }

  for (const [dec, frac] of fractionMap) {
    if (Math.abs(remainder - dec) <= tolerance) {
      if (frac === '1') {
        return `${whole + 1}`;
      }
      return whole > 0 ? `${whole} ${frac}` : frac;
    }
  }

  // Fallback to max 2 decimals, trimmed
  return (Math.round(qty * 100) / 100).toString();
}

// Declarative unit definitions: [singular, pluralOverride (null defaults to singular + 's'), aliases]
const UNIT_DEFINITIONS: Array<[string, string | null, string[]]> = [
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

export const UNIT_EXPANSIONS: Record<string, { singular: string; plural: string }> = {};

for (const [singular, pluralOverride, aliases] of UNIT_DEFINITIONS) {
  const plural = pluralOverride || `${singular}s`;
  const entry = { singular, plural };
  UNIT_EXPANSIONS[singular] = entry;
  UNIT_EXPANSIONS[plural] = entry;
  for (const alias of aliases) {
    UNIT_EXPANSIONS[alias] = entry;
  }
}

/**
 * Normalizes unit abbreviations to their full spoken singular or plural form for TTS
 */
export function formatUnitForVoice(unit: string | null | undefined, quantity: number | null): string {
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

/**
 * Expands fractions and common unit abbreviations in arbitrary text (e.g. step instructions) for natural TTS
 */
export function expandTextForSpeech(text: string): string {
  if (!text) return '';

  let result = text;

  // 1. Expand fractions
  const fractionReplacements: [RegExp, string][] = [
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

/**
 * Converts quantity and unit into natural spoken text for TTS
 */
export function formatIngredientForVoice(ingredient: Ingredient, scaleFactor: number = 1): string {
  if (ingredient.quantity === null) {
    return ingredient.name + (ingredient.notes ? `, ${ingredient.notes}` : '');
  }

  const scaledQty = ingredient.quantity * scaleFactor;
  const formattedFraction = formatQuantityFraction(scaledQty);

  // Spoken conversions for pleasant TTS:
  const voiceFractionMap: Record<string, string> = {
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
  const unitPart = spokenUnit ? ` ${spokenUnit}` : '';
  const notesPart = ingredient.notes ? `, ${ingredient.notes}` : '';
  return `${spokenQty}${unitPart} of ${ingredient.name}${notesPart}`;
}

/**
 * Deterministically scales an array of ingredients by a given factor
 */
export function scaleIngredients(ingredients: Ingredient[], scaleFactor: number): Ingredient[] {
  if (scaleFactor <= 0) {
    throw new Error(`Scale factor must be positive, received: ${scaleFactor}`);
  }

  return ingredients.map(ing => {
    if (ing.quantity === null) {
      return { ...ing };
    }
    const scaledQuantity = Math.round(ing.quantity * scaleFactor * 1000) / 1000;
    return {
      ...ing,
      quantity: scaledQuantity
    };
  });
}
