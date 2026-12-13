# Recipe import validation

On December 12, 2026, I selected 20 distinct recipe publishers from the November 2026 U.S. food and groceries ranking, ordered by estimated organic search visits. Grocery stores, restaurants, delivery services, and sites without a recipe publishing section were excluded. The sample uses one publicly listed cookie recipe per publisher. [Traffic ranking](https://www.topwebsites.online/united-states/food-groceries/)

The local preflight used Fork It’s URL fetcher and parser. Each extracted draft retained the pasted URL and passed the recipe-save schema.

The signed-in **Paste link** pass used build `a117bd0` on December 12, 2026. Twelve previews opened and retained their source links. Eight could not open. The counts describe extracted fields. Line-by-line comparison and save-and-reopen checks in a dedicated workspace are still pending. [Deployment](https://github.com/sonofaforester/forkit/actions/runs/48964734449)

| Publisher | Public recipe | Local preflight | Live preview |
| --- | --- | --- | --- |
| Allrecipes | [Recipe](https://www.allrecipes.com/recipe/10813/best-chocolate-chip-cookies/) | Publisher refused the fetch | Could not open page |
| Serious Eats | [Recipe](https://www.seriouseats.com/the-food-lab-best-chocolate-chip-cookie-recipe) | Publisher refused the fetch | Could not open page |
| Food Network | [Recipe](https://www.foodnetwork.com/recipes/food-network-kitchen/classic-chocolate-chip-cookies-3363895) | 9 ingredient lines and 10 direction steps | Publisher refused the fetch |
| The Kitchn | [Recipe](https://www.thekitchn.com/recipe-deep-dish-chocolate-chip-cookies-recipes-from-the-kitchn-190069) | 10 ingredient lines and 4 direction steps | Publisher refused the fetch |
| Love and Lemons | [Recipe](https://www.loveandlemons.com/chocolate-chip-cookies/) | 10 ingredient lines and 7 direction steps | 10 ingredient lines and 7 direction steps |
| RecipeTin Eats | [Recipe](https://www.recipetineats.com/chocolate-chip-cookies/) | 10 ingredient lines and 14 direction steps | Publisher refused the fetch |
| Sally’s Baking Addiction | [Recipe](https://sallysbakingaddiction.com/chewy-chocolate-chip-cookies/) | 10 ingredient lines and 7 direction steps | 10 ingredient lines and 7 direction steps |
| Delish | [Recipe](https://www.delish.com/cooking/recipe-ideas/a26789617/chocolate-chunk-cookies-recipe/) | 12 ingredient lines and 5 direction steps | 12 ingredient lines and 5 direction steps |
| Tastes Better From Scratch | [Recipe](https://tastesbetterfromscratch.com/perfect-chocolate-chip-cookies/) | 9 ingredient lines and 6 direction steps | 9 ingredient lines and 6 direction steps |
| Food.com | [Recipe](https://www.food.com/recipe/classic-chocolate-chip-cookies-400052) | 10 ingredient lines and 3 direction steps | 10 ingredient lines and 3 direction steps |
| Natasha’s Kitchen | [Recipe](https://natashaskitchen.com/soft-chocolate-chip-cookies-recipe/) | 9 ingredient lines and 7 direction steps | 9 ingredient lines and 7 direction steps |
| Spend With Pennies | [Recipe](https://www.spendwithpennies.com/perfect-chocolate-chip-cookies/) | 11 ingredient lines and 10 direction steps | 11 ingredient lines and 10 direction steps |
| Food & Wine | [Recipe](https://www.foodandwine.com/recipes/brown-butter-chocolate-chip-cookies) | Publisher refused the fetch | Could not open page |
| Tasting Table | [Recipe](https://www.tastingtable.com/688676/chocolate-chip-cookies-recipe-from-the-food-network/) | 11 ingredient lines and 4 direction steps | 11 ingredient lines and 4 direction steps. The structured title includes a publisher suffix. |
| Bon Appétit | [Recipe](https://www.bonappetit.com/bon-appetit/recipe/bas-best-chocolate-chip-cookies) | 10 ingredient lines and 6 direction steps | 10 ingredient lines and 6 direction steps |
| Southern Living | [Recipe](https://www.southernliving.com/recipes/all-time-favorite-chocolate-chip-cookies) | Publisher refused the fetch | Could not open page |
| The Pioneer Woman | [Recipe](https://www.thepioneerwoman.com/food-cooking/recipes/a62671891/chocolate-chip-cookies-recipe/) | 11 ingredient lines and 5 direction steps | Could not open page |
| Taste of Home | [Recipe](https://www.tasteofhome.com/recipes/the-ultimate-chocolate-chip-cookie/) | 10 ingredient lines and 3 direction steps | 10 ingredient lines and 3 direction steps |
| Sugar Spun Run | [Recipe](https://sugarspunrun.com/worst-chocolate-chip-cookies/) | 12 ingredient lines and 12 direction steps | 12 ingredient lines and 12 direction steps |
| Good Housekeeping | [Recipe](https://www.goodhousekeeping.com/uk/food/recipes/a535711/perfect-chocolate-chip-cookie/) | 9 ingredient lines and 7 direction steps | 9 ingredient lines and 7 direction steps |

Retest the same URLs after importer changes. [Full release check](TESTING.md#live-url-import-release-check)

## Live response retest

On December 12, 2026, I retried the eight failed URLs through **Paste link** on build `984c159`. Each publisher response stopped the request before recipe parsing, and the form kept all eight pasted links. [Deployment](https://github.com/sonofaforester/forkit/actions/runs/48971944072)

| Publisher | Response |
| --- | --- |
| Allrecipes | HTTP 402 |
| Serious Eats | HTTP 402 |
| Food Network | HTTP 403 |
| The Kitchn | HTTP 403 |
| RecipeTin Eats | HTTP 403 |
| Food & Wine | HTTP 402 |
| Southern Living | HTTP 402 |
| The Pioneer Woman | HTTP 406 |

Build `5f7a2c5` broadened the accepted response formats while keeping the parser limited to HTML and XHTML. The Pioneer Woman returned HTTP 406 again in a signed-in live retest. The form preserved the link and offered the desktop clipper and pasted-text fallback. The direct URL release check still requires successful saves and reopens in a dedicated test workspace. [Deployment](https://github.com/sonofaforester/forkit/actions/runs/48972447065)

## Preview field audit

On December 12, 2026, all 12 previously successful links opened a draft on build `5f7a2c5`. Every draft retained the pasted link and included a photo address. I checked draft fields, canceled each preview, and recorded observations using the publisher links in the table above.

- For Love and Lemons, Delish, Food.com, Natasha’s Kitchen, Spend With Pennies, Tasting Table, Bon Appétit, and Good Housekeeping, the draft titles and ordered ingredient and direction lines matched each publisher’s structured recipe metadata after whitespace normalization. Some rendered card strings differ from their structured counterparts. Tasting Table’s structured title includes a site suffix, and Taste of Home’s visible recipe card title and step grouping differ from the draft.
- The visible cards for Sally’s Baking Addiction, Tastes Better From Scratch, Sugar Spun Run, and Taste of Home supplied a second check for titles, counts, or timing. Full line comparison for those four is pending.
- Bon Appétit publishes an exact yield with a verbal prefix and a cook duration as plain text. Taste of Home expresses its exact yield in dozens. Tasting Table supplies both a numeric yield and an alternative serving-size description. Food.com supplies a yield range.
- Build `5f7a2c5` recorded prep and cook durations alone. The preview audit found that publisher total time can include chilling or resting.

In build `bcf0959`, the live previews showed 16 portions and a 20-minute cook time for Bon Appétit, and 36 portions for Taste of Home. Tasting Table and Sally’s Baking Addiction kept their descriptive alternate-size yields alongside their numeric counts. Food.com kept its yield range and left the numeric count blank. [Deployment](https://github.com/sonofaforester/forkit/actions/runs/48973157444)

In build `743eea5`, live previews retained the published total times for Sally’s Baking Addiction (165 minutes), Bon Appétit (40 minutes), and Sugar Spun Run (58 minutes). The library uses an explicit total when available and falls back to prep plus cook when both values are present. The Fork It CSV carries the total in its `Total Time` column. [Deployment](https://github.com/sonofaforester/forkit/actions/runs/48973799685)

In build `da8cc3a`, Tasting Table’s live preview matched its visible recipe heading and kept the source link, 11 ingredient lines, and four steps. Love and Lemons kept its distinct structured recipe title. [Tasting Table recipe](https://www.tastingtable.com/688676/chocolate-chip-cookies-recipe-from-the-food-network/) · [Deployment](https://github.com/sonofaforester/forkit/actions/runs/48975587162)

### Remaining recipe card comparisons

On December 12, 2026, I ran the local importer against fresh HTML from the four linked pages below. I matched titles against the recipe card and compared each ingredient and direction with the corresponding card line in order after normalizing whitespace, case, and punctuation.

| Publisher | Ingredients matched | Directions matched |
| --- | ---: | ---: |
| [Sally’s Baking Addiction](https://sallysbakingaddiction.com/chewy-chocolate-chip-cookies/) | 10 of 10 | 7 of 7 |
| [Tastes Better From Scratch](https://tastesbetterfromscratch.com/perfect-chocolate-chip-cookies/) | 9 of 9 | 6 of 6 |
| [Sugar Spun Run](https://sugarspunrun.com/worst-chocolate-chip-cookies/) | 12 of 12 | 12 of 12 |
| [Taste of Home](https://www.tasteofhome.com/recipes/the-ultimate-chocolate-chip-cookie/) | 10 of 10 | 2 of 2 |

Taste of Home publishes three expanded article directions in its structured markup and two numbered instructions in the recipe card. Fork It uses the card instructions when it finds a single recipe with a complete sequence of numbered steps. This comparison verifies local parsing against the public pages. The release gate still requires live save-and-reopen checks in a dedicated workspace.

## Desktop companion retest

On December 12, 2026, all eight previously refused links opened editable drafts through Paste Link in a desktop Chromium browser with the companion installed. The test used real publisher pages and a local Fork It preview. It verified the original URL and draft fields, then canceled each draft.

| Publisher | Ingredient lines | Direction steps |
| --- | ---: | ---: |
| Allrecipes | 11 | 9 |
| Serious Eats | 11 | 6 |
| Food Network | 9 | 10 |
| The Kitchn | 10 | 4 |
| RecipeTin Eats | 10 | 14 |
| Food & Wine | 12 | 7 |
| Southern Living | 10 | 10 |
| The Pioneer Woman | 11 | 5 |

The Kitchn refused an earlier browser visit and served the recipe on retry. Companion imports depend on the publisher serving the page to the browser. Safari on iPhone continues to use the server importer. [Setup and retest instructions](README.md#desktop-recipe-companion)
