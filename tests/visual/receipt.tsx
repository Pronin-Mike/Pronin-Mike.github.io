// Visual fixture: never part of the production entrypoint; no requests reach Supabase.
import React from 'react';
import '@fontsource-variable/manrope/wght.css';
import { createRoot } from 'react-dom/client';
import '../../src/index.css';
import { supabase } from '../../src/lib/supabase';
import ReceiptScan from '../../src/pages/ReceiptScan';
import { ToastProvider } from '../../src/components/Toast';
const actualFetch = window.fetch;
window.fetch = async (input, init) => {
  const url = String(input instanceof Request ? input.url : input);
  if (url.includes('.supabase.co/')) return new Response(JSON.stringify(url.includes('fridge_items') ? [{ id:'10000000-0000-4000-8000-000000000001',name:'Молоко',amount:500,unit:'мл',total_cost:50,priced_amount:500,expires_at:null,updated_at:null,last_purchase_price:null }] : []), { headers: { 'Content-Type':'application/json' } });
  return actualFetch(input,init);
};
supabase.auth.getUser = async () => ({ data: { user: { id: 'visual-fixture' } }, error: null }) as never;
createRoot(document.getElementById('root')!).render(<React.StrictMode><ToastProvider><main className="mx-auto max-w-5xl p-4"><ReceiptScan /></main></ToastProvider></React.StrictMode>);
