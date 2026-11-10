import { describe, expect, it } from "vitest";
import {
  buyGForQty,
  inferPortionStyle,
  productBuysByCount,
  productWholePackOnly,
  qtyTextLine,
  suggestBuyQtyForNeedG,
} from "@/lib/product-count";
import type { Product } from "@/lib/schema/data";

const banana: Product = {
  id: "b",
  updatedAt: "",
  name: "香蕉",
  buyMode: "count",
  countUnit: "根",
  countWeightG: 120,
  repeat: false,
  boughtCount: 0,
};

const bread: Product = {
  id: "br",
  updatedAt: "",
  name: "黄油面包",
  packG: 350,
  packPurchaseUnit: "包",
  countUnit: "片",
  piecesPerPack: 10,
  countWeightG: 35,
  repeat: false,
  boughtCount: 0,
};

describe("product-count", () => {
  it("buys bananas by count", () => {
    expect(productBuysByCount(banana)).toBe(true);
    expect(buyGForQty(banana, 3)).toBe(360);
    expect(suggestBuyQtyForNeedG(banana, 200)).toBe(2);
    expect(qtyTextLine(5, banana, undefined, 600)).toBe("5 根 · 约 600g");
  });

  it("shows pieces per pack on shopping line", () => {
    expect(qtyTextLine(2, bread, 350, 700)).toBe("2 包 × 10 片（350 g）");
  });

  it("infers whole-pack pudding", () => {
    expect(inferPortionStyle("Milbona HIGH PROTEIN PUDDING")).toBe("whole_pack");
    expect(productWholePackOnly({ portionStyle: "whole_pack", buyMode: "pack" })).toBe(true);
    expect(productWholePackOnly({ portionStyle: "whole_pack", buyMode: "pack", piecesPerPack: 10 })).toBe(false);
  });
});
