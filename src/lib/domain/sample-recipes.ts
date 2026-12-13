import { parseIngredients } from './ingredients.ts';
import type { RecipeContent } from './model.ts';

type SampleRecipe = Pick<RecipeContent, 'title' | 'description' | 'prepMinutes' | 'cookMinutes' | 'categories' | 'steps' | 'prepNotes'> & {
  serves: number;
  ingredientLines: string[];
};

export const sampleRecipes: readonly SampleRecipe[] = [
  {
    title: 'Lemon chickpea crunch bowls',
    description: 'Chickpeas and crisp cucumber tossed in a lemon dressing and spooned over warm couscous.',
    serves: 4,
    prepMinutes: 15,
    cookMinutes: 5,
    categories: { course: 'Lunch', mainIngredient: 'Chickpeas' },
    ingredientLines: [
      '# Bowls', '1 cup couscous', '1 cup water', '2 cups cooked chickpeas', '1 cucumber', '1/4 cup chopped parsley',
      '# Lemon dressing', '3 tbsp lemon juice', '2 tbsp olive oil', '1/2 tsp salt'
    ],
    steps: [
      'Bring the water to a boil. Stir in the couscous, cover, and turn off the heat. After 5 minutes, fluff with a fork.',
      'Dice the cucumber. Whisk the lemon juice, olive oil, and salt in a large bowl.',
      'Toss the cucumber, chickpeas, and parsley in the dressing. Divide the couscous and chickpea mixture among four bowls.'
    ],
    prepNotes: 'Make the dressing ahead and keep it covered in the fridge. Stir before using.'
  },
  {
    title: 'Mushroom and spinach barley skillet',
    description: 'Toasted pearl barley, browned mushrooms, and spinach cooked together in one pan.',
    serves: 4,
    prepMinutes: 10,
    cookMinutes: 40,
    categories: { course: 'Dinner', mainIngredient: 'Barley' },
    ingredientLines: [
      '2 tbsp olive oil', '8 oz mushrooms', '1 onion', '1 cup pearl barley', '3 cups vegetable broth',
      '2 cups baby spinach', '1 tbsp lemon juice'
    ],
    steps: [
      'Slice the mushrooms and dice the onion. Heat the oil in a deep skillet over medium-high heat.',
      'Brown the mushrooms, then add the onion and cook until soft. Stir in the barley for a minute.',
      'Add the broth and bring to a simmer. Cover and cook over low heat until the barley is tender, about 30 minutes.',
      'Fold in the spinach until wilted. Finish with the lemon juice.'
    ],
    prepNotes: 'Slice the mushrooms and dice the onion the day before, then refrigerate them in separate containers.'
  },
  {
    title: 'Roasted sweet potato and black bean tacos',
    description: 'Smoky sweet potatoes and black beans in corn tortillas with crunchy lime cabbage.',
    serves: 4,
    prepMinutes: 15,
    cookMinutes: 25,
    categories: { course: 'Dinner', mainIngredient: 'Sweet potatoes' },
    ingredientLines: [
      '# Filling', '1 lb sweet potatoes', '1 tbsp olive oil', '1 tsp smoked paprika', '2 cups cooked black beans',
      '# Tacos', '2 cups shredded cabbage', '2 tbsp lime juice', '1/4 tsp salt', '8 corn tortillas'
    ],
    steps: [
      'Heat the oven to 425°F (220°C). Dice the sweet potatoes and toss them with the olive oil and paprika.',
      'Spread the potatoes on a sheet pan. Roast until tender and browned, about 25 minutes.',
      'Toss the cabbage with the lime juice and salt. Warm the beans and tortillas.',
      'Divide the beans and sweet potatoes among the tortillas and top with the cabbage.'
    ],
    prepNotes: 'Shred the cabbage and dice the sweet potatoes ahead. Toss the cabbage with lime just before serving.'
  }
];

export function sampleRecipeDraft(sample: SampleRecipe): RecipeContent {
  const { serves, ingredientLines, ...fields } = sample;
  return {
    ...fields,
    sourceUrl: '',
    imageUrl: '',
    servings: { numerator: serves, denominator: 1 },
    yieldText: '',
    ingredients: parseIngredients(ingredientLines.join('\n'))
  };
}
