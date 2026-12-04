import { NextResponse } from "next/server";

/** Redireciona para um caminho do próprio app. O Location relativo mantém o host
 * da requisição (preview, produção ou teste local) sem depender de request.url. */
export function seeOther(path: string) {
  if (!path.startsWith("/") || path.startsWith("//")) throw new Error("Destino fora do app.");
  return new NextResponse(null, { status: 303, headers: { location: path } });
}
