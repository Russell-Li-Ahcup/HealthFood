"use client";

import { useState } from "react";
import { ProductPhotoInput, useProductPhotoPaste } from "@/components/product-photo-input";
import { setProductPhotoRole } from "@/lib/product-photos";
import { PRODUCT_PHOTO_LABEL, type ProductPhotoItem, type ProductPhotoRole } from "@/lib/schema/data";
import { cn } from "./ui";

const DEFAULT_SLOTS: ProductPhotoRole[] = ["brand", "nutrition"];

export function ProductPhotosEditor({
  photos,
  onChange,
  pasteActive = true,
  className,
}: {
  photos: ProductPhotoItem[];
  onChange: (photos: ProductPhotoItem[]) => void;
  pasteActive?: boolean;
  className?: string;
}) {
  const [pasteTarget, setPasteTarget] = useState<ProductPhotoRole>("brand");
  const [extraSlots, setExtraSlots] = useState(0);
  const otherPhotos = photos.filter((p) => p.role === "other");

  const setRole = (role: ProductPhotoRole, dataUrl: string | undefined) => {
    onChange(setProductPhotoRole(photos, role, dataUrl));
  };

  useProductPhotoPaste(pasteActive, (url) => {
    if (pasteTarget === "other") onChange(url ? [...photos, { role: "other", dataUrl: url }] : photos);
    else setRole(pasteTarget, url);
  });

  return (
    <div className={cn("space-y-3", className)}>
      <p className="text-sm text-gray-600">建议拍两张：左侧品牌包装、右侧营养表（列表默认显示品牌图）。先点某一格，再 Ctrl+V 会贴到该格。</p>
      <div className="grid gap-3 sm:grid-cols-2">
        {DEFAULT_SLOTS.map((role) => (
          <PhotoSlot
            key={role}
            label={PRODUCT_PHOTO_LABEL[role]}
            image={photos.find((p) => p.role === role)?.dataUrl}
            active={pasteTarget === role}
            onFocus={() => setPasteTarget(role)}
            onChange={(url) => setRole(role, url)}
          />
        ))}
      </div>
      {otherPhotos.map((p, i) => (
        <PhotoSlot
          key={`other-${i}-${p.dataUrl.slice(0, 12)}`}
          label={`${PRODUCT_PHOTO_LABEL.other} ${i + 1}`}
          image={p.dataUrl}
          active={pasteTarget === "other"}
          onFocus={() => setPasteTarget("other")}
          onChange={(url) => {
            const without = photos.filter((x) => x !== p);
            onChange(url ? [...without, { role: "other", dataUrl: url }] : without);
          }}
        />
      ))}
      {extraSlots > otherPhotos.length && (
        <PhotoSlot
          label={PRODUCT_PHOTO_LABEL.other}
          active={pasteTarget === "other"}
          onFocus={() => setPasteTarget("other")}
          onChange={(url) => {
            if (url) {
              onChange([...photos, { role: "other", dataUrl: url }]);
              setExtraSlots(0);
            }
          }}
        />
      )}
      {otherPhotos.length < 3 && (
        <button
          type="button"
          className="text-xs text-brand-600 hover:underline"
          onClick={() => {
            setPasteTarget("other");
            setExtraSlots((n) => n + 1);
          }}
        >
          + 再加一张其他角度
        </button>
      )}
      <p className="text-[11px] text-gray-400">点击图片可全屏预览；每张本机上限 1MB。</p>
    </div>
  );
}

function PhotoSlot({
  label,
  image,
  active,
  onFocus,
  onChange,
}: {
  label: string;
  image?: string;
  active?: boolean;
  onFocus: () => void;
  onChange: (url: string | undefined) => void;
}) {
  return (
    <div
      className={cn(
        "rounded-2xl p-2 ring-2 transition",
        active ? "bg-brand-50/50 ring-brand-400" : "bg-gray-50 ring-transparent",
      )}
      onPointerDown={onFocus}
    >
      <div className="mb-1.5 text-xs font-medium text-gray-700">{label}</div>
      <ProductPhotoInput image={image} onImageChange={onChange} pasteActive={false} compactTile objectContain />
    </div>
  );
}
