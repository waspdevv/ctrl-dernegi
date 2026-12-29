-- CTRL Derneği database setup
create extension if not exists pgcrypto;

create table if not exists public.tasks (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  category text not null default 'Genel',
  assigned_username text,
  device_hash text,
  claimed_at timestamptz,
  sort_order integer not null default 1000,
  created_at timestamptz not null default now()
);

create unique index if not exists tasks_username_unique
  on public.tasks (lower(assigned_username))
  where assigned_username is not null;

create unique index if not exists tasks_device_unique
  on public.tasks (device_hash)
  where device_hash is not null;

alter table public.tasks enable row level security;

drop policy if exists "Public can read tasks" on public.tasks;
create policy "Public can read tasks"
  on public.tasks for select to anon, authenticated using (true);

grant select on public.tasks to anon, authenticated;
revoke insert, update, delete on public.tasks from anon, authenticated;

-- Transaction-safe claim: one account name and one browser identity can own at most one task.
create or replace function public.claim_task(
  p_task_id uuid,
  p_username text,
  p_device_id text
) returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  clean_username text := regexp_replace(trim(p_username), '^@', '');
  clean_device_hash text := encode(digest(p_device_id, 'sha256'), 'hex');
  changed_id uuid;
begin
  if clean_username !~ '^[A-Za-z0-9_]{1,15}$' then
    return jsonb_build_object('ok', false, 'message', 'Geçerli bir X kullanıcı adı gir.');
  end if;
  if length(p_device_id) < 32 or length(p_device_id) > 200 then
    return jsonb_build_object('ok', false, 'message', 'Cihaz bilgisi geçersiz.');
  end if;

  if exists (select 1 from public.tasks where lower(assigned_username) = lower(clean_username)) then
    return jsonb_build_object('ok', false, 'message', 'Bu X kullanıcı adı zaten bir görev almış.');
  end if;
  if exists (select 1 from public.tasks where device_hash = clean_device_hash) then
    return jsonb_build_object('ok', false, 'message', 'Bu cihazdan daha önce bir görev alınmış.');
  end if;

  update public.tasks
    set assigned_username = clean_username,
        device_hash = clean_device_hash,
        claimed_at = now()
    where id = p_task_id and assigned_username is null
    returning id into changed_id;

  if changed_id is null then
    return jsonb_build_object('ok', false, 'message', 'Bu görev başka biri tarafından alınmış.');
  end if;

  return jsonb_build_object('ok', true, 'task_id', changed_id);
exception
  when unique_violation then
    return jsonb_build_object('ok', false, 'message', 'Bu kullanıcı adı veya cihaz zaten bir görev almış.');
end;
$$;

revoke all on function public.claim_task(uuid, text, text) from public;
grant execute on function public.claim_task(uuid, text, text) to anon, authenticated;

-- 299 generated open roles + the permanently assigned founder/president role = 300.
insert into public.tasks (id, title, category, assigned_username, sort_order)
values (
  '00000000-0000-0000-0000-000000000001',
  'Dernek Başkanı',
  'Yönetim',
  'enesberrke',
  1
)
on conflict (id) do update set title = excluded.title, category = excluded.category, assigned_username = excluded.assigned_username, sort_order = excluded.sort_order;

