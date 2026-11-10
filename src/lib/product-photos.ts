import { dataUrlBytes } from "@/lib/image";
import type { Product, ProductPhotoItem, ProductPhotoRole } from "@/lib/schema/data";

export function productPhotosList(p: Pick<Product, "image" | "productPhotos">): ProductPhotoItem[] {
  if (p.productPhotos?.length) return p.productPhotos;
  if (p.image) return [{ role: "other", dataUrl: p.image }];
  return [];
}

/** 列表缩略图与 `Product.image`：优先品牌图，其次营养表。 */
export function productCoverImage(p: Pick<Product, "image" | "productPhotos">): string | undefined {
  const list = productPhotosList(p);
  return (
    list.find((x) => x.role === "brand")?.dataUrl ??
    list.find((x) => x.role === "nutrition")?.dataUrl ??
    list[0]?.dataUrl ??
    p.image
  );
}

export function productCoverPhotoIndex(p: Pick<Product, "image" | "productPhotos">): number {
  const list = productPhotosList(p);
  const cover = productCoverImage(p);
  if (!cover) return 0;
  const i = list.findIndex((x) => x.dataUrl === cover);
  return i >= 0 ? i : 0;
}

export function photosSignature(p: Pick<Product, "image" | "productPhotos">): string {
  return JSON.stringify(productPhotosList(p).map((x) => [x.role, x.dataUrl] as const));
}

export function setProductPhotoRole(list: ProductPhotoItem[], role: ProductPhotoRole, dataUrl: string | undefined): ProductPhotoItem[] {
  const rest = list.filter((x) => x.role !== role);
  if (!dataUrl) return rest;
  return [...rest, { role, dataUrl }];
}

export function packProductPhotos(photos: ProductPhotoItem[]): Pick<Product, "productPhotos" | "image"> {
  const clean = photos.filter((p) => p.dataUrl);
  if (clean.length === 0) return { productPhotos: undefined, image: undefined };
  const cover = productCoverImage({ productPhotos: clean });
  return { productPhotos: clean, image: cover };
}

export function productPhotosBytes(p: Product): number {
  return productPhotosList(p).reduce((s, x) => s + dataUrlBytes(x.dataUrl), 0);
}
