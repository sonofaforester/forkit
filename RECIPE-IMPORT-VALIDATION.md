# Recipe import validation

On December 12, 2026, I selected 20 distinct recipe publishers from the November 2026 U.S. food and groceries ranking, ordered by estimated organic search visits. Grocery stores, restaurants, delivery services, and sites without a recipe publishing section were excluded. The sample uses one publicly listed cookie recipe per publisher. [Traffic ranking](https://www.topwebsites.online/united-states/food-groceries/)

The local preflight used Fork It’s URL fetcher and parser with the publisher allowlist and support for unquoted JSON-LD attributes. Each extracted draft retained the pasted URL and passed the recipe-save schema. The counts below describe what the importer extracted. The deployed, signed-in review, save, and reopen checks are pending.

| Publisher | Public recipe | Local preflight |
| --- | --- | --- |
| Allrecipes | [Recipe](https://www.allrecipes.com/recipe/10813/best-chocolate-chip-cookies/) | Publisher refused the fetch |
| Serious Eats | [Recipe](https://www.seriouseats.com/the-food-lab-best-chocolate-chip-cookie-recipe) | Publisher refused the fetch |
| Food Network | [Recipe](https://www.foodnetwork.com/recipes/food-network-kitchen/classic-chocolate-chip-cookies-3363895) | 9 ingredient lines and 10 direction steps |
| The Kitchn | [Recipe](https://www.thekitchn.com/recipe-deep-dish-chocolate-chip-cookies-recipes-from-the-kitchn-190069) | 10 ingredient lines and 4 direction steps |
| Love and Lemons | [Recipe](https://www.loveandlemons.com/chocolate-chip-cookies/) | 10 ingredient lines and 7 direction steps |
| RecipeTin Eats | [Recipe](https://www.recipetineats.com/chocolate-chip-cookies/) | 10 ingredient lines and 14 direction steps |
| Sally’s Baking Addiction | [Recipe](https://sallysbakingaddiction.com/chewy-chocolate-chip-cookies/) | 10 ingredient lines and 7 direction steps |
| Delish | [Recipe](https://www.delish.com/cooking/recipe-ideas/a26789617/chocolate-chunk-cookies-recipe/) | 12 ingredient lines and 5 direction steps |
| Tastes Better From Scratch | [Recipe](https://tastesbetterfromscratch.com/perfect-chocolate-chip-cookies/) | 9 ingredient lines and 6 direction steps |
| Food.com | [Recipe](https://www.food.com/recipe/classic-chocolate-chip-cookies-400052) | 10 ingredient lines and 3 direction steps |
| Natasha’s Kitchen | [Recipe](https://natashaskitchen.com/soft-chocolate-chip-cookies-recipe/) | 9 ingredient lines and 7 direction steps |
| Spend With Pennies | [Recipe](https://www.spendwithpennies.com/perfect-chocolate-chip-cookies/) | 11 ingredient lines and 10 direction steps |
| Food & Wine | [Recipe](https://www.foodandwine.com/recipes/brown-butter-chocolate-chip-cookies) | Publisher refused the fetch |
| Tasting Table | [Recipe](https://www.tastingtable.com/688676/chocolate-chip-cookies-recipe-from-the-food-network/) | 11 ingredient lines and 4 direction steps |
| Bon Appétit | [Recipe](https://www.bonappetit.com/bon-appetit/recipe/bas-best-chocolate-chip-cookies) | 10 ingredient lines and 6 direction steps |
| Southern Living | [Recipe](https://www.southernliving.com/recipes/all-time-favorite-chocolate-chip-cookies) | Publisher refused the fetch |
| The Pioneer Woman | [Recipe](https://www.thepioneerwoman.com/food-cooking/recipes/a62671891/chocolate-chip-cookies-recipe/) | 11 ingredient lines and 5 direction steps |
| Taste of Home | [Recipe](https://www.tasteofhome.com/recipes/the-ultimate-chocolate-chip-cookie/) | 10 ingredient lines and 3 direction steps |
| Sugar Spun Run | [Recipe](https://sugarspunrun.com/worst-chocolate-chip-cookies/) | 12 ingredient lines and 12 direction steps |
| Good Housekeeping | [Recipe](https://www.goodhousekeeping.com/uk/food/recipes/a535711/perfect-chocolate-chip-cookie/) | 9 ingredient lines and 7 direction steps |

Sixteen pages produced drafts. The four refused requests remain in the matrix for retesting from the deployed Worker. [Full release check](TESTING.md#live-url-import-release-check)
