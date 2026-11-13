import { packProductPhotos, productCoverImage } from "@/lib/product-photos";

/** 商品包装照：本机保留清晰图，仅在上限内轻量压缩。 */
export const IMAGE_LOCAL_MAX_EDGE = 1280;
export const IMAGE_LOCAL_MIN_EDGE = 720;
export const IMAGE_LOCAL_MAX_BYTES = 1_000_000;
export const IMAGE_MAX_INPUT_BYTES = 12 * 1024 * 1024;

const START_QUALITY = 0.9;
const MID_QUALITY = 0.82;
const MIN_QUALITY = 0.74;
const QUALITY_STEP = 0.04;

/** @deprecated 旧逻辑用 18KB，现改为本地上限。保留导出以免旧测试引用。 */
export const IMAGE_TARGET_BYTES = IMAGE_LOCAL_MAX_BYTES;
export const IMAGE_HARD_MAX_BYTES = IMAGE_LOCAL_MAX_BYTES;

export function dataUrlBytes(dataUrl: string): number {
  const comma = dataUrl.indexOf(",");
  const b64 = comma >= 0 ? dataUrl.slice(comma + 1) : dataUrl;
  const padding = b64.endsWith("==") ? 2 : b64.endsWith("=") ? 1 : 0;
  return Math.max(0, Math.floor((b64.length * 3) / 4) - padding);
}

export function imageNeedsShrink(dataUrl: string): boolean {
  return dataUrl.startsWith("data:image/") && dataUrlBytes(dataUrl) > IMAGE_LOCAL_MAX_BYTES;
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("无法读取压缩结果"));
    reader.readAsDataURL(blob);
  });
}

function canvasToJpeg(canvas: HTMLCanvasElement, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("无法压缩图片"))), "image/jpeg", quality);
  });
}

function drawScaled(source: ImageBitmap, edge: number): HTMLCanvasElement {
  const scale = Math.min(1, edge / Math.max(source.width, source.height));
  const width = Math.max(1, Math.round(source.width * scale));
  const height = Math.max(1, Math.round(source.height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d", { alpha: false });
  if (!ctx) throw new Error("无法处理图片");
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(source, 0, 0, width, height);
  return canvas;
}

/** 优先保持清晰度，只有超过本地上限才逐步降质量 / 略缩小边长。 */
async function encodeForLocal(source: ImageBitmap): Promise<string> {
  let edge = Math.min(IMAGE_LOCAL_MAX_EDGE, Math.max(source.width, source.height));
  let best: { url: string; bytes: number } | undefined;

  for (let round = 0; round < 8; round++) {
    const canvas = drawScaled(source, edge);
    for (const quality of [START_QUALITY, MID_QUALITY, ...Array.from({ length: 5 }, (_, i) => MID_QUALITY - (i + 1) * QUALITY_STEP), MIN_QUALITY]) {
      if (quality < MIN_QUALITY - 1e-6) continue;
      const blob = await canvasToJpeg(canvas, quality);
      if (!best || blob.size < best.bytes) best = { url: await blobToDataUrl(blob), bytes: blob.size };
      if (blob.size <= IMAGE_LOCAL_MAX_BYTES) return best.url;
    }
    if (edge <= IMAGE_LOCAL_MIN_EDGE) break;
    edge = Math.max(IMAGE_LOCAL_MIN_EDGE, Math.round(edge * 0.88));
  }

  if (!best) throw new Error("无法压缩图片");
  if (best.bytes > IMAGE_LOCAL_MAX_BYTES) {
    throw new Error(`照片超过本机上限（约 ${Math.round(IMAGE_LOCAL_MAX_BYTES / 1024)}KB），请换一张更小的图或先裁剪后再添加`);
  }
  return best.url;
}

async function bitmapFrom(source: Blob | File): Promise<ImageBitmap> {
  try {
    return await createImageBitmap(source, { imageOrientation: "from-image" });
  } catch {
    try {
      return await createImageBitmap(source);
    } catch {
      throw new Error("无法读取这张照片，请换一张或改用相册里的 JPEG / PNG");
    }
  }
}

export function formatImageBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

/** 把包装照片存成本机 JPEG；超上限才压缩，默认尽量清晰。 */
export async function compressImage(file: File): Promise<string> {
  if (file.size > IMAGE_MAX_INPUT_BYTES) throw new Error("照片超过 12MB，请换一张或先在相册里缩小");
  const bitmap = await bitmapFrom(file);
  try {
    return await encodeForLocal(bitmap);
  } finally {
    bitmap.close();
  }
}

/** 启动时只收拾超过本地上限的旧图，不会把清晰图压糊。 */
export async function compressDataUrl(dataUrl: string): Promise<string> {
  if (!imageNeedsShrink(dataUrl)) return dataUrl;
  const response = await fetch(dataUrl);
  const blob = await response.blob();
  const bitmap = await bitmapFrom(blob);
  try {
    const next = await encodeForLocal(bitmap);
    return dataUrlBytes(next) < dataUrlBytes(dataUrl) ? next : dataUrl;
  } finally {
    bitmap.close();
  }
}

type ShrinkProduct = { image?: string; productPhotos?: { role: string; dataUrl: string }[]; updatedAt: string };

async function shrinkPhotoList<T extends ShrinkProduct>(product: T, now: string): Promise<{ product: T; changed: boolean }> {
  let changed = false;
  let image = product.image;
  if (image && imageNeedsShrink(image)) {
    try {
      const next = await compressDataUrl(image);
      if (next !== image) {
        image = next;
        changed = true;
      }
    } catch {
      /* keep */
    }
  }
  let productPhotos = product.productPhotos;
  if (productPhotos?.length) {
    const nextPhotos = [];
    for (const ph of productPhotos) {
      if (!imageNeedsShrink(ph.dataUrl)) {
        nextPhotos.push(ph);
        continue;
      }
      try {
        const dataUrl = await compressDataUrl(ph.dataUrl);
        if (dataUrl !== ph.dataUrl) {
          nextPhotos.push({ ...ph, dataUrl });
          changed = true;
        } else nextPhotos.push(ph);
      } catch {
        nextPhotos.push(ph);
      }
    }
    productPhotos = nextPhotos;
  }
  const packed = productPhotos?.length ? packProductPhotos(productPhotos as import("@/lib/schema/data").ProductPhotoItem[]) : {};
  const cover =
    packed.image ??
    image ??
    productCoverImage({ image, productPhotos: productPhotos as import("@/lib/schema/data").ProductPhotoItem[] | undefined });
  if (!changed) return { product, changed: false };
  return { product: { ...product, ...packed, image: cover, productPhotos: packed.productPhotos ?? productPhotos, updatedAt: now }, changed: true };
}

export async function shrinkOversizedProductImages<T extends { products: ShrinkProduct[] }>(data: T, now: string): Promise<T | null> {
  let any = false;
  const products = [];
  for (const product of data.products) {
    const { product: next, changed } = await shrinkPhotoList(product, now);
    products.push(next);
    if (changed) any = true;
  }
  return any ? { ...data, products } : null;
}
