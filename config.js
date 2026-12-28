/* Tatlı Bekleyiş — sunucu ayarları
   Supabase projesini kurduktan sonra (Project Settings → API) iki değeri buraya yapıştırın.
   Boş bırakılırsa uygulama "deneme modunda" çalışır: hekim modu ve mesajlaşma bu cihazda
   örnek verilerle denenebilir, hiçbir veri cihazdan çıkmaz. */
window.TB_CONFIG = {
  supabaseUrl: '',        // ör. 'https://abcdefghijklmn.supabase.co'
  supabaseAnonKey: '',    // "anon public" anahtarı (gizli değildir; güvenliği veritabanı kuralları sağlar)
};
