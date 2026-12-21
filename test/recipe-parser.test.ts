import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseIsoDuration,
  parseRecipeServings,
  extractRecipeFromHtml,
  parseRecipeFromPlainText,
  parseQuantity,
  parseIngredient,
  cleanText
} from '../src/core/recipe-parser.ts';
import { SAMPLE_JSON_LD_HTML } from '../src/fixtures/sample-recipes.ts';

test('Recipe Parser - ISO Duration & Servings Parsing', async (t) => {
  await t.test('parses ISO 8601 durations', () => {
    assert.equal(parseIsoDuration('PT15M'), 15);
    assert.equal(parseIsoDuration('PT1H30M'), 90);
    assert.equal(parseIsoDuration('PT2H'), 120);
    assert.equal(parseIsoDuration(undefined), undefined);
  });

  await t.test('parses recipe yield formats', () => {
    assert.equal(parseRecipeServings(4), 4);
    assert.equal(parseRecipeServings('6 servings'), 6);
    assert.equal(parseRecipeServings('Yield: 12 cookies'), 12);
    assert.equal(parseRecipeServings(['8 people']), 8);
    assert.equal(parseRecipeServings(undefined), 4);
  });
});

test('Recipe Parser - Schema.org HTML Extraction', async (t) => {
  await t.test('extracts recipe title, ingredients, and steps from embedded JSON-LD', () => {
    const recipe = extractRecipeFromHtml(SAMPLE_JSON_LD_HTML, 'https://example.com/pancakes');

    assert.equal(recipe.title, 'Fluffy Buttermilk Blueberry Pancakes');
    assert.equal(recipe.currentServings, 4);
    assert.equal(recipe.prepTimeMinutes, 10);
    assert.equal(recipe.cookTimeMinutes, 15);
    assert.equal(recipe.ingredients.length, 9);
    assert.equal(recipe.steps.length, 5);
  });

  await t.test('extracts inline section headers from JSON-LD recipeIngredient', () => {
    const html = `
    <script type="application/ld+json">
    {
      "@context": "https://schema.org",
      "@type": "Recipe",
      "name": "Meatballs with Gravy",
      "recipeIngredient": [
        "## Meatballs",
        "1 lb ground pork",
        "1 large egg",
        "## Gravy",
        "2 tbsp butter",
        "2 cups beef broth",
        "## Toppings",
        "fresh parsley"
      ],
      "recipeInstructions": ["Cook meatballs.", "Make gravy."]
    }
    </script>
    `;

    const recipe = extractRecipeFromHtml(html);
    assert.equal(recipe.ingredients.length, 5);
    assert.equal(recipe.ingredients[0].group, 'Meatballs');
    assert.equal(recipe.ingredients[0].name, 'ground pork');
    assert.equal(recipe.ingredients[1].group, 'Meatballs');
    assert.equal(recipe.ingredients[2].group, 'Gravy');
    assert.equal(recipe.ingredients[2].name, 'butter');
    assert.equal(recipe.ingredients[3].group, 'Gravy');
    assert.equal(recipe.ingredients[4].group, 'Toppings');
  });

  await t.test('extracts structured ingredient groups from HTML markup', () => {
    const html = `
    <script type="application/ld+json">
    {
      "@context": "https://schema.org",
      "@type": "Recipe",
      "name": "Pork Meatballs",
      "recipeIngredient": [
        "1 1/2 tbsp olive oil",
        "1 lb pork mince",
        "2 tbsp butter",
        "2 cups beef stock"
      ],
      "recipeInstructions": ["Cook."]
    }
    </script>
    <div class="wprm-recipe-ingredient-group">
      <ul class="wprm-recipe-ingredients"><li class="wprm-recipe-ingredient">1 1/2 tbsp olive oil</li></ul>
    </div>
    <div class="wprm-recipe-ingredient-group">
      <h4 class="wprm-recipe-group-name">MEATBALLS:</h4>
      <ul class="wprm-recipe-ingredients"><li class="wprm-recipe-ingredient">1 lb pork mince</li></ul>
    </div>
    <div class="wprm-recipe-ingredient-group">
      <h4 class="wprm-recipe-group-name">ONION GRAVY:</h4>
      <ul class="wprm-recipe-ingredients">
        <li class="wprm-recipe-ingredient">2 tbsp butter</li>
        <li class="wprm-recipe-ingredient">2 cups beef stock</li>
      </ul>
    </div>
    `;

    const recipe = extractRecipeFromHtml(html);
    assert.equal(recipe.ingredients.length, 4);
    assert.equal(recipe.ingredients[0].group, undefined);
    assert.equal(recipe.ingredients[1].group, 'Meatballs');
    assert.equal(recipe.ingredients[2].group, 'Onion Gravy');
    assert.equal(recipe.ingredients[3].group, 'Onion Gravy');
  });

  await t.test('decodes HTML entities in instructions and ingredients', () => {
    assert.equal(cleanText("Don&#39;t overmix the batter."), "Don't overmix the batter.");
    assert.equal(cleanText("Cook until it&rsquo;s golden brown &amp; crispy."), "Cook until it's golden brown & crispy.");
    assert.equal(cleanText("Bake at 350&deg;F until you&#x27;re ready."), "Bake at 350°F until you're ready.");
  });

  await t.test('extracts recipe from nested @graph with full schema.org URI', () => {
    const html = `
    <script type="application/ld+json">
    {
      "@context": "https://schema.org",
      "@graph": [
        { "@type": "WebSite", "name": "Cooking Blog" },
        {
          "@type": "https://schema.org/Recipe",
          "name": "Graph Blueberry Scones",
          "recipeIngredient": ["2 cups flour", "1 cup blueberries"],
          "recipeInstructions": [
            { "@type": "HowToStep", "name": "Mix dry ingredients and fold in blueberries." },
            { "@type": "HowToStep", "text": "Bake at 400F for 18 minutes." }
          ]
        }
      ]
    }
    </script>
    `;
    const recipe = extractRecipeFromHtml(html, 'https://example.com/scones');
    assert.equal(recipe.title, 'Graph Blueberry Scones');
    assert.equal(recipe.ingredients.length, 2);
    assert.equal(recipe.steps.length, 2);
    assert.equal(recipe.steps[0].instruction, 'Mix dry ingredients and fold in blueberries.');
    assert.equal(recipe.steps[1].instruction, 'Bake at 400F for 18 minutes.');
  });

  await t.test('handles CDATA wrapped JSON-LD blocks', () => {
    const html = `
    <script type="application/ld+json">
    /* <![CDATA[ */
    {
      "@context": "https://schema.org",
      "@type": "Recipe",
      "name": "CDATA Garlic Bread",
      "recipeIngredient": ["1 baguette", "4 cloves garlic", "4 tbsp butter"],
      "recipeInstructions": ["Slice bread.", "Spread butter mixture.", "Bake 10 minutes."]
    }
    /* ]]> */
    </script>
    `;
    const recipe = extractRecipeFromHtml(html);
    assert.equal(recipe.title, 'CDATA Garlic Bread');
    assert.equal(recipe.ingredients.length, 3);
    assert.equal(recipe.steps.length, 3);
  });

  await t.test('falls back to plain-text / HTML body extraction when JSON-LD is absent', () => {
    const html = `
    <html>
      <body>
        <h1>Simple Banana Bread</h1>
        <p>Servings: 8</p>
        <h2>Ingredients</h2>
        <ul>
          <li>3 ripe bananas</li>
          <li>1/3 cup melted butter</li>
          <li>1 cup sugar</li>
          <li>1 egg</li>
        </ul>
        <h2>Instructions</h2>
        <p>1. Mash bananas in a bowl.</p>
        <p>2. Stir in melted butter and sugar.</p>
        <p>3. Bake in loaf pan at 350F for 55 minutes.</p>
      </body>
    </html>
    `;
    const recipe = extractRecipeFromHtml(html, 'https://example.com/banana-bread');
    assert.equal(recipe.title, 'Simple Banana Bread');
    assert.equal(recipe.ingredients.length, 4);
    assert.equal(recipe.steps.length, 3);
  });
});

