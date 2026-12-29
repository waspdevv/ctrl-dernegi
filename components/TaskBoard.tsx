"use client";

import { useMemo, useState } from "react";

type Task = {
  id: string; title: string; category: string;
  assigned_username: string | null; claimed_at: string | null;
};

function deviceId() {
  const key = "ctrl_device_id";
  let value = localStorage.getItem(key);
  if (!value) {
    value = crypto.randomUUID() + crypto.randomUUID();
    localStorage.setItem(key, value);
  }
  return value;
}

function Avatar({ username }: { username: string }) {
  const [failed, setFailed] = useState(false);
  const initials = username.replace(/^@/, "").slice(0, 2).toUpperCase();
  return failed
    ? <div className="avatar fallback">{initials}</div>
    : <img className="avatar" src={`https://unavatar.io/x/${encodeURIComponent(username.replace(/^@/, ""))}`} alt={`${username} profil fotoğrafı`} onError={() => setFailed(true)} />;
}

export default function TaskBoard({ initialTasks }: { initialTasks: Task[] }) {
  const [tasks, setTasks] = useState(initialTasks);
  const [filter, setFilter] = useState("Tümü");
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<Task | null>(null);
  const [username, setUsername] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  const categories = useMemo(() => ["Tümü", ...Array.from(new Set(tasks.map(t => t.category)))], [tasks]);
  const visible = tasks.filter(t =>
    (filter === "Tümü" || t.category === filter) &&
    `${t.title} ${t.category} ${t.assigned_username ?? ""}`.toLocaleLowerCase("tr").includes(search.toLocaleLowerCase("tr"))
  );
  const filled = tasks.filter(t => t.assigned_username).length;
  const empty = tasks.length - filled;

  async function claim() {
    if (!selected) return;
    const clean = username.trim().replace(/^@/, "");
    if (!/^[A-Za-z0-9_]{1,15}$/.test(clean)) {
      setMessage("Geçerli bir X kullanıcı adı yaz. (En fazla 15 karakter, harf/rakam/alt çizgi.)");
      return;
    }
    setBusy(true); setMessage("");
    try {
      const res = await fetch("/api/claim", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ taskId: selected.id, username: clean, deviceId: deviceId() })
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || "Görev alınamadı.");
      setTasks(prev => prev.map(t => t.id === selected.id ? { ...t, assigned_username: clean, claimed_at: new Date().toISOString() } : t));
      setSelected(null); setUsername("");
      setMessage(`Tebrikler @${clean}! “${selected.title}” artık senin makamın.`);
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "Bir hata oluştu.");
    } finally { setBusy(false); }
  }

  return <>
    <section className="stats" id="gorevler">
      <div className="stat"><span>TOPLAM MAKAM</span><strong>{tasks.length}</strong></div>
      <div className="stat"><span>DOLU MAKAM</span><strong>{filled}</strong></div>
      <div className="stat"><span>BOŞ MAKAM</span><strong>{empty}</strong></div>
    </section>
    <section className="president">
      <div className="president-icon">♛</div>
      <div><div className="president-label">KURUCU / DERNEK BAŞKANI</div><strong>Dernek Başkanı</strong><a href="https://x.com/enesberrke" target="_blank" rel="noreferrer">@enesberrke ↗</a></div>
      <span className="status occupied">KALICI</span>
    </section>
    {message && <div className="notice">{message}</div>}
    <section className="board-heading">
      <div><div className="eyebrow">MAKAM ENVANTERİ</div><h2>Görev panosu</h2></div>
      <span className="board-count">{visible.length} / {tasks.length} görev</span>
    </section>
    <div className="toolbar">
      <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Görev veya kullanıcı ara..." aria-label="Görev ara" />
      <div className="filters">{categories.map(c => <button key={c} className={filter === c ? "filter active" : "filter"} onClick={() => setFilter(c)}>{c}</button>)}</div>
    </div>
    <div className="task-grid">
      {visible.map(task => <article className={`task-card ${task.assigned_username ? "is-taken" : ""}`} key={task.id}>
        <div className="task-card-top"><span className="category">{task.category}</span><span className={task.assigned_username ? "status occupied" : "status vacant"}>{task.assigned_username ? "DOLU" : "BOŞ"}</span></div>
        <h3>{task.title}</h3>
        {task.assigned_username ? <div className="holder"><Avatar username={task.assigned_username}/><div><a href={`https://x.com/${encodeURIComponent(task.assigned_username)}`} target="_blank" rel="noreferrer">@{task.assigned_username} ↗</a><small>Makam sahibi</small></div></div>
          : <div className="empty-holder"><span className="empty-avatar">?</span><span>Bu makam sahibini bekliyor.</span></div>}
        <button className={task.assigned_username ? "take-btn disabled" : "take-btn"} disabled={!!task.assigned_username} onClick={() => { setSelected(task); setMessage(""); }}>
          {task.assigned_username ? "Görev dolu" : "Görevi al"} <span>↗</span>
        </button>
      </article>)}
    </div>
    {visible.length === 0 && <div className="empty-state">Aramana uygun görev bulunamadı.</div>}
    {selected && <div className="modal-backdrop" onClick={() => !busy && setSelected(null)}>
      <div className="modal" onClick={e => e.stopPropagation()}>
        <button className="modal-close" onClick={() => setSelected(null)} aria-label="Kapat">×</button>
        <div className="eyebrow">YENİ MAKAM TALEBİ</div><h2>{selected.title}</h2>
        <p>Bu görevi almak için X kullanıcı adını yaz. Atama kalıcıdır; kullanıcılar görevlerini bırakamaz veya değiştiremez.</p>
        <label htmlFor="xusername">X kullanıcı adı</label>
        <div className="username-field"><span>@</span><input id="xusername" autoFocus value={username} onChange={e => setUsername(e.target.value)} placeholder="kullaniciadi" maxLength={15} /></div>
        <button className="primary-btn full" disabled={busy} onClick={claim}>{busy ? "İşleniyor..." : "Makamı üstlen"}</button>
        <small className="modal-footnote">Kullanıcı başına bir görev ve cihaz başına bir görev sınırı uygulanır. Cihaz kontrolü tarayıcı kimliğine dayanır; kesin kimlik doğrulaması değildir.</small>
      </div>
    </div>}
  </>;
}
