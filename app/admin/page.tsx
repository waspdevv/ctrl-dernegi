"use client";

import { useState } from "react";

type Task = { id: string; title: string; category: string; assigned_username: string | null };

export default function AdminPage() {
  const [password, setPassword] = useState("");
  const [tasks, setTasks] = useState<Task[]>([]);
  const [authenticated, setAuthenticated] = useState(false);
  const [error, setError] = useState("");
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState("Genel");
  const [busy, setBusy] = useState(false);

  async function action(payload: Record<string, unknown>) {
    setBusy(true); setError("");
    try {
      const res = await fetch("/api/admin", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ password, ...payload }) });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "İşlem başarısız.");
      if (data.tasks) setTasks(data.tasks);
      return data;
    } catch (e) { setError(e instanceof Error ? e.message : "Hata."); }
    finally { setBusy(false); }
  }

  async function login() {
    const data = await action({ action: "list" });
    if (data?.tasks) setAuthenticated(true);
  }

  if (!authenticated) return <main className="admin-shell"><a className="brand" href="/">#CTRL<span>DERNEĞİ</span></a><div className="admin-login"><div className="eyebrow">YETKİLİ ERİŞİMİ</div><h1>Yönetici paneli</h1><p>Devam etmek için yönetici parolasını gir.</p><input type="password" value={password} onChange={e => setPassword(e.target.value)} placeholder="Yönetici parolası" onKeyDown={e => e.key === "Enter" && login()}/><button className="primary-btn full" disabled={busy} onClick={login}>Panele giriş yap</button>{error && <div className="notice error">{error}</div>}<a className="back-link" href="/">← Ana sayfaya dön</a></div></main>;

  return <main className="admin-shell"><header className="topbar"><a className="brand" href="/">#CTRL<span>DERNEĞİ</span></a><span className="status occupied">YÖNETİCİ OTURUMU</span></header>
    <div className="admin-content"><div className="eyebrow">KONTROL MERKEZİ</div><h1>Yönetim paneli</h1><p>Görevleri yönet. Görev sahibi değişiklikleri burada yapılabilir.</p>
      <section className="admin-add"><h2>Yeni görev ekle</h2><div className="admin-form"><input value={title} onChange={e => setTitle(e.target.value)} placeholder="Görev adı"/><input value={category} onChange={e => setCategory(e.target.value)} placeholder="Kategori"/><button className="primary-btn" disabled={busy || !title.trim()} onClick={async () => { const d = await action({ action: "add", title, category }); if (d) setTitle(""); }}>Görev ekle</button></div></section>
      {error && <div className="notice error">{error}</div>}
      <div className="admin-list-head"><h2>Tüm görevler</h2><button className="filter" onClick={() => action({ action: "list" })}>Yenile ↻</button></div>
      <div className="admin-list">{tasks.map(t => <div className="admin-row" key={t.id}><div><strong>{t.title}</strong><small>{t.category} · {t.assigned_username ? `@${t.assigned_username}` : "Boş"}</small></div><div className="admin-actions">{t.assigned_username && <button className="filter" disabled={busy} onClick={() => action({ action: "release", taskId: t.id })}>Boşalt</button>}<button className="filter danger-btn" disabled={busy} onClick={() => confirm(`“${t.title}” silinsin mi?`) && action({ action: "delete", taskId: t.id })}>Sil</button></div></div>)}</div>
    </div>
  </main>;
}
