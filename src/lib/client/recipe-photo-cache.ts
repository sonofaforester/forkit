import type { WorkspaceView } from '../domain/model.ts';

export type CachedRecipePhoto = { source: string; bytes: ArrayBuffer };

export function isUploadedRecipePhoto(source: string) {
  return /^\/api\/recipe-photo\?workspace=[a-f0-9-]{36}&id=[a-f0-9-]{36}$/i.test(source);
}

export function visibleRecipePhotos(photos: CachedRecipePhoto[] | undefined, view: WorkspaceView) {
  if (!photos?.length) return [];
  const visible = new Set(view.recipes.map((recipe) => recipe.imageUrl));
  for (const meal of view.plan) {
    if ('recipe' in meal && meal.recipe) visible.add(meal.recipe.imageUrl);
  }
  return photos.filter((photo) => visible.has(photo.source));
}
