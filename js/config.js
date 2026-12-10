/* Picking Serena · configuração do Supabase
   Copie os dois valores em: Supabase > Project Settings > API (ou "API Keys").
   A chave "anon" / "publishable" é pública por natureza: a segurança vem das
   regras de acesso (RLS) criadas pelo arquivo supabase/schema.sql.
   NUNCA coloque aqui a chave "service_role" / "secret". */
window.PS_CONFIG = {
  SUPABASE_URL: "https://dtrfujxhfcyefbipkcwz.supabase.co",
  SUPABASE_ANON_KEY: "sb_publishable_IZ7yMeHYrsR69ju3VYD6yw_Xl7zdtBt",
  /* Fotos dos produtos na Conferência e-commerce: Supabase do Painel de Envios (chave publishable, pública; só chama pe_imagens_produtos) */
  PAINEL_SUPABASE_URL: "https://ubbsnvbpgxmmsfvzcixa.supabase.co",
  PAINEL_ANON_KEY: "sb_publishable_lA52v1vWAN10ZyMl2E1lLw_w08UdZ_W"
};
