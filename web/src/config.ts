// Publishable key — brauzerdə görünməsi təhlükəsizdir (məlumatı RLS qoruyur).
// .env yoxdursa da adi statik build işləsin deyə burada ehtiyat dəyərlər var.
export const SUPABASE_URL: string =
  import.meta.env.VITE_SUPABASE_URL || 'https://eopdvsjrfdvotaojhqhd.supabase.co'
export const SUPABASE_KEY: string =
  import.meta.env.VITE_SUPABASE_KEY || 'sb_publishable__bQfB5ntwsz91qQvOnHcDg_oDni254F'

// Gün sərhədləri həmişə Bakı vaxtı ilə
export const TZ = 'Asia/Baku'
