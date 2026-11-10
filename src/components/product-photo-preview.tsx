"use client";

/* eslint-disable @next/next/no-img-element */

import { ChevronLeft, ChevronRight, ImagePlus, X } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { PRODUCT_PHOTO_LABEL, type Product } from "@/lib/schema/data";
import { productCoverImage, productCoverPhotoIndex, productPhotosList } from "@/lib/product-photos";
import { cn } from "./ui";

export function ProductPhotoPreview({
  product,
  src,
  name,
  large,
  className,
  size = large ? "lg" : "md",
}: {
  product?: Pick<Product, "name" | "image" | "productPhotos">;
  src?: string;
  name: string;
  large?: boolean;
  className?: string;
  size?: "sm" | "md" | "lg";
}) {
  const photos = product ? productPhotosList(product) : src ? [{ role: "other" as const, dataUrl: src }] : [];
  const thumb = (product ? productCoverImage(product) : undefined) ?? src;
  const [open, setOpen] = useState(false);
  const [idx, setIdx] = useState(0);

  const sizeClass =
    size === "sm" ? "h-12 w-12" : size === "lg" ? "h-28 w-full" : "h-16 w-16";

  const go = useCallback(
    (delta: number) => {
      if (photos.length < 2) return;
      setIdx((i) => (i + delta + photos.length) % photos.length);
    },
    [photos.length],
  );

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
      if (e.key === "ArrowLeft") go(-1);
      if (e.key === "ArrowRight") go(1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, go]);

  return (
    <>
      <button
        type="button"
        className={cn("overflow-hidden rounded-xl bg-gray-100 ring-0 transition hover:ring-2 hover:ring-brand-300", sizeClass, className)}
        title={thumb ? "点击查看大图" : undefined}
        disabled={!thumb}
        onClick={(e) => {
          if (!thumb) return;
          e.stopPropagation();
          setIdx(product ? productCoverPhotoIndex(product) : 0);
          setOpen(true);
        }}
      >
        {thumb ? (
          <img src={thumb} alt={name} className={cn("h-full w-full bg-gray-100", size === "lg" ? "object-cover" : "object-cover")} />
        ) : (
          <div className={cn("flex h-full w-full items-center justify-center text-gray-400")}>
            <ImagePlus size={size === "lg" ? 28 : size === "sm" ? 16 : 18} />
          </div>
        )}
      </button>

      {open && photos.length > 0 && (
        <div
          className="fixed inset-0 z-[70] flex flex-col bg-black/92 p-4"
          onClick={() => setOpen(false)}
          role="dialog"
          aria-label={`${name} 包装图预览`}
        >
          <div className="mb-2 flex items-center justify-between gap-2 text-white" onClick={(e) => e.stopPropagation()}>
            <div className="min-w-0">
              <div className="truncate text-sm font-medium">{name}</div>
              <div className="text-xs text-white/70">
                {PRODUCT_PHOTO_LABEL[photos[idx].role]} · {idx + 1} / {photos.length}
              </div>
            </div>
            <button type="button" className="rounded-full p-2 text-white/80 hover:bg-white/10" onClick={() => setOpen(false)} aria-label="关闭">
              <X size={22} />
            </button>
          </div>
          <div className="relative flex min-h-0 flex-1 items-center justify-center" onClick={(e) => e.stopPropagation()}>
            {photos.length > 1 && (
              <button
                type="button"
                className="absolute left-0 z-10 rounded-full bg-black/40 p-2 text-white hover:bg-black/60"
                onClick={() => go(-1)}
                aria-label="上一张"
              >
                <ChevronLeft size={28} />
              </button>
            )}
            <img src={photos[idx].dataUrl} alt="" className="max-h-[78vh] max-w-full object-contain" />
            {photos.length > 1 && (
              <button
                type="button"
                className="absolute right-0 z-10 rounded-full bg-black/40 p-2 text-white hover:bg-black/60"
                onClick={() => go(1)}
                aria-label="下一张"
              >
                <ChevronRight size={28} />
              </button>
            )}
          </div>
          {photos.length > 1 && (
            <div className="mt-3 flex justify-center gap-2 overflow-x-auto pb-1" onClick={(e) => e.stopPropagation()}>
              {photos.map((p, i) => (
                <button
                  key={`${p.role}-${i}`}
                  type="button"
                  onClick={() => setIdx(i)}
                  className={cn(
                    "h-14 w-14 shrink-0 overflow-hidden rounded-lg ring-2",
                    i === idx ? "ring-brand-400" : "ring-transparent opacity-70",
                  )}
                >
                  <img src={p.dataUrl} alt="" className="h-full w-full object-cover" />
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </>
  );
}
