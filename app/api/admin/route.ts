import { NextResponse } from "next/server";
import { adminSupabase, isAdminPasswordValid } from "@/lib/admin";

export async function POST(req: Request) {
  try {
    const body = await req.json();
    if (!isAdminPasswordValid(body?.password)) {
      return NextResponse.json({ error: "Yönetici parolası hatalı." }, { status: 401 });
    }
    const db = adminSupabase();
    const action = body.action;
    if (action === "list") {
      const { data, error } = await db.from("tasks").select("id,title,category,assigned_username").order("sort_order").order("title");
      if (error) throw error;
      return NextResponse.json({ tasks: data });
    }
    if (action === "add") {
      const title = String(body.title ?? "").trim().slice(0, 100);
      const category = String(body.category ?? "Genel").trim().slice(0, 60) || "Genel";
      if (!title) return NextResponse.json({ error: "Görev adı gerekli." }, { status: 400 });
      const { error } = await db.from("tasks").insert({ title, category });
      if (error) throw error;
      const { data } = await db.from("tasks").select("id,title,category,assigned_username").order("sort_order").order("title");
      return NextResponse.json({ tasks: data });
    }
    if (action === "release" && typeof body.taskId === "string") {
      if (body.taskId === "00000000-0000-0000-0000-000000000001") {
        return NextResponse.json({ error: "Kurucu başkanlık görevi boşaltılamaz." }, { status: 400 });
      }
      const { error } = await db.from("tasks").update({ assigned_username: null, device_hash: null, claimed_at: null }).eq("id", body.taskId);
      if (error) throw error;
    } else if (action === "delete" && typeof body.taskId === "string") {
      if (body.taskId === "00000000-0000-0000-0000-000000000001") {
        return NextResponse.json({ error: "Kurucu başkanlık görevi silinemez." }, { status: 400 });
      }
      const { error } = await db.from("tasks").delete().eq("id", body.taskId);
      if (error) throw error;
    } else if (!["release", "delete"].includes(action)) {
      return NextResponse.json({ error: "Bilinmeyen işlem." }, { status: 400 });
    }
    const { data, error } = await db.from("tasks").select("id,title,category,assigned_username").order("sort_order").order("title");
    if (error) throw error;
    return NextResponse.json({ tasks: data });
  } catch {
    return NextResponse.json({ error: "Sunucu işlemi başarısız. Supabase ayarlarını kontrol edin." }, { status: 500 });
  }
}
