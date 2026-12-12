import type { RecipeContent } from './model';

export type RecipeVersion = { id: string; title: string; createdAt: string; current: boolean };
export type RecipeVersionPage = { versions: RecipeVersion[]; next: string | null };
export type RecipeVersionPreview = RecipeVersion & { content: RecipeContent; currentRevision: string };
