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
  const rpc = (name: string, parameters: Record<string, unknown>) =>
    fetch(supabase + '/rest/v1/rpc/' + name, {
      method:'POST', headers, body:JSON.stringify(parameters),
    });
  try {
    const session = await rpc('ubnb_secure_session',{p_kind:'staff'});
    if (!session.ok) return reply({error:'Sesi UBNB belum bisa diperiksa.'},502);
    if (!(await session.json())?.id) return reply({error:'Sesi UBNB berakhir. Silakan masuk kembali.'},401);
    const today = jakartaDate();
    const readError = (status: number, subject: string) => status === 401
      ? reply({error:'Sesi UBNB berakhir. Silakan masuk kembali.'},401)
      : status === 403
        ? reply({error:'Akun ini tidak memiliki akses Riwayat '+subject+'.'},403)
        : reply({error:'Riwayat '+subject.toLowerCase()+' belum bisa dibaca.'},502);
    const data = await request.json().catch(() => null);
    const message = typeof data?.message === 'string' ? data.message.trim() : '';
    if (!message || message.length > 1500) return reply({error:'Masukkan pertanyaan maksimal 1.500 karakter.'},400);
    if (!openai) return reply({error:'OpenAI belum dikonfigurasi pada server UBNB.'},503);
    const history = (Array.isArray(data.history) ? data.history.slice(-10) : [])
      .filter((turn: {role?: string, content?: string}) =>
        turn && ['user','assistant'].includes(turn.role || '') && typeof turn.content === 'string')
      .map((turn: {role: string, content: string}) => ({role:turn.role, content:turn.content.slice(0,1500)}));
    const response = await fetch('https://api.openai.com/v1/responses', {
      method:'POST',
      headers:{Authorization:'Bearer '+openai,'Content-Type':'application/json'},
      body:JSON.stringify({
        model:Deno.env.get('OPENAI_MODEL') || 'gpt-5-mini', store:false,
        max_output_tokens:600, reasoning:{effort:'minimal'},
        instructions:'Anda Asisten UBNB. Hanya pencarian riwayat penjualan dan pembelian yang didukung. '+
          'Tanggal WIB hari ini: '+today+'; bulan ini dimulai '+today.slice(0,7)+'-01. '+
          'Pahami seluruh percakapan. Pertahankan jenis transaksi, nama dan periode dari pesan sebelumnya saat pengguna melengkapi jawaban, misalnya “bulan ini” atau “ya”. '+
          'Langsung ubah hari ini, kemarin, minggu ini, dan bulan ini menjadi rentang tanggal; jangan minta format tanggal atau konfirmasi untuk periode yang jelas. '+
          '“Penjualan ke Angripti terakhir” adalah jual, customer Angripti, latest true, tanpa batas awal atau akhir kecuali disebutkan. Jangan tanya periode untuk permintaan terakhir. '+
          'Untuk pencarian jual tanpa periode dan tanpa kata terakhir, gunakan bulan ini. Untuk pembelian tanpa periode, gunakan bulan ini, atau semua tanggal sampai hari ini jika meminta yang terakhir. '+
          'Pakai kind jual untuk penjualan, beli untuk pembelian, none untuk pertanyaan yang belum jelas atau permintaan perubahan. '+
          'Isi customer hanya untuk penjualan dan ambil namanya dari ucapan pengguna. Gunakan YYYY-MM-DD atau null. Jawab singkat dan natural. Angka dan hasil transaksi ditampilkan oleh aplikasi, jangan mengarang.',
        input:[...history,{role:'user',content:message}],
        text:{format:{type:'json_schema',name:'history_request',strict:true,schema:{
          type:'object',additionalProperties:false,required:['reply','kind','from','to','customer','latest'],
          properties:{reply:{type:'string'},kind:{type:'string',enum:['jual','beli','none']},from:{type:['string','null']},
            to:{type:['string','null']},customer:{type:['string','null']},latest:{type:'boolean'}},
        }}},
      }),
    });
    if (!response.ok) return reply({error:response.status===429?'OpenAI membatasi permintaan atau kuota API habis.':'OpenAI belum bisa menjawab.'},502);
    const result = await response.json();
    const output = result.output?.flatMap((item: {content?: {type:string,text:string}[]}) => item.content || [])
      .find((item: {type:string}) => item.type === 'output_text');
    const answer = JSON.parse(output?.text || '{}');
    if (typeof answer.reply !== 'string') return reply({error:'Jawaban belum tersedia.'},502);
    if (answer.kind === 'none') return reply({reply:answer.reply});
    if (!['jual','beli'].includes(answer.kind)) return reply({error:'Jenis transaksi belum terbaca.'},502);
    const date = /^\d{4}-\d{2}-\d{2}$/;
    const from = answer.from == null ? null : answer.from;
    const to = answer.to == null ? null : answer.to;
    if ([from,to].some(value => value !== null && (typeof value !== 'string' || !date.test(value))) || (from && to && from > to))
      return reply({error:'Rentang tanggal belum terbaca dengan benar.'},400);
    const latest = answer.latest === true;
    const sales = answer.kind === 'jual';
    const subject = sales ? 'Jual' : 'Beli';
    const resultRows = sales
      ? await rpc('ubnb_assistant_sales_history',{
          p_from:from ?? (latest ? null : today.slice(0,7)+'-01'),p_to:to ?? (latest ? null : today),
          p_customer:typeof answer.customer==='string' ? answer.customer.slice(0,160) : null,p_latest:latest,
        })
      : await rpc('ubnb_assistant_purchase_history',{
          p_from:from ?? (latest ? '0001-01-01' : today.slice(0,7)+'-01'),p_to:to ?? today,p_before:null,
        });
    if (!resultRows.ok) return readError(resultRows.status,subject);
    const rows = await resultRows.json();
    return reply({reply:answer.reply, kind:answer.kind, rows:latest ? rows.slice(0,1) : rows});
  } catch {
    return reply({error:'Asisten belum bisa memproses permintaan.'},502);
  }
});