test('Recipe Parser - Jina AI Reader & Markdown Plain Text Parsing', async (t) => {
  await t.test('parses markdown from Jina AI Reader with metadata and section terminators', () => {
    const jinaMarkdown = `
Title: The Best Soft Chocolate Chip Cookies - Sally's Baking Addiction
URL Source: https://sallysbakingaddiction.com/chewy-chocolate-chip-cookies/
Markdown Content:
[Skip to Recipe] [Print Recipe]

# The Best Soft Chocolate Chip Cookies

Yield: 16 cookies

## Ingredients

* 2 and 1/4 cups all-purpose flour
* 1 tsp baking soda
* 1 and 1/2 tsp cornstarch
* 1/2 tsp salt
* 3/4 cup unsalted butter, melted & cooled
* 3/4 cup packed light brown sugar
* 1/2 cup granulated sugar
* 1 large egg + 1 egg yolk
* 2 tsp pure vanilla extract
* 1 and 1/4 cups semi-sweet chocolate chips

## Step-by-Step Instructions

1. Whisk the flour, baking soda, cornstarch, and salt together in a large bowl. Set aside.
2. In a medium bowl, whisk the melted butter, brown sugar, and granulated sugar together until no lumps remain.
3. Whisk in the egg and egg yolk, then the vanilla extract.
4. Pour the wet ingredients into the dry ingredients and mix with a wooden spoon or rubber spatula until a soft dough forms.
5. Fold in the chocolate chips.
6. Cover the dough tightly with aluminum foil or plastic wrap and chill for at least 2 hours.
7. Bake the cookies for 11-12 minutes at 325°F (163°C) until lightly browned on the edges.

## Nutrition Facts
Serving Size: 1 cookie
Calories: 210

## Comments
User 1: These cookies are amazing!
User 2: Best recipe ever.
    `;

    const recipe = parseRecipeFromPlainText(jinaMarkdown, 'https://sallysbakingaddiction.com/chewy-chocolate-chip-cookies/');
    assert.equal(recipe.title, "The Best Soft Chocolate Chip Cookies - Sally's Baking Addiction");
    assert.equal(recipe.currentServings, 16);
    assert.equal(recipe.ingredients.length, 10);
    assert.equal(recipe.steps.length, 7);
    assert.equal(recipe.steps[0].instruction, 'Whisk the flour, baking soda, cornstarch, and salt together in a large bowl. Set aside.');
    assert.equal(recipe.steps[6].instruction, 'Bake the cookies for 11-12 minutes at 325°F (163°C) until lightly browned on the edges.');
  });
});

