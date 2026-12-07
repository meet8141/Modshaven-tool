import mongoose, { Schema, type InferSchemaType, type Model } from 'mongoose';

const modSchema = new Schema(
  {
    download_link: { type: String, required: false },
  },
  {
    collection: 'mods',
    strict: false,
  }
);

export type ModDocument = InferSchemaType<typeof modSchema>;

export const ModModel: Model<ModDocument> =
  (mongoose.models.Mod as Model<ModDocument> | undefined) ??
  mongoose.model<ModDocument>('Mod', modSchema, 'mods');

