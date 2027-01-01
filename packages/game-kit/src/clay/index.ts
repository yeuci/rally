/** The runtime half of tooling/clay: sculpted characters and things, baked rooms, and dust. */
export { type BakedMaterial, type BakedRoomOptions, bakedMaterial, fromLinear, makeSurroundings } from './room.ts';
export {
  type Actor,
  Cast,
  type CastOptions,
  type CastSize,
  type ClaySkin,
  clayMaterial,
  meshesOf,
  setSeatColor,
} from './cast.ts';
export { type Arm, armOf, reach } from './arms.ts';
export { type Burst, Flecks, makeBlobMaterial } from './flecks.ts';
export { loadPicture, pictureTexture, type PictureOptions, reflectionsTexture } from './pictures.ts';