with departments(category, names) as (
  values
  ('Yönetim', array['Genel Sekreter','Başkan Yardımcısı','Yönetim Kurulu Üyesi','Karar Defteri Sorumlusu','Makam Mührü Muhafızı','Protokol Müdürü','Tören Amiri','Resmî Yazışmalar Uzmanı','Toplantı Koordinatörü','Gündem Belirleme Uzmanı']),
  ('Çay ve Kahve', array['Çaycı','Kahveci','Bardak Dizme Uzmanı','Şeker Kontrolörü','Demlik Koruyucusu','Kettle Sorumlusu','Kahve Köpüğü Denetçisi','Çay Kaşığı Saymanı','Su Isıtma Müdürü','İkram Koordinatörü']),
  ('Temizlik', array['Temizlik Görevlisi','Masa Silme Uzmanı','Klavye Toz Alma Uzmanı','Paspas Koordinatörü','Çöp Takip Memuru','Cam Parlatma Uzmanı','Sandalye Altı Denetçisi','Temizlik Malzemeleri Müdürü','Leke Araştırmacısı','Hijyen Başmüfettişi']),
  ('Teknoloji', array['CTRL Tuşu Koruyucusu','Caps Lock Denetçisi','Wi-Fi Sinyal Bekçisi','Şarj Kablosu Sorumlusu','Mouse Pad Müfettişi','Klavye Test Uzmanı','Bilgisayar Açma Yetkilisi','Yazıcıyla İletişim Uzmanı','Sekme Düzenleme Müdürü','Dosya Adlandırma Uzmanı']),
  ('Güvenlik', array['Kapı Nöbetçisi','Sandalye Güvenlik Amiri','Şifre Hatırlatma Görevlisi','Giriş Çıkış Kontrolörü','Rozet Koruma Memuru','Makam Koltuğu Bekçisi','Gizli Çekmece Muhafızı','Koridor Devriye Amiri','Alarm Dinleme Uzmanı','Güvenlik Kamerası İzleyicisi']),
  ('Sosyal Medya', array['X Paylaşım Müdürü','Beğeni Takipçisi','Retweet Koordinatörü','Profil Düzenleme Uzmanı','Bio Denetçisi','Etiketleme Sorumlusu','Meme Arşivcisi','Bildirim Takip Memuru','Gündem Araştırmacısı','Sosyal Medya Sözcüsü']),
  ('Ekonomi', array['Dernek Hazinedarı','Bozuk Para Saymanı','Bütçe Tahmincisi','Sanal Kasa Bekçisi','Fiş Arşivcisi','Harcama Denetçisi','Aidat Hatırlatıcısı','Kuruş Hesaplama Uzmanı','Mali İşler Müdürü','Ekonomi Danışmanı']),
  ('Disiplin', array['Sessizlik Denetçisi','Geç Kalma Müfettişi','Ciddiyet Kontrolörü','Kuralları Okuma Uzmanı','Toplantı Düzeni Amiri','Laf Bölme Hakemi','Mola Süresi Denetçisi','Gereksiz Tartışma Önleyicisi','Disiplin Kurulu Üyesi','Uyarı Yazısı Uzmanı']),
  ('Yemek ve İçecek', array['Bisküvi Sorumlusu','Atıştırmalık Müdürü','Tost Denetçisi','Su Dağıtım Memuru','Çatal Kaşık Saymanı','Menü Planlayıcısı','Kraker Koruyucusu','Öğle Arası Amiri','Buzdolabı Denetçisi','Son Dilim Koruma Uzmanı']),
  ('Absürt Makamlar', array['Boş Duvar İzleme Uzmanı','Tavana Bakma Müdürü','Gereksiz Toplantı Başkanı','Sandalye Döndürme Şampiyonu','Kapı Açık mı Denetçisi','Hava Durumu Tahmincisi','Sessizce Bekleme Memuru','Nokta Koyma Uzmanı','Hiçbir Şey Yapmama Müdürü','Anlamsızlık Koordinatörü']),
  ('İletişim', array['Telefon Açma Memuru','Mesaj Cevaplama Uzmanı','Duyuru Okuma Görevlisi','Emoji Seçim Danışmanı','Sesli Mesaj Denetçisi','Grup Sohbeti Moderatörü','Yanlış Anlama Çözücüsü','İletişim Direktörü','Geri Dönüş Takipçisi','Tebrik Mesajı Yazarı']),
  ('Etkinlik', array['Etkinlik Başkanı','Konfeti Sorumlusu','Açılış Kurdelesi Uzmanı','Fotoğraf Çekim Amiri','Alkış Koordinatörü','Katılım Sayım Memuru','Sahne Düzeni Müdürü','Etkinlik Takvimcisi','Konuk Karşılama Uzmanı','Kapanış Töreni Amiri']),
  ('Arşiv', array['Belge Arşivcisi','Eski Mesaj Araştırmacısı','Dosya Sınıflandırma Uzmanı','Kayıp Evrak Dedektifi','Klasör Düzenleme Memuru','Tarihçe Yazarı','Evrak Damgalama Uzmanı','Fotoğraf Arşivcisi','Kayıt Defteri Bekçisi','Arşiv Müdürü']),
  ('Ulaşım', array['Servis Koordinatörü','Yol Tarifi Uzmanı','Asansör Bekleme Amiri','Merdiven Sayım Memuru','Otopark Denetçisi','Yolculuk Planlayıcısı','Taksi Çağırma Uzmanı','Bisiklet Sorumlusu','Yürüyüş Temsilcisi','Ulaşım Müdürü']),
  ('İnsan Kaynakları', array['Personel Müdürü','Yeni Üye Karşılama Uzmanı','Makam Dağıtım Memuru','Motivasyon Konuşmacısı','İzin Takipçisi','Yetenek Avcısı','Üye Memnuniyet Uzmanı','Rozet Dağıtım Görevlisi','Görev Tanımı Yazarı','İnsan Kaynakları Uzmanı']),
  ('Hukuk', array['Tüzük Okuma Uzmanı','Maddeler Denetçisi','Dipnot Müfettişi','İtiraz Kurulu Başkanı','Savunma Metni Yazarı','Karar Onay Memuru','Usul Kontrolörü','Hukuk Danışmanı','Kural Yorumcusu','Dernek Avukatı Taklitçisi']),
  ('Müzik', array['Müzik Yayın Sorumlusu','Şarkı Seçim Müdürü','Kulaklık Denetçisi','Ritim Tutma Uzmanı','Sessizlik Bestecisi','Playlist Arşivcisi','Ses Seviyesi Kontrolörü','Açılış Jingle Sorumlusu','Müzik Eleştirmeni','Dans Koordinatörü']),
  ('Spor', array['Masa Tenisi Başkanı','Kol Egzersizi Uzmanı','Sandalyede Esneme Amiri','Adım Sayar Denetçisi','Mola Sporcusu','Su İçme Koçu','Refleks Testçisi','Sanal Turnuva Müdürü','Skor Takipçisi','Spor Kurulu Üyesi']),
  ('Tasarım', array['Logo Denetçisi','Renk Paleti Uzmanı','Font Seçim Müdürü','Afiş Tasarımcısı','Piksel Kontrolörü','Hizalama Müfettişi','Kenar Boşluğu Uzmanı','Simge Arşivcisi','Kapak Fotoğrafçısı','Görsel Kimlik Müdürü']),
  ('Eğitim', array['Eğitim Başkanı','CTRL Dersi Öğretmeni','Kısayol Tuşu Eğitmeni','Soru Hazırlama Uzmanı','Mini Sınav Görevlisi','Bilgi Yarışması Sunucusu','Not Tutma Memuru','Ödev Kontrolörü','Ders Zili Sorumlusu','Mezuniyet Koordinatörü']),
  ('Sağlık ve Moral', array['Moral Deposu Müdürü','Gülümseme Denetçisi','Mola Hatırlatıcısı','Su İçme Hatırlatıcısı','Esneme Koçu','Stres Azaltma Uzmanı','Motivasyon Memuru','Neşe Kontrolörü','Pozitiflik Sorumlusu','İyi Hissetme Danışmanı']),
  ('Lojistik', array['Koli Açma Uzmanı','Paketleme Müdürü','Zımba Teli Sorumlusu','Bant Muhafızı','Kalem Dağıtım Memuru','Kâğıt Stokçusu','Makas Koruyucusu','Zımba Makinesi Operatörü','Kırtasiye Denetçisi','Lojistik Başkanı']),
  ('Yayın', array['Bülten Editörü','Başlık Bulma Uzmanı','Noktalama Denetçisi','Yazım Kılavuzu Bekçisi','Duyuru Tasarımcısı','Metin Kısaltma Müdürü','Haber Takipçisi','Manşet Sorumlusu','Yayın Kurulu Üyesi','Son Okuma Müfettişi']),
  ('Mekân', array['Oda Sıcaklığı Uzmanı','Perde Açma Görevlisi','Işık Düğmesi Sorumlusu','Masa Yerleşim Müdürü','Sandalye Hizalama Uzmanı','Kapı Kolu Denetçisi','Pencere Kontrolörü','Klima Kumandası Bekçisi','Duvar Saati Sorumlusu','Mekân Müdürü']),
  ('Mizah', array['Şaka Denetçisi','Espri Arşivcisi','Kahkaha Koordinatörü','Meme Kalite Kontrolörü','Gülme Eşiği Uzmanı','Laf Sokma Danışmanı','Komiklik Müfettişi','Absürtlük Editörü','Punto Şakası Uzmanı','Mizah Bakanı']),
  ('Zaman', array['Saat Kontrolörü','Takvim Sorumlusu','Geri Sayım Uzmanı','Son Dakika Müdürü','Erken Gelme Amiri','Geç Kalma Savunmanı','Zaman Çizelgesi Yazarı','Alarm Kurma Uzmanı','Dakika Saymanı','Zaman Yönetimi Başkanı']),
  ('Doğa', array['Bitki Sulama Memuru','Saksı Koruyucusu','Hava Takipçisi','Güneş Işığı Denetçisi','Yaprak Sayım Uzmanı','Çiçek Koordinatörü','Toprak Kontrolörü','Doğa Fotoğrafçısı','Ofis Bahçesi Müdürü','Yeşil Alan Sorumlusu']),
  ('Denetim', array['Genel Müfettiş','Kalite Kontrolörü','Hata Avcısı','Liste Kontrol Memuru','İmza Denetçisi','Eksik Arama Uzmanı','Son Kontrol Müdürü','Uygunluk Sorumlusu','Denetim Kurulu Üyesi','Denetim Başkanı']),
  ('Temsil', array['Dernek Elçisi','Dış İlişkiler Müdürü','Selam Verme Uzmanı','Misafir Temsilcisi','Diplomasi Danışmanı','Protokol Karşılama Memuru','İmaj Sorumlusu','Temsil Kurulu Üyesi','Sözcü Yardımcısı','Büyükelçi']),
  ('Yedek Kadro', array['Yedek Çaycı','Yedek Başkan Yardımcısı','Yedek Temizlikçi','Yedek Klavye Uzmanı','Yedek Nöbetçi','Yedek Moralci','Yedek Sekreter','Yedek Koordinatör','Yedek Müfettiş','Yedek Her Şey Sorumlusu'])
),
expanded as (
  select category, name, row_number() over (order by category, ord) as rn
  from departments, unnest(names) with ordinality as n(name, ord)
)
insert into public.tasks (title, category, sort_order)
select name, category, rn + 1
from expanded
where rn <= 299
on conflict do nothing;

-- The table is intentionally publicly readable; writes are only via the claim RPC
-- or the server-side admin API using the service-role key.
