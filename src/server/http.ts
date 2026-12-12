import "server-only";
import { NextResponse } from "next/server";
import { AppError, dbErrorMessage } from "@/lib/errors";
import { ZodError } from "zod";

/** Respuesta JSON de error uniforme para route handlers. */
export function jsonError(error: unknown) {
  if (error instanceof AppError) return NextResponse.json({ error: error.message }, { status: error.status });
  if (error instanceof ZodError) return NextResponse.json({ error: error.issues[0]?.message ?? "Datos inválidos." }, { status: 400 });
  if (error && typeof error === "object" && ("code" in error || "message" in error)) {
    console.error("[vetguard] route error", error);
    return NextResponse.json({ error: dbErrorMessage(error as { message?: string; code?: string }) }, { status: 400 });
  }
  console.error("[vetguard] route error", error);
  return NextResponse.json({ error: "Error inesperado." }, { status: 500 });
}

export function csvResponse(csv: string, filename: string) {
  return new NextResponse(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename.replace(/[^\w.-]/g, "_")}"`,
      "Cache-Control": "no-store",
    },
  });
}
