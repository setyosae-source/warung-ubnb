const origins = new Set(['https://ubnb.pw', 'https://www.ubnb.pw']);
const supabase = Deno.env.get('SUPABASE_URL')!;
const publishable = Deno.env.get('SUPABASE_ANON_KEY')!;
const openai = Deno.env.get('OPENAI_API_KEY');
const jakartaDate = () => new Intl.DateTimeFormat('sv-SE', {timeZone:'Asia/Jakarta', year:'numeric', month:'2-digit', day:'2-digit'}).format(new Date());

Deno.serve(async request => {
  const origin = request.headers.get('origin') || '';
  const cors = {
    'Access-Control-Allow-Origin': origins.has(origin) ? origin : 'null',
    'Access-Control-Allow-Headers': 'apikey, authorization, content-type, x-ubnb-staff',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Vary': 'Origin',
    'Cache-Control': 'no-store',
  };
  const reply = (value: unknown, status = 200) => Response.json(value, {status, headers:cors});
  if (!origins.has(origin)) return reply({error:'Sumber permintaan tidak diizinkan.'}, 403);
  if (request.method === 'OPTIONS') return new Response(null, {status:204, headers:cors});
  if (request.method !== 'POST') return reply({error:'Metode tidak didukung.'}, 405);

  const token = request.headers.get('x-ubnb-staff') || '';
  if (!/^[a-f0-9]{64}$/.test(token)) return reply({error:'Silakan masuk kembali ke UBNB.'}, 401);
  const headers = {apikey:publishable, 'x-ubnb-staff':token, 'Content-Type':'application/json'};
  const readHistory = (from: string, to: string, before: number | null = null) =>
    fetch(supabase + '/rest/v1/rpc/ubnb_assistant_purchase_history', {
      method:'POST', headers, body:JSON.stringify({p_from:from,p_to:to,p_before:before}),
    });

  try {
    const today = jakartaDate();
    // Check permission before consuming API credit. The actual query checks it again.
    const check = await readHistory(today,today,0);
    const readError = (status: number) => status === 401
      ? reply({error:'Sesi UBNB berakhir. Silakan masuk kembali.'},401)
      : status === 403
        ? reply({error:'Akun ini tidak memiliki akses Riwayat Beli.'},403)
        : reply({error:'Riwayat pembelian belum bisa dibaca.'},502);
    if (!check.ok) return readError(check.status);

    const data = await request.json().catch(() => null);
    const message = typeof data?.message === 'string' ? data.message.trim() : '';
    if (!message || message.length > 1500) return reply({error:'Masukkan pertanyaan maksimal 1.500 karakter.'},400);
    if (!openai) return reply({error:'OpenAI belum dikonfigurasi pada server UBNB.'},503);
    const response = await fetch('https://api.openai.com/v1/responses', {
      method:'POST',
      headers:{Authorization:'Bearer '+openai,'Content-Type':'application/json'},
      body:JSON.stringify({
        model:Deno.env.get('OPENAI_MODEL') || 'gpt-5-mini', store:false,
        max_output_tokens:600, reasoning:{effort:'minimal'},
        instructions:'Anda Asisten UBNB untuk uji baca Riwayat Beli. Hari ini di WIB: '+today+
          '. Jawab natural dalam bahasa Indonesia. Jika pengguna ingin melihat riwayat pembelian, isi rentang tanggal YYYY-MM-DD, inklusif, dan beri pengantar singkat. Jika periode tidak disebut, tanyakan tanggal. Jika meminta perubahan, jelaskan masih tahap baca saja. Jangan mengarang angka atau mengklaim tindakan berhasil. Untuk selain baca pembelian, kedua tanggal harus null.',
        input:message,
        text:{format:{type:'json_schema',name:'purchase_request',strict:true,schema:{
          type:'object',additionalProperties:false,required:['reply','from','to'],
          properties:{reply:{type:'string'},from:{type:['string','null']},to:{type:['string','null']}},
        }}},
      }),
    });
    if (!response.ok) return reply({error:response.status===429?'OpenAI membatasi permintaan atau kuota API habis.':'OpenAI belum bisa menjawab.'},502);
    const result = await response.json();
    const output = result.output?.flatMap((item: {content?: {type:string,text:string}[]}) => item.content || [])
      .find((item: {type:string}) => item.type === 'output_text');
    const answer = JSON.parse(output?.text || '{}');
    if (typeof answer.reply !== 'string') return reply({error:'Jawaban belum tersedia.'},502);
    if (answer.from == null && answer.to == null) return reply({reply:answer.reply});
    const date = /^\d{4}-\d{2}-\d{2}$/;
    if (typeof answer.from !== 'string' || typeof answer.to !== 'string' || !date.test(answer.from) || !date.test(answer.to) || answer.from > answer.to)
      return reply({error:'Tanggal belum terbaca dengan benar. Coba tulis rentangnya secara lengkap.'},400);
    const history = await readHistory(answer.from, answer.to);
    if (!history.ok) return readError(history.status);
    return reply({reply:answer.reply, rows:await history.json()});
  } catch {
    return reply({error:'Asisten belum bisa memproses permintaan.'},502);
  }
});
