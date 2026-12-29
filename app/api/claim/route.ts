import { NextResponse } from "next/server";
import { supabase } from "@/lib/supabase";

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const { taskId, username, deviceId } = body ?? {};
    if (typeof taskId !== "string" || typeof username !== "string" || typeof deviceId !== "string") {
      return NextResponse.json({ error: "Eksik veya geçersiz bilgi." }, { status: 400 });
    }
    if (!/^[A-Za-z0-9_]{1,15}$/.test(username) || deviceId.length < 32 || deviceId.length > 200) {
      return NextResponse.json({ error: "Kullanıcı adı veya cihaz bilgisi geçersiz." }, { status: 400 });
    }
    const { data, error } = await supabase.rpc("claim_task", {
      p_task_id: taskId,
      p_username: username,
      p_device_id: deviceId
    });
    if (error) return NextResponse.json({ error: "Görev alınamadı. Veritabanı kurulumunu kontrol edin." }, { status: 500 });
    if (!data?.ok) return NextResponse.json({ error: data?.message ?? "Görev alınamadı." }, { status: 409 });
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ error: "İstek işlenemedi." }, { status: 400 });
  }
}
