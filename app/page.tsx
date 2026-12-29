import { supabase } from "@/lib/supabase";
import TaskBoard from "@/components/TaskBoard";

export const dynamic = "force-dynamic";

export default async function Home() {
  const { data, error } = await supabase
    .from("tasks")
    .select("id,title,category,assigned_username,claimed_at")
    .order("sort_order", { ascending: true })
    .order("title", { ascending: true });

  return (
    <main className="shell">
      <header className="topbar">
        <a className="brand" href="/">#CTRL<span>DERNEĞİ</span></a>
        <a className="admin-link" href="/admin">Yönetici</a>
      </header>
      <section className="hero">
        <div className="eyebrow"><span className="live-dot" /> DERNEK ÜYELİK VE GÖREV PLATFORMU</div>
        <h1>Kullanıcı adının yanında <span>#CTRL</span> olanlar derneği.</h1>
        <p>Görevleri inceleyin, kullanıcı adınızla başvurun ve dernek çalışmalarına katılın.</p>
        <div className="hero-actions"><a href="#gorevler" className="primary-btn">Görevleri keşfet <span>↓</span></a><span className="hero-note">Tek kişi · Tek görev · Kalıcı atama</span></div>
      </section>
      {error ? <div className="notice error">Görevler yüklenemedi. Supabase SQL kurulumunu yaptığından emin ol.</div> :
        <TaskBoard initialTasks={data ?? []} />}
      <footer>© {new Date().getFullYear()} kullanıcıadınınyanında#CTRLolanlarderneği <span>Üyelik ve görev kayıt platformu.</span></footer>
    </main>
  );
}