test('Recipe Parser - Ingredient and Quantity Parsing', async (t) => {
  await t.test('parseQuantity converts integers, decimals, unicode fractions, and mixed fractions', () => {
    assert.equal(parseQuantity('2'), 2);
    assert.equal(parseQuantity('1.5'), 1.5);
    assert.equal(parseQuantity('0.25'), 0.25);
    assert.equal(parseQuantity('½'), 0.5);
    assert.equal(parseQuantity('¼'), 0.25);
    assert.equal(parseQuantity('¾'), 0.75);
    assert.equal(Math.round(parseQuantity('⅓')! * 100) / 100, 0.33);
    assert.equal(parseQuantity('1/2'), 0.5);
    assert.equal(parseQuantity('3/4'), 0.75);
    assert.equal(parseQuantity('1 1/2'), 1.5);
    assert.equal(parseQuantity('2 1/4'), 2.25);
    assert.equal(parseQuantity(''), null);
    assert.equal(parseQuantity('pinch'), null);
  });

  await t.test('parseIngredient parses quantity, unit, name, and nested notes', () => {
    const ing1 = parseIngredient('2 1/4 cups all-purpose flour, sifted');
    assert.equal(ing1.quantity, 2.25);
    assert.equal(ing1.unit, 'cups');
    assert.equal(ing1.name, 'all-purpose flour');
    assert.equal(ing1.notes, 'sifted');

    const ing2 = parseIngredient('salt and freshly ground pepper to taste');
    assert.equal(ing2.quantity, null);
    assert.equal(ing2.unit, null);
    assert.equal(ing2.name, 'salt and freshly ground pepper to taste');

    // Strips redundant outer parens when notes already contain them
    const ing3 = parseIngredient('2 small onions, (halved then cut into 8mm / 1/3" wedges (or 1 1/2 large onions))');
    assert.equal(ing3.quantity, 2);
    assert.equal(ing3.name, 'small onions');
    assert.equal(ing3.notes, 'halved then cut into 8mm / 1/3" wedges (or 1 1/2 large onions)');

    // Double parentheses containing commas
    const ing4 = parseIngredient('1 tsp onion powder ((substitute garlic powder, or 1 garlic clove finely grated))');
    assert.equal(ing4.quantity, 1);
    assert.equal(ing4.unit, 'tsp');
    assert.equal(ing4.name, 'onion powder');
    assert.equal(ing4.notes, 'substitute garlic powder, or 1 garlic clove finely grated');

    // Double parens without commas
    const ing5 = parseIngredient('3 tbsp flour ((all purpose / plain))');
    assert.equal(ing5.quantity, 3);
    assert.equal(ing5.unit, 'tbsp');
    assert.equal(ing5.name, 'flour');
    assert.equal(ing5.notes, 'all purpose / plain');

    // Spaced nested parens
    const ing6 = parseIngredient('2 small onions ( (halved then cut into 8mm / 1/3" wedges (or 1 1/2 large onions)))');
    assert.equal(ing6.quantity, 2);
    assert.equal(ing6.name, 'small onions');
    assert.equal(ing6.notes, 'halved then cut into 8mm / 1/3" wedges (or 1 1/2 large onions)');
  });
});
