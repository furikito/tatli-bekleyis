/* Tatlı Bekleyiş — sunucu ayarları
   Supabase projesini kurduktan sonra (Project Settings → API) iki değeri buraya yapıştırın.
   Boş bırakılırsa uygulama "deneme modunda" çalışır: hekim modu ve mesajlaşma bu cihazda
   örnek verilerle denenebilir, hiçbir veri cihazdan çıkmaz. */
window.TB_CONFIG = {
  supabaseUrl: 'https://pfaetshaxbrhqlsuqleo.supabase.co',        // ör. 'https://abcdefghijklmn.supabase.co'
  supabaseAnonKey: 'sb_publishable_w7aDeXQQXrp2gZnU1IaX9w_A6bTfhDz',    // "publishable" anahtarı (gizli değildir; güvenliği veritabanı kuralları sağlar)
};
