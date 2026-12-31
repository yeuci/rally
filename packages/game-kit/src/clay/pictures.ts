import {
  ADDRESS_CLAMP_TO_EDGE,
  ADDRESS_REPEAT,
  type Application,
  FILTER_LINEAR,
  FILTER_LINEAR_MIPMAP_LINEAR,
  FloatPacking,
  PIXELFORMAT_RGBA16F,
  PIXELFORMAT_RGBA8,
  PIXELFORMAT_SRGBA8,
  TEXTUREPROJECTION_EQUIRECT,
  Texture,
} from 'playcanvas';
import { modelUrl } from '../models.ts';

/** The pictures that come with sculpted models (tooling/clay). */

/** Load `./models/<file>` out of a game's `import.meta.glob` of its pictures. */
export async function loadPicture(files: Readonly<Record<string, string>>, file: string): Promise<HTMLImageElement> {
  const img = new Image();
  img.src = modelUrl(files, file);
  await img.decode().catch(() => {
    throw new Error(`${file} did not load`);
  });
  return img;
}

export interface PictureOptions {
  /** Numbers rather than colours (normals, masks): not sRGB. */
  data?: boolean;
  /** Does not tile. */
  clamp?: boolean;
}

export function pictureTexture(
  app: Application,
  name: string,
  img: HTMLImageElement,
  { data = false, clamp = false }: PictureOptions = {},
): Texture {
  const address = clamp ? ADDRESS_CLAMP_TO_EDGE : ADDRESS_REPEAT;
  const texture = new Texture(app.graphicsDevice, {
    name,
    width: img.naturalWidth,
    height: img.naturalHeight,
    format: data ? PIXELFORMAT_RGBA8 : PIXELFORMAT_SRGBA8,
    mipmaps: true,
    anisotropy: 4,
    minFilter: FILTER_LINEAR_MIPMAP_LINEAR,
    magFilter: FILTER_LINEAR,
    addressU: address,
    addressV: address,
    flipY: false,
  });
  texture.setSource(img);
  return texture;
}

/** A room all round, equirectangular: the picture holds sqrt(light / scale), the texture light, as half floats. */
export function reflectionsTexture(app: Application, img: HTMLImageElement, scale: number): Texture {
  const { naturalWidth: width, naturalHeight: height } = img;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(img, 0, 0);
  const bytes = ctx.getImageData(0, 0, width, height).data;
  const half = Uint16Array.from({ length: 256 }, (_, v) => FloatPacking.float2Half((v / 255) ** 2 * scale));
  const one = FloatPacking.float2Half(1);
  const texture = new Texture(app.graphicsDevice, {
    name: 'reflections',
    width,
    height,
    format: PIXELFORMAT_RGBA16F,
    projection: TEXTUREPROJECTION_EQUIRECT,
    mipmaps: false,
    minFilter: FILTER_LINEAR,
    magFilter: FILTER_LINEAR,
    addressU: ADDRESS_CLAMP_TO_EDGE,
    addressV: ADDRESS_CLAMP_TO_EDGE,
  });
  const out = texture.lock() as Uint16Array;
  for (let i = 0; i < bytes.length; i++) out[i] = i % 4 === 3 ? one : half[bytes[i]!]!;
  texture.unlock();
  return texture;
}
