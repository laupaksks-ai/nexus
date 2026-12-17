import { describe, expect, it } from "vitest";
import { addToCart, cartTotals, exactMatch, parseQuantityPrefix, paymentStatus, searchProducts, suggestedCash, type CartLine } from "@/modules/sales/cart";

const line = (over: Partial<CartLine>): CartLine => ({ key: "k", productId: "p", name: "X", unit: "unit", price: 100, quantity: 1, discount: 0, stock: 10, ...over });

describe("carrito del punto de venta", () => {
  it("calcula como la base: redondeo por línea, descuentos de línea y global", () => {
    const t = cartTotals([line({ price: 1500, quantity: 2 }), line({ price: 333.33, quantity: 0.375, unit: "kg", discount: 0.5 })], 100);
    // 3000 + round(124.99875,2)=125.00 − 0.50 = 3124.50 − 100
    expect(t.gross).toBe(3125);
    expect(t.subtotal).toBe(3124.5);
    expect(t.lineDiscounts).toBe(0.5);
    expect(t.total).toBe(3024.5);
  });

  it("el descuento global no puede superar el subtotal", () => {
    expect(cartTotals([line({ price: 100 })], 500).total).toBe(0);
  });

  it("solo el efectivo da vuelto", () => {
    expect(paymentStatus(1500, [{ methodId: "c", kind: "cash", amount: 2000 }])).toMatchObject({ ok: true, change: 500, missing: 0 });
    expect(paymentStatus(1500, [{ methodId: "t", kind: "transfer", amount: 2000 }])).toMatchObject({ ok: false, nonCashExceeds: true });
    expect(paymentStatus(1500, [{ methodId: "t", kind: "card", amount: 1000 }, { methodId: "c", kind: "cash", amount: 1000 }])).toMatchObject({ ok: true, change: 500 });
    expect(paymentStatus(1500, [{ methodId: "c", kind: "cash", amount: 1000 }])).toMatchObject({ ok: false, missing: 500 });
  });

  it("sugiere billetes para pagar", () => {
    expect(suggestedCash(1350)).toEqual([1350, 1400, 1500, 2000, 10000]);
  });

  it("interpreta cantidad × código", () => {
    expect(parseQuantityPrefix("3*7790895000997")).toEqual({ quantity: 3, term: "7790895000997" });
    expect(parseQuantityPrefix("0,5x queso")).toEqual({ quantity: 0.5, term: "queso" });
    expect(parseQuantityPrefix("alfajor")).toEqual({ quantity: 1, term: "alfajor" });
  });

  it("busca sin acentos y por código exacto", () => {
    const ps = [
      { id: "1", name: "Agua mineral sin gas", code: "P-00001", barcode: "779000111", brand: "Villa" },
      { id: "2", name: "Alfajor de maicena", code: "P-00002", barcode: null, brand: null },
      { id: "3", name: "Café molido", code: "CAF", barcode: "779000222", brand: null },
    ];
    expect(searchProducts(ps, "cafe").map((p) => p.id)).toEqual(["3"]);
    expect(searchProducts(ps, "sin agua").map((p) => p.id)).toEqual(["1"]);
    expect(exactMatch(ps, "779000222")?.id).toBe("3");
    expect(exactMatch(ps, "p-00002")?.id).toBe("2");
    expect(exactMatch(ps, "77900")).toBeNull();
  });

  it("suma cantidades del mismo producto y lo sube al principio", () => {
    const p = { id: "a", name: "A", unit: "unit" as const, price: 10, stock: 5 };
    const q = { id: "b", name: "B", unit: "unit" as const, price: 20, stock: 5 };
    let cart = addToCart([], p, 1);
    cart = addToCart(cart, q, 2);
    cart = addToCart(cart, p, 2);
    expect(cart.map((l) => [l.productId, l.quantity])).toEqual([
      ["a", 3],
      ["b", 2],
    ]);
  });
});
