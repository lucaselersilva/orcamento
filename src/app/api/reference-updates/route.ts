import { NextResponse } from "next/server";
import { syncConfiguredOfficialReferences } from "@/lib/official-reference-sync";

export async function POST(request: Request) {
  const token = process.env.REFERENCE_SYNC_TOKEN;

  if (!token) {
    return NextResponse.json({ error: "Configure REFERENCE_SYNC_TOKEN para habilitar a sincronizacao." }, { status: 500 });
  }

  const authorization = request.headers.get("authorization");
  if (authorization !== `Bearer ${token}`) {
    return NextResponse.json({ error: "Nao autorizado." }, { status: 401 });
  }

  const results = await syncConfiguredOfficialReferences();
  return NextResponse.json({ results });
}
