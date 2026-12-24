/* =============================================================================
   CCVC WEBSITE SETTINGS
   =============================================================================
   This is the ONLY file a developer needs to edit to connect the website to
   its database. Everything else (text, colours, schedule, merch...) is changed
   from the admin area at /admin, not here.

   After editing, commit and push; GitHub Pages updates in a minute or two.
   ============================================================================= */

export const CONFIG = {

  /* ---------------------------------------------------------------------------
     1. SUPABASE CONNECTION
     Supabase Dashboard -> Project Settings -> API (or "Data API").
     - supabaseUrl:      the "Project URL", e.g. 'https://abcdefgh.supabase.co'
     - supabaseAnonKey:  the "anon" / "publishable" key.
       This key is SAFE to publish: it can only do what the database's Row
       Level Security rules allow (read published content, send forms).
       NEVER put the "service_role" / "secret" key here.
     While these are blank the site runs in DEMO MODE using the sample content
     in assets/data/demo/, and the admin area explains how to connect.
     ------------------------------------------------------------------------- */
  supabaseUrl: 'https://guhlhyptxqfrjcigcrys.supabase.co',
  supabaseAnonKey: 'sb_publishable_oL1607XI-UsLNiEU9QHQ1g_Uu_Yokl0',

  /* ---------------------------------------------------------------------------
     2. CONTACT FORM
     mode: 'edge-function'  -> saves the message AND emails the club (needs the
                               "contact" Edge Function + Resend, see README-SETUP.md)
           'database-only'  -> only saves the message; committee reads it in
                               the admin area under "Messages"
     If the Edge Function can't be reached, the form automatically falls back
     to saving the message in the database so nothing is lost.
     ------------------------------------------------------------------------- */
  contactForm: {
    mode: 'edge-function',
    functionName: 'contact',
  },

  /* ---------------------------------------------------------------------------
     3. IMAGES
     Photos are resized in the browser before upload so pages stay fast.
     ------------------------------------------------------------------------- */
  storageBucket: 'media',
  imageUpload: {
    maxWidth: 1600,      // pixels; wider photos are scaled down
    quality: 0.82,       // 0-1 JPEG/WebP quality
    maxSizeMB: 10,       // refuse anything bigger than this before resizing
  },

  /* ---------------------------------------------------------------------------
     4. REGION
     ------------------------------------------------------------------------- */
  timeZone: 'Australia/Sydney',  // AEST/AEDT - daylight saving handled automatically
  locale: 'en-AU',
  currency: 'AUD',

  /* ---------------------------------------------------------------------------
     5. PERFORMANCE
     requestTimeoutMs: how long to wait for the database before showing the
     last saved copy of the page (kept in the visitor's browser).
     ------------------------------------------------------------------------- */
  requestTimeoutMs: 8000,

  /* ---------------------------------------------------------------------------
     6. LIBRARIES (loaded from a CDN; versions pinned so updates can't break
     the site unexpectedly). Only the admin area loads these.
     ------------------------------------------------------------------------- */
  cdn: {
    supabase: 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.120.1/+esm',
    sortable: 'https://cdn.jsdelivr.net/npm/sortablejs@1.15.7/+esm',
  },
};
