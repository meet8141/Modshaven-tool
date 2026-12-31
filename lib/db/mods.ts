import mongoose from 'mongoose';
import { connectToDatabase } from './mongodb';
import { ModModel } from './models/mod';

export interface DbModRecord {
  id: string;
  name: string;
  slug: string;
  description: string;
  author: string;
  game: string;
  brand: string;
  mod_type: string;
  downloads_size: string;
  downloads: number;
  download_link: string;
  Virustotal_link: string;
  AD_link: string;
  mod_image: string;
  images: string[];
  tags: string[];
  featured: boolean;
  ads_mode: number;
  date_added: string | null;
  createdAt: string | null;
  updatedAt: string | null;
}

export interface DbModUpdateInput {
  name: string;
  slug: string;
  description: string;
  author: string;
  game: string;
  brand: string;
  mod_type: string;
  downloads_size: string;
  downloads: number;
  download_link: string;
  Virustotal_link: string;
  AD_link: string;
  mod_image: string;
  images: string[];
  tags: string[];
  featured: boolean;
  ads_mode: number;
}

function toStringValue(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback;
}

function toNumberValue(value: unknown, fallback = 0): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function toStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((item): item is string => typeof item === 'string')
    .map((item) => item.trim())
    .filter(Boolean);
}

function toIsoString(value: unknown): string | null {
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value.toISOString();
  }
  if (typeof value === 'string' && value.trim()) {
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime()) ? value : parsed.toISOString();
  }
  return null;
}

export function serializeDbMod(doc: Record<string, unknown>): DbModRecord {
  const rawId = doc._id;
  const id =
    rawId && typeof (rawId as { toString?: () => string }).toString === 'function'
      ? (rawId as { toString: () => string }).toString()
      : String(rawId ?? '');

  return {
    id,
    name: toStringValue(doc.name),
    slug: toStringValue(doc.slug),
    description: toStringValue(doc.description),
    author: toStringValue(doc.author),
    game: toStringValue(doc.game, 'BeamNG.drive'),
    brand: toStringValue(doc.brand, 'Other'),
    mod_type: toStringValue(doc.mod_type ?? doc['mod-type'], 'car'),
    downloads_size: toStringValue(doc.downloads_size),
    downloads: toNumberValue(doc.downloads, 0),
    download_link: toStringValue(doc.download_link),
    Virustotal_link: toStringValue(doc.Virustotal_link),
    AD_link: toStringValue(doc.AD_link),
    mod_image: toStringValue(doc.mod_image),
    images: toStringArray(doc.images),
    tags: toStringArray(doc.tags),
    featured: Boolean(doc.featured),
    ads_mode: toNumberValue(doc.ads_mode, 1),
    date_added: toIsoString(doc.date_added),
    createdAt: toIsoString(doc.createdAt),
    updatedAt: toIsoString(doc.updatedAt),
  };
}

function isValidHttpUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function validateDbModUpdateInput(raw: unknown): DbModUpdateInput {
  if (!raw || typeof raw !== 'object') {
    throw new Error('Request body must be a JSON object.');
  }

  const body = raw as Record<string, unknown>;

  const name = typeof body.name === 'string' ? body.name.trim() : '';
  if (name.length < 2) {
    throw new Error('Mod name must be at least 2 characters long.');
  }
  if (name.length > 160) {
    throw new Error('Mod name cannot exceed 160 characters.');
  }

  const slug = typeof body.slug === 'string' ? body.slug.trim() : '';
  if (!slug) {
    throw new Error('Slug is required.');
  }
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/i.test(slug)) {
    throw new Error('Slug may only contain letters, numbers, and hyphens.');
  }

  const author = typeof body.author === 'string' ? body.author.trim() : '';
  if (!author) {
    throw new Error('Author is required.');
  }

  const game = typeof body.game === 'string' ? body.game.trim() : '';
  if (!game) {
    throw new Error('Game is required.');
  }

  const modType = typeof body.mod_type === 'string' ? body.mod_type.trim() : '';
  if (!modType) {
    throw new Error('Mod type / category is required.');
  }

  const brand = typeof body.brand === 'string' ? body.brand.trim() : 'Other';
  const description =
    typeof body.description === 'string' ? body.description.trim() : '';
  if (!description) {
    throw new Error('Description is required.');
  }

  const downloadsSize =
    typeof body.downloads_size === 'string' ? body.downloads_size.trim() : '';

  const rawDownloads = Number(body.downloads ?? 0);
  if (!Number.isFinite(rawDownloads) || rawDownloads < 0) {
    throw new Error('Downloads count must be a non-negative number.');
  }

  const downloadLink =
    typeof body.download_link === 'string' ? body.download_link.trim() : '';
  if (!downloadLink || !isValidHttpUrl(downloadLink)) {
    throw new Error('Download link must be a valid HTTP or HTTPS URL.');
  }

  const virustotalLink =
    typeof body.Virustotal_link === 'string' ? body.Virustotal_link.trim() : '';
  if (virustotalLink && !isValidHttpUrl(virustotalLink)) {
    throw new Error('VirusTotal link must be a valid HTTP or HTTPS URL.');
  }

  const adLink = typeof body.AD_link === 'string' ? body.AD_link.trim() : '';
  if (adLink && !isValidHttpUrl(adLink)) {
    throw new Error('AD link must be a valid HTTP or HTTPS URL.');
  }

  const modImage = typeof body.mod_image === 'string' ? body.mod_image.trim() : '';
  if (modImage && !isValidHttpUrl(modImage)) {
    throw new Error('Primary image must be a valid HTTP or HTTPS URL.');
  }

  const images = Array.isArray(body.images)
    ? body.images
        .filter((item): item is string => typeof item === 'string')
        .map((item) => item.trim())
        .filter(Boolean)
    : [];

  for (const imageUrl of images) {
    if (!isValidHttpUrl(imageUrl)) {
      throw new Error(`Invalid gallery image URL: "${imageUrl}"`);
    }
  }

  const tags = Array.isArray(body.tags)
    ? Array.from(
        new Set(
          body.tags
            .filter((item): item is string => typeof item === 'string')
            .map((item) => item.trim())
            .filter(Boolean)
        )
      )
    : [];

  const rawAdsMode = Number(body.ads_mode ?? 1);
  if (!Number.isFinite(rawAdsMode) || rawAdsMode < 0) {
    throw new Error('Ads mode must be a non-negative number.');
  }

  return {
    name,
    slug,
    description,
    author,
    game,
    brand: brand || 'Other',
    mod_type: modType,
    downloads_size: downloadsSize,
    downloads: Math.floor(rawDownloads),
    download_link: downloadLink,
    Virustotal_link: virustotalLink,
    AD_link: adLink,
    mod_image: modImage,
    images,
    tags,
    featured: Boolean(body.featured),
    ads_mode: Math.floor(rawAdsMode),
  };
}

