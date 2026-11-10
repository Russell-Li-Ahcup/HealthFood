import { dataUrlBytes } from "@/lib/image";
import { productPhotosBytes, productPhotosList } from "@/lib/product-photos";
import type { HealthData, Product } from "@/lib/schema/data";

export function pendingProductImages(data: HealthData): { count: number; bytes: number } {
  let count = 0;
  let bytes = 0;
  for (const p of data.products) {
    if (productPhotosList(p).length === 0) continue;
    const rev = p.imageRev ?? 0;
    const synced = p.imageSyncedRev ?? -1;
    if (rev > synced) {
      count++;
      bytes += productPhotosBytes(p);
    }
  }
  return { count, bytes };
}

export function shouldIncludeImagesInPush(syncProductImages: boolean, syncImagesOnSave: boolean, manualInclude?: boolean): boolean {
  if (manualInclude === true) return syncProductImages;
  if (manualInclude === false) return false;
  return syncProductImages && syncImagesOnSave;
}

/** 上传时去掉图片，避免把大图写进云盘 JSON。 */
export function stripProductImages(data: HealthData): HealthData {
  return {
    ...data,
    products: data.products.map((p) => {
      if (!p.image && !p.productPhotos?.length) return p;
      const { image: _i, productPhotos: _p, ...rest } = p;
      return rest as Product;
    }),
  };
}

export function markProductImagesSynced(data: HealthData): HealthData {
  return {
    ...data,
    products: data.products.map((p) =>
      productPhotosList(p).length > 0 ? { ...p, imageSyncedRev: p.imageRev ?? p.imageSyncedRev ?? 0 } : p,
    ),
  };
}

export function prepareDataForPush(data: HealthData, includeImages: boolean): HealthData {
  return includeImages ? data : stripProductImages(data);
}
