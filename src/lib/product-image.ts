import { photosSignature, productPhotosList } from "@/lib/product-photos";
import type { Product } from "@/lib/schema/data";

/** 换图时递增版本；云端只在上传成功后对齐 imageSyncedRev，避免自动同步突然推大包。 */
export function applyProductImageChange(prev: Product | undefined, next: Omit<Product, "updatedAt">): Omit<Product, "updatedAt"> {
  const imageChanged = photosSignature(prev ?? {}) !== photosSignature(next);
  if (!imageChanged) {
    return {
      ...next,
      imageRev: prev?.imageRev ?? next.imageRev ?? 0,
      imageSyncedRev: prev?.imageSyncedRev ?? next.imageSyncedRev,
    };
  }
  const hasPhoto = productPhotosList(next).length > 0;
  const nextRev = (prev?.imageRev ?? 0) + 1;
  return {
    ...next,
    imageRev: nextRev,
    imageSyncedRev: hasPhoto ? prev?.imageSyncedRev : undefined,
  };
}

export function productImagePending(p: Product): boolean {
  if (productPhotosList(p).length === 0) return false;
  return (p.imageRev ?? 0) > (p.imageSyncedRev ?? -1);
}
