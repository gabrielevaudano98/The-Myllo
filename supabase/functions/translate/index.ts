import { serve } from "https://deno.land/std@0.190.0/http/server.ts"
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.0'

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
}

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders })
  }

  if (req.method !== 'POST') {
    return new Response(JSON.stringify({ error: 'Metodo non consentito' }), { status: 405, headers: corsHeaders })
  }

  const authHeader = req.headers.get('Authorization')
  if (!authHeader) {
    console.error("[translate] Autorizzazione mancante")
    return new Response(JSON.stringify({ error: 'Non autorizzato' }), { status: 401, headers: corsHeaders })
  }

  try {
    const supabaseClient = createClient(
      Deno.env.get('SUPABASE_URL') ?? '',
      Deno.env.get('SUPABASE_ANON_KEY') ?? '',
      { global: { headers: { Authorization: authHeader } } }
    )

    const { data: { user }, error: authError } = await supabaseClient.auth.getUser()
    if (authError || !user) {
      return new Response(JSON.stringify({ error: 'Token non valido' }), { status: 401, headers: corsHeaders })
    }

    let body: any
    try {
      body = await req.json()
    } catch (e) {
      return new Response(JSON.stringify({ error: "JSON non valido" }), { status: 400, headers: corsHeaders })
    }

    const { html, targetLang = "it" } = body || {}
    if (!html) {
      return new Response(JSON.stringify({ error: "HTML mancante" }), { status: 400, headers: corsHeaders })
    }

    const GOOGLE_API_KEY = Deno.env.get("GOOGLE_API_KEY")
    if (!GOOGLE_API_KEY) {
      return new Response(JSON.stringify({ translatedHtml: html, warning: "Servizio non configurato" }), { status: 200, headers: corsHeaders })
    }

    const url = `https://translation.googleapis.com/language/translate/v2?key=${GOOGLE_API_KEY}`
    const resp = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ q: html, target: targetLang, format: "html" })
    })

    const data = await resp.json()
    const translated = data?.data?.translations?.[0]?.translatedText || html

    return new Response(JSON.stringify({ translatedHtml: translated }), {
      status: 200,
      headers: { "Content-Type": "application/json", ...corsHeaders }
    })
  } catch (err) {
    console.error("[translate] Errore", err)
    return new Response(JSON.stringify({ error: "Errore interno" }), { status: 500, headers: corsHeaders })
  }
})