export async function listDbMods(): Promise<{
  databaseName: string | null;
  total: number;
  mods: DbModRecord[];
}> {
  const conn = await connectToDatabase();
  const docs = await ModModel.find({})
    .sort({ updatedAt: -1, date_added: -1, _id: -1 })
    .lean();

  const mods = docs.map((doc) => serializeDbMod(doc as Record<string, unknown>));

  return {
    databaseName: conn.connection.name || null,
    total: mods.length,
    mods,
  };
}

export async function getDbModById(id: string): Promise<DbModRecord | null> {
  if (!mongoose.Types.ObjectId.isValid(id)) {
    return null;
  }

  await connectToDatabase();
  const doc = await ModModel.findById(id).lean();
  if (!doc) return null;

  return serializeDbMod(doc as Record<string, unknown>);
}

export async function updateDbModById(
  id: string,
  rawInput: unknown
): Promise<DbModRecord | null> {
  if (!mongoose.Types.ObjectId.isValid(id)) {
    return null;
  }

  const input = validateDbModUpdateInput(rawInput);
  await connectToDatabase();

  const objectId = new mongoose.Types.ObjectId(id);
  const existingSlugOwner = await ModModel.collection.findOne(
    { slug: input.slug, _id: { $ne: objectId } },
    { projection: { _id: 1 } }
  );
  if (existingSlugOwner) {
    throw new Error(`Slug "${input.slug}" is already used by another mod.`);
  }

  const updated = await ModModel.collection.findOneAndUpdate(
    { _id: objectId },
    {
      $set: {
        ...input,
        updatedAt: new Date(),
      },
    },
    { returnDocument: 'after' }
  );

  if (!updated) return null;
  return serializeDbMod(updated as Record<string, unknown>);
}

export async function deleteDbModById(id: string): Promise<boolean> {
  if (!mongoose.Types.ObjectId.isValid(id)) {
    return false;
  }

  await connectToDatabase();
  const objectId = new mongoose.Types.ObjectId(id);
  const result = await ModModel.collection.deleteOne({ _id: objectId });
  return result.deletedCount === 1;
}

export async function deleteDbModsByIds(ids: string[]): Promise<{
  deletedIds: string[];
  notFoundIds: string[];
}> {
  const uniqueIds = Array.from(new Set(ids.map((id) => id.trim()).filter(Boolean)));
  if (uniqueIds.length === 0) {
    return { deletedIds: [], notFoundIds: [] };
  }

  const validObjectIds = uniqueIds
    .filter((id) => mongoose.Types.ObjectId.isValid(id))
    .map((id) => new mongoose.Types.ObjectId(id));

  if (validObjectIds.length === 0) {
    return { deletedIds: [], notFoundIds: uniqueIds };
  }

  await connectToDatabase();
  const existingDocs = await ModModel.collection
    .find({ _id: { $in: validObjectIds } }, { projection: { _id: 1 } })
    .toArray();

  const existingIdSet = new Set(
    existingDocs.map((doc) => String(doc._id))
  );
  const deletedIds = uniqueIds.filter((id) => existingIdSet.has(id));
  const notFoundIds = uniqueIds.filter((id) => !existingIdSet.has(id));

  if (deletedIds.length > 0) {
    await ModModel.collection.deleteMany({
      _id: { $in: deletedIds.map((id) => new mongoose.Types.ObjectId(id)) },
    });
  }

  return { deletedIds, notFoundIds };
}

