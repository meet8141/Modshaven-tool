import { DEFAULT_MOD_CATEGORIES } from '../mods/types';
import { connectToDatabase } from './mongodb';
import { ModModel } from './models/mod';

export interface ModFieldOptions {
  categories: string[];
  brands: string[];
}

function normalizeDistinctValues(values: unknown[]): string[] {
  const seen = new Map<string, string>();
  for (const raw of values) {
    if (typeof raw !== 'string') continue;
    const trimmed = raw.trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (!seen.has(key)) {
      seen.set(key, trimmed);
    }
  }
  return Array.from(seen.values()).sort((a, b) =>
    a.localeCompare(b, undefined, { sensitivity: 'base' })
  );
}

/**
 * Fetches distinct mod-type (category) and brand values from the MongoDB mods collection.
 */
export async function getModFieldOptions(): Promise<ModFieldOptions> {
  await connectToDatabase();

  const [modTypesUnderscore, modTypesHyphen, lowerCats, upperCats, lowerBrands, upperBrands] =
    await Promise.all([
      ModModel.distinct('mod_type'),
      ModModel.distinct('mod-type'),
      ModModel.distinct('category'),
      ModModel.distinct('Category'),
      ModModel.distinct('brand'),
      ModModel.distinct('Brand'),
    ]);

  const categoryValues =
    modTypesUnderscore.length > 0
      ? [...modTypesUnderscore, ...modTypesHyphen]
      : modTypesHyphen.length > 0
        ? modTypesHyphen
        : [...lowerCats, ...upperCats];

  return {
    categories: normalizeDistinctValues([
      ...DEFAULT_MOD_CATEGORIES,
      ...categoryValues,
    ]),
    brands: normalizeDistinctValues([...lowerBrands, ...upperBrands]),
  };
}

