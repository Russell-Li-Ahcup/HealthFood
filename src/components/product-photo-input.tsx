"use client";

import { Camera, ImagePlus, Pencil, X } from "lucide-react";
import { useCallback, useEffect, useRef } from "react";
import { ProductPhotoPreview } from "@/components/product-photo-preview";
import { compressImage } from "@/lib/image";
import { cn } from "./ui";

async function applyPhotoFile(file: File | undefined, onImage: (url: string) => void) {
  if (!file) return;
  try {
    onImage(await compressImage(file));
  } catch (error) {
    alert(error instanceof Error ? error.message : "照片压缩失败");
  }
}

async function applyPhotoFromDataTransfer(dt: DataTransfer | null, onImage: (url: string) => void) {
  if (!dt) return false;
  const files = [...dt.files].filter((f) => f.type.startsWith("image/"));
  if (files.length > 0) {
    await applyPhotoFile(files[0], onImage);
    return true;
  }
  for (const item of [...dt.items]) {
    if (!item.type.startsWith("image/")) continue;
    const file = item.getAsFile();
    if (file) {
      await applyPhotoFile(file, onImage);
      return true;
    }
  }
  return false;
}

/** 在弹窗打开或组件激活时监听全局粘贴（截图 / 右键复制图片）。 */
export function useProductPhotoPaste(enabled: boolean, onImage: (url: string) => void) {
  const onImageRef = useRef(onImage);
  onImageRef.current = onImage;

  useEffect(() => {
    if (!enabled) return;
    const onPaste = (e: ClipboardEvent) => {
      void applyPhotoFromDataTransfer(e.clipboardData, onImageRef.current).then((ok) => {
        if (ok) e.preventDefault();
      });
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [enabled]);
}

export function ProductPhotoInput({
  image,
  onImageChange,
  pasteActive = true,
  compact,
  compactTile,
  objectContain,
  className,
}: {
  image?: string;
  onImageChange: (url: string | undefined) => void;
  /** 为 true 时可用 Ctrl+V 粘贴图片 */
  pasteActive?: boolean;
  compact?: boolean;
  /** 商品表单里的小格子（营养表 / 品牌） */
  compactTile?: boolean;
  objectContain?: boolean;
  className?: string;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  useProductPhotoPaste(pasteActive, onImageChange);

  const onDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault();
      void applyPhotoFromDataTransfer(e.dataTransfer, onImageChange);
    },
    [onImageChange],
  );

  if (compactTile) {
    return (
      <div className={cn("w-full", className)} onDrop={onDrop} onDragOver={(e) => e.preventDefault()}>
        {image ? (
          <div className="space-y-1">
            <ProductPhotoPreview src={image} name="包装图" className="!h-36 !w-full" size="lg" />
            <div className="flex gap-2">
              <button type="button" className="flex items-center gap-1 text-[10px] text-brand-600" onClick={() => fileRef.current?.click()}>
                <Pencil size={10} /> 更换
              </button>
              <button type="button" className="flex items-center gap-1 text-[10px] text-gray-400" onClick={() => onImageChange(undefined)}>
                <X size={10} /> 去掉
              </button>
            </div>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            className="relative h-36 w-full overflow-hidden rounded-xl bg-white ring-1 ring-gray-200"
          >
            <div className="flex h-full flex-col items-center justify-center gap-1 text-gray-400">
              <ImagePlus size={22} />
              <span className="text-[10px]">点选或拖入</span>
            </div>
          </button>
        )}
        <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={async (e) => { await applyPhotoFile(e.target.files?.[0], onImageChange); e.target.value = ""; }} />
      </div>
    );
  }

  if (compact) {
    return (
      <div className={cn("shrink-0", className)} onDrop={onDrop} onDragOver={(e) => e.preventDefault()}>
        {image ? (
          <div className="flex items-center gap-1">
            <ProductPhotoPreview src={image} name="包装图" size="sm" />
            <button type="button" className="rounded-lg p-1.5 text-gray-400 hover:bg-gray-100" onClick={() => fileRef.current?.click()} title="更换图片">
              <Pencil size={14} />
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            className="relative flex h-12 w-12 items-center justify-center rounded-xl bg-gray-100 text-gray-400 hover:bg-gray-200"
            title="相册选图 / 粘贴截图"
          >
            <Camera size={20} />
          </button>
        )}
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={async (e) => {
            await applyPhotoFile(e.target.files?.[0], onImageChange);
            e.target.value = "";
          }}
        />
      </div>
    );
  }

  return (
    <div className={className}>
      <button
        type="button"
        onClick={() => fileRef.current?.click()}
        onDrop={onDrop}
        onDragOver={(e) => e.preventDefault()}
        className="mb-2 w-full overflow-hidden rounded-2xl bg-gray-100 ring-1 ring-transparent transition hover:ring-brand-200"
      >
        {image ? (
          <img src={image} alt="" className="h-40 w-full object-cover" />
        ) : (
          <div className="flex h-32 flex-col items-center justify-center gap-1 text-gray-400">
            <ImagePlus size={28} />
            <span className="text-xs">点选相册、拖入图片，或 Ctrl+V 粘贴复制图</span>
          </div>
        )}
      </button>
      {image && (
        <button type="button" className="mb-2 flex items-center gap-1 text-xs text-gray-400" onClick={() => onImageChange(undefined)}>
          <X size={12} /> 去掉照片
        </button>
      )}
      <p className="mb-3 text-[11px] text-gray-400">本机单张上限 1MB，默认保持清晰。已选图片可点击查看大图。</p>
      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={async (e) => {
          await applyPhotoFile(e.target.files?.[0], onImageChange);
          e.target.value = "";
        }}
      />
    </div>
  );
}
