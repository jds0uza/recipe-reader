/**
 * Recipe Parser and Extractor
 * Parses Schema.org Recipe JSON-LD, microdata, or text format,
 * and extracts instruction steps, ingredients, and metadata.
 */

import type { Recipe, RecipeStep, Ingredient } from './types.ts';

export const UNICODE_FRACTIONS: Record<string, number> = {
  '½': 0.5,
  '⅓': 1 / 3,
  '⅔': 2 / 3,
  '¼': 0.25,
  '¾': 0.75,
  '⅕': 0.2,
  '⅖': 0.4,
  '⅗': 0.6,
  '⅘': 0.8,
  '⅙': 1 / 6,
  '⅚': 5 / 6,
  '⅛': 0.125,
  '⅜': 0.375,
  '⅝': 0.625,
  '⅞': 0.875,
};

export const COMMON_UNITS = [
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

/**
 * Converts a raw quantity string (e.g. "1 1/2", "3/4", "½", "2.5") to a number
 */
export function parseQuantity(str: string): number | null {
  if (!str) return null;
  const trimmed = str.trim();
  if (!trimmed) return null;

  // Check for unicode fractions directly
  if (UNICODE_FRACTIONS[trimmed] !== undefined) {
    return UNICODE_FRACTIONS[trimmed];
  }

  // Replace unicode fractions with space + decimal or fraction
  let normalized = trimmed;
  for (const [char, val] of Object.entries(UNICODE_FRACTIONS)) {
    if (normalized.includes(char)) {
      normalized = normalized.replace(new RegExp(char, 'g'), ` ${val}`);
    }
  }

  // Handle mixed fractions like "1 1/2" or "1 0.5"
  const parts = normalized.trim().split(/\s+/);
  if (parts.length === 2) {
    const whole = parseFloat(parts[0]);
    const frac = parseQuantity(parts[1]);
    if (!isNaN(whole) && frac !== null) {
      return whole + frac;
    }
  }

  // Handle simple fraction "1/2", "3/4"
  if (trimmed.includes('/')) {
    const [num, denom] = trimmed.split('/').map(s => parseFloat(s.trim()));
    if (!isNaN(num) && !isNaN(denom) && denom !== 0) {
      return num / denom;
    }
  }

  const parsed = parseFloat(trimmed);
  return isNaN(parsed) ? null : parsed;
}

/**
 * Decodes standard and numeric HTML entities
 */
export function cleanHtmlEntities(text: string): string {
  if (!text) return '';
  return text
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(parseInt(code, 10)))
    .replace(/&#x([0-9a-f]+);/gi, (_, code) => String.fromCharCode(parseInt(code, 16)));
}

/**
 * Strips matching outer parentheses safely using depth tracking
 */
export function stripOuterParens(text: string): string {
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

/**
 * Strips outer brackets and common leading punctuation from ingredient notes
 */
export function cleanIngredientNotes(notes?: string): string | undefined {
  if (!notes) return undefined;
  let s = stripOuterParens(notes);
  // Remove leading comma, dash, colon, or semicolon (e.g. ", or olive oil", "- for colour")
  s = s.replace(/^[,;:\-\s]+/, '').trim();
  s = stripOuterParens(s);
  return s || undefined;
}

/**
 * Detects and extracts trailing parenthetical notes from an ingredient string,
 * scanning backward from the final ')' to correctly handle nested parens and double brackets.
 */
export function extractTrailingParenthetical(str: string): { name: string; notes: string } | null {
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

/**
 * Parses a raw ingredient line into structured Ingredient object
 */
export function parseIngredient(rawText: string, id: string = `ing-${Math.random().toString(36).substr(2, 9)}`): Ingredient {
  const clean = cleanHtmlEntities(rawText).trim();
  if (!clean) {
    return { id, raw: rawText, name: rawText, quantity: null, unit: null };
  }

  // 1. Dual measurement support (e.g. '500 g/ 1 lb pork mince', '30g / 2 tbsp butter')
  const dualMeasureRegex = /^(\d+(?:\.\d+)?|\d+\/\d+|\d+\s+\d+\/\d+)\s*([a-z]+)\s*\/\s*(\d+(?:\.\d+)?|\d+\/\d+|\d+\s+\d+\/\d+)\s*([a-z]+)\s+(.*)/i;
  const dualMatch = clean.match(dualMeasureRegex);

  let quantity: number | null = null;
  let unit: string | null = null;
  let remaining = clean;

  if (dualMatch) {
    quantity = parseQuantity(dualMatch[1]);
    const unit1 = dualMatch[2].toLowerCase();
    const unit2 = dualMatch[4].toLowerCase();
    unit = `${unit1} / ${dualMatch[3]} ${unit2}`;
    remaining = dualMatch[5].trim();
  } else {
    // 2. Quantity range: e.g. '1/4 - 1/2 tsp' or '1 - 2 cloves'
    const rangeRegex = /^((?:\d+\s+)?\d+\/\d+|\d+(?:\.\d+)?|[½⅓⅔¼¾⅕⅖⅗⅘⅙⅚⅛⅜⅝⅞])\s*[-–—]\s*((?:\d+\s+)?\d+\/\d+|\d+(?:\.\d+)?|[½⅓⅔¼¾⅕⅖⅗⅘⅙⅚⅛⅜⅝⅞])\s*/i;
    const rangeMatch = remaining.match(rangeRegex);

    if (rangeMatch) {
      quantity = parseQuantity(rangeMatch[2]);
      remaining = remaining.slice(rangeMatch[0].length).trim();
    } else {
      // 3. Single leading quantity
      const qtyRegex = /^((?:\d+\s+)?\d+\/\d+|\d+(?:\.\d+)?|[½⅓⅔¼¾⅕⅖⅗⅘⅙⅚⅛⅜⅝⅞])\s*/i;
      const qtyMatch = remaining.match(qtyRegex);

      if (qtyMatch) {
        quantity = parseQuantity(qtyMatch[1].trim());
        remaining = remaining.slice(qtyMatch[0].length).trim();
      }
    }

    // Match unit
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

  // 4. Extract name and notes
  let candidateName = remaining;
  let notes: string | undefined;

  // Check for trailing parenthetical first (handles nested parens and double brackets without splitting commas inside them)
  const trailingParen = extractTrailingParenthetical(remaining);
  if (trailingParen) {
    candidateName = trailingParen.name;
    notes = cleanIngredientNotes(trailingParen.notes);
  } else if (remaining.includes(',')) {
    // If no trailing parenthetical, split by the first comma that is outside of any parentheses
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
      candidateName = remaining.slice(0, commaIdx);
      notes = cleanIngredientNotes(remaining.slice(commaIdx + 1));
    }
  }

  // Strip trailing/leading punctuation or dangling parens from candidateName
  let finalName = candidateName.replace(/[,;:\-\s(]+$/, '').replace(/^[\s(]+/, '').trim();
  if (!finalName) {
    finalName = clean;
  }

  return {
    id,
    raw: rawText,
    name: finalName,
    quantity,
    unit,
    notes
  };
}

/**
 * Parses ISO 8601 duration string (e.g. "PT30M", "PT1H15M") to minutes
 */
export function parseIsoDuration(durationStr?: string): number | undefined {
  if (!durationStr || typeof durationStr !== 'string') return undefined;

  const match = durationStr.match(/P(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?/i);
  if (!match) return undefined;

  const hours = parseInt(match[1] || '0', 10);
  const minutes = parseInt(match[2] || '0', 10);
  return hours * 60 + minutes;
}

/**
 * Extracts and normalizes servings count from schema.org recipeYield
 */
export function parseRecipeServings(yieldVal?: any): number {
  if (typeof yieldVal === 'number' && yieldVal > 0) return yieldVal;
  if (Array.isArray(yieldVal) && yieldVal.length > 0) return parseRecipeServings(yieldVal[0]);

  if (typeof yieldVal === 'string') {
    const match = yieldVal.match(/\d+/);
    if (match) {
      const parsed = parseInt(match[0], 10);
      if (parsed > 0) return parsed;
    }
  }

  return 4; // Sensible default
}

/**
 * Formats a raw section header into clean title-case text (e.g. "MEATBALLS:" -> "Meatballs")
 */
export function formatGroupTitle(raw: string): string {
  if (!raw) return '';
  let clean = raw
    .replace(/<[^>]+>/g, '')
    .replace(/[:\-\s]+$/, '')
    .replace(/^[:#\-\s]+/, '')
    .trim();
  if (!clean) return '';
  // If text is ALL CAPS, convert to Title Case (e.g. "ONION GRAVY" -> "Onion Gravy")
  if (clean === clean.toUpperCase() && clean.length > 2) {
    clean = clean
      .toLowerCase()
      .split(' ')
      .map(w => w.charAt(0).toUpperCase() + w.slice(1))
      .join(' ');
  }
  return clean;
}

/**
 * Determines whether a raw ingredient string is actually an inline section header
 * (e.g. "## Meatballs", "Meatballs:", "For the Gravy:", "=== Toppings ===")
 */
export function isIngredientHeader(raw: string): boolean {
  const clean = raw.trim();
  if (!clean) return false;
  // Markdown style: "## Meatballs" or "# Gravy"
  if (/^#{1,4}\s+[^#\n]+$/i.test(clean)) return true;
  // Section style: "=== Meatballs ==="
  if (/^={2,}\s*[^=\n]+\s*={2,}$/.test(clean)) return true;
  // Never treat lines starting with digits or fractions as headers
  if (/^\d/.test(clean)) return false;
  // "For the Meatballs:" or "Meatballs:" or "Gravy:" or "Toppings:"
  if (/^(?:for\s+the\s+)?([a-z0-9\s/&'-]+):\s*$/i.test(clean)) {
    return true;
  }
  return false;
}

/**
 * Extracts ingredient group sections from structured HTML markup
 * (supports WP Recipe Maker, Tasty Recipes, Mediavine Create, and semantic HTML groups)
 */
export function extractHtmlIngredientGroups(html: string): Array<{ title?: string; count: number }> {
  const groups: Array<{ title?: string; count: number }> = [];

  // Pattern 1: WP Recipe Maker ingredient groups
  const wprmRegex = /<div[^>]*class=["'][^"']*wprm-recipe-ingredient-group[^"']*["'][^>]*>([\s\S]*?)<\/div>/gi;
  let match: RegExpExecArray | null;
  while ((match = wprmRegex.exec(html)) !== null) {
    const block = match[1];
    const headerMatch = block.match(/<h\d[^>]*class=["'][^"']*wprm-recipe-group-name[^"']*["'][^>]*>([\s\S]*?)<\/h\d>/i);
    const title = headerMatch ? formatGroupTitle(headerMatch[1]) : undefined;
    const count = (block.match(/<li[^>]*class=["'][^"']*wprm-recipe-ingredient[^"']*["'][^>]*>/gi) || []).length;
    if (count > 0) {
      groups.push({ title, count });
    }
  }

  // Pattern 2: Generic / Tasty Recipes / Mediavine Create groups
  if (groups.length === 0) {
    const genericRegex = /<(?:div|section)[^>]*class=["'][^"']*(?:ingredient-group|recipe-group|mv-create-ingredient-group|tasty-recipes-ingredients)[^"']*["'][^>]*>([\s\S]*?)<\/(?:div|section)>/gi;
    while ((match = genericRegex.exec(html)) !== null) {
      const block = match[1];
      const headerMatch = block.match(/<h\d[^>]*>([\s\S]*?)<\/h\d>/i);
      const title = headerMatch ? formatGroupTitle(headerMatch[1]) : undefined;
      const count = (block.match(/<li[^>]*>/gi) || []).length;
      if (count > 0) {
        groups.push({ title, count });
      }
    }
  }

  return groups;
}

/**
 * Decodes all HTML entities and strips any embedded HTML tags
 */
export function cleanText(text: string): string {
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

/**
 * Decodes HTML entities and strips blog artifact phrases (e.g. "recipe video above", "jump to recipe")
 */
export function cleanRecipeDescription(text: string): string {
  if (!text) return '';

  let cleaned = cleanText(text)
    .replace(/\b(?:watch|see)\s+(?:the\s+)?(?:recipe\s+)?video\s+(?:above|below|here)[^.]*\.?/gi, '')
    .replace(/\b(?:jump|scroll)\s+to\s+(?:the\s+)?recipe[^.]*\.?/gi, '')
    .replace(/\b(?:recipe\s+video\s+above)[^.]*\.?/gi, '')
    .trim();

  return cleaned.replace(/\s{2,}/g, ' ');
}

/**
 * Extracts Schema.org Recipe from raw JSON-LD object or embedded HTML string
 */
export function parseRecipeFromSchema(jsonLd: any, sourceUrl?: string): Recipe {
  let recipeObj = jsonLd;

  const isRecipeType = (t: any): boolean => {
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

  const findRecipe = (node: any): any => {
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
    throw new Error('Valid Schema.org Recipe not found in provided data');
  }

  const title: string = cleanRecipeDescription(recipeObj.name || recipeObj.headline || 'Untitled Recipe');
  const description: string = cleanRecipeDescription(recipeObj.description || '');
  const servings = parseRecipeServings(recipeObj.recipeYield);

  // Ingredients extraction (supporting inline section headers e.g. "## Meatballs" or "For the Gravy:")
  const rawIngredients: string[] = Array.isArray(recipeObj.recipeIngredient)
    ? recipeObj.recipeIngredient
    : [];

  const ingredients: Ingredient[] = [];
  let currentGroup: string | undefined = undefined;

  for (let idx = 0; idx < rawIngredients.length; idx++) {
    const raw = cleanText(String(rawIngredients[idx]));
    if (!raw) continue;

    if (isIngredientHeader(raw)) {
      currentGroup = formatGroupTitle(raw);
      continue;
    }

    const ing = parseIngredient(raw, `ing-${ingredients.length + 1}`);
    if (currentGroup) {
      ing.group = currentGroup;
    }
    ingredients.push(ing);
  }

  // Steps extraction
  const rawInstructions = recipeObj.recipeInstructions || [];
  const steps: RecipeStep[] = [];

  const processInstructionItem = (item: any) => {
    if (typeof item === 'string') {
      const text = cleanText(item);
      if (text) {
        steps.push({
          id: steps.length + 1,
          instruction: text
        });
      }
    } else if (item && typeof item === 'object') {
      if (item['@type'] === 'HowToStep' || item.text || item.description || item.name) {
        const text = cleanText(item.text || item.description || item.name || '');
        if (text) {
          steps.push({
            id: steps.length + 1,
            instruction: text
          });
        }
      } else if (item['@type'] === 'HowToSection' && Array.isArray(item.itemListElement)) {
        item.itemListElement.forEach(processInstructionItem);
      }
    }
  };

  if (Array.isArray(rawInstructions)) {
    rawInstructions.forEach(processInstructionItem);
  } else if (typeof rawInstructions === 'string') {
    // Split by newlines or numbered steps
    rawInstructions
      .split(/\n+/)
      .map(s => cleanText(s.replace(/^\d+[\.\)]\s*/, '')))
      .filter(Boolean)
      .forEach(text => {
        steps.push({
          id: steps.length + 1,
          instruction: text
        });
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

/**
 * Extracts JSON-LD from HTML string and enriches ingredient groups from markup
 */
export function extractRecipeFromHtml(html: string, sourceUrl?: string): Recipe {
  const jsonLdRegex = /<script[^>]*type=["']application\/ld\+json(?:;[^"']*)?["'][^>]*>([\s\S]*?)<\/script>/gi;
  let match;

  while ((match = jsonLdRegex.exec(html)) !== null) {
    try {
      const rawContent = match[1]
        .replace(/<!\[CDATA\[|\]\]>/g, '')
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/^\s*\/\/.*$/gm, '')
        .replace(/<!--[\s\S]*?-->/g, '')
        .trim();

      let parsed: any;
      try {
        parsed = JSON.parse(rawContent);
      } catch {
        // Try unescaping HTML entities if embedded in HTML-encoded script tag
        parsed = JSON.parse(cleanText(rawContent));
      }

      const recipe = parseRecipeFromSchema(parsed, sourceUrl);

      // If ingredients didn't have groups from JSON-LD inline headers, enrich from HTML groups
      const hasAnyGroup = recipe.ingredients.some(ing => Boolean(ing.group));
      if (!hasAnyGroup) {
        const htmlGroups = extractHtmlIngredientGroups(html);
        if (htmlGroups.length > 0) {
          const totalGrouped = htmlGroups.reduce((acc, g) => acc + g.count, 0);
          if (totalGrouped === recipe.ingredients.length) {
            let ingIdx = 0;
            for (const group of htmlGroups) {
              for (let i = 0; i < group.count; i++) {
                if (ingIdx < recipe.ingredients.length) {
                  if (group.title) {
                    recipe.ingredients[ingIdx].group = group.title;
                  }
                  ingIdx++;
                }
              }
            }
          }
        }
      }

      return recipe;
    } catch {
      // Continue to next JSON-LD block
    }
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
  } catch {
    // Continue to error throw below
  }

  throw new Error('No schema.org/Recipe JSON-LD script tag found in HTML');
}

/**
 * Robust Markdown and plain-text recipe parser (e.g. Jina AI Reader, blogs, or user paste)
 */
export function parseRecipeFromPlainText(rawText: string, sourceUrl?: string): Recipe {
  const text = (rawText || '').trim();
  if (!text) {
    throw new Error('Recipe text is empty');
  }

  // Handle embedded JSON-LD or HTML markup passed as plain text
  if (text.startsWith('{') || text.includes('"@type"') || text.includes('<script') || text.includes('<html')) {
    try {
      if (text.startsWith('{')) {
        return parseRecipeFromSchema(JSON.parse(text), sourceUrl || 'Pasted JSON-LD');
      }
      return extractRecipeFromHtml(text, sourceUrl || 'Pasted HTML');
    } catch { }
  }

  const lines = text.split('\n').map(l => l.trim()).filter(Boolean);
  if (lines.length === 0) {
    throw new Error('Recipe text contains no content');
  }

  let title = '';
  let servings = 4;
  const ingredients: Ingredient[] = [];
  const steps: RecipeStep[] = [];

  let mode: 'preamble' | 'ingredients' | 'steps' | 'done' = 'preamble';
  let currentGroup: string | undefined = undefined;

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

    // Servings / Yield detection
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
      // Check for section terminators (e.g. comments, nutrition facts, tips)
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

      // Ignore markdown images or pure link brackets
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
      // Preamble: if step-like line found without explicit header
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
    source: sourceUrl ? new URL(sourceUrl, 'https://example.com').hostname : 'Recipe Reader'
  };
}
