// O modo local não carrega o SDK nem abre ligações ao Supabase.
(() => {
  'use strict';
  const { supabaseURL = '', publishableKey = '', siteURL = '' } = globalThis.MATCHDAY_CLOUD || {};
  const configured = /^https:\/\/[\w.-]+\/?$/i.test(supabaseURL) &&
    /^sb_publishable_[\w-]+$/.test(publishableKey);
  const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
  const table = 'matchday_tournaments';
  const sdk = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.120.1/dist/umd/supabase.js';
  const network = 'Não foi possível contactar o Supabase. Verifica a ligação e tenta novamente.';
  let loading, writer, reader, sequence = 0;

  function url(id, live = false) {
    try {
      const link = new URL(siteURL || location.href);
      if (!/^https?:$/.test(link.protocol) || link.username || link.password || !uuid.test(id)) return '';
      link.hash = live ? '#live' : '';
      link.search = '';
      link.searchParams.set('torneio', id);
      return link.href;
    } catch { return ''; }
  }

  function loadSDK() {
    if (globalThis.supabase?.createClient) return Promise.resolve(globalThis.supabase);
    if (!loading) loading = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      const finish = () => {
        clearTimeout(timer);
        script.onload = script.onerror = null;
        script.remove();
        if (globalThis.supabase?.createClient) resolve(globalThis.supabase);
        else { loading = null; reject(new Error(network)); }
      };
      const timer = setTimeout(finish, 12000);
      script.src = sdk;
      script.crossOrigin = 'anonymous';
      script.integrity = 'sha384-FwcSWLQVADltHPNUvAcFYVAWQOxfo21+ooyn1d4/w2k41CctUzs4Fn9o3nO11RE7';
      script.referrerPolicy = 'no-referrer';
      script.onload = script.onerror = finish;
      document.head.append(script);
    });
    return loading;
  }

  async function client(spectator = false) {
    if (!configured) throw new Error('Configura a ligação ao Supabase em cloud-config.js.');
    const { createClient } = await loadSDK();
    const options = {
      auth: { detectSessionInUrl: false, persistSession: !spectator, autoRefreshToken: !spectator },
      global: { fetch: (input, init = {}) => fetch(input, {
        ...init, cache: 'no-store', signal: init.signal || AbortSignal.timeout?.(15000)
      }) }
    };
    // O leitor não acede à sessão de quem organiza, mesmo no mesmo navegador.
    if (spectator) {
      options.auth.storageKey = 'matchday.viewer';
      return reader ||= createClient(supabaseURL, publishableKey, options);
    }
    if (!writer) {
      writer = createClient(supabaseURL, publishableKey, options);
      writer.auth.onAuthStateChange(event => {
        if (event === 'SIGNED_OUT') window.dispatchEvent(new Event('matchday:logout'));
      });
    }
    return writer;
  }

  async function user() {
    if (!configured) return null;
    const db = await client();
    const { data, error } = await db.auth.getSession();
    if (error) throw new Error('Não foi possível recuperar a sessão. Volta a iniciar sessão.');
    return data.session?.user.email || null; // Apenas para apresentação. A autorização é feita por RLS.
  }

  async function login(email, password) {
    const db = await client();
    const { data, error } = await db.auth.signInWithPassword({ email: email.trim(), password });
    if (error) {
      if (error.status === 429) throw new Error('Demasiadas tentativas. Aguarda antes de voltar a entrar.');
      if (error.code === 'email_not_confirmed') throw new Error('Confirma o email antes de entrar.');
      throw new Error(error.status === 400 ? 'Email ou palavra-passe incorretos.' : network);
    }
    return data.user.email;
  }

  async function logout() {
    if (!configured) return;
    const db = await client();
    const { error } = await db.auth.signOut({ scope: 'local' });
    if (error) throw new Error('Sessão encerrada localmente. O servidor não confirmou a saída.');
  }

  function checked({ data, error, status }) {
    if (!error) return data;
    if (status === 401 || status===403 || error.code==='42501')
      throw Object.assign(new Error('Volta a entrar com a conta do organizador.'),{permanent:true});
    if (status >= 400 && status < 500 && ![408,429].includes(status))
      throw Object.assign(new Error('O servidor recusou a alteração. A cópia local foi mantida.'),{permanent:true});
    throw new Error(network);
  }

  async function role() {
    if (!await user()) return null;
    const db = await client();
    const value = checked(await db.rpc('matchday_role'));
    return value === 'owner' ? value : null;
  }

  // O último resultado e uma eventual remoção têm de chegar pela ordem de envio.
  let writes = Promise.resolve();
  async function write(id, snapshot, expected = null) {
    if (!uuid.test(id)) throw new Error('Identificador do torneio inválido.');
    const row = { id, snapshot: JSON.parse(JSON.stringify(snapshot)) };
    const request = writes.then(async () => {
      const db = await client();
      if (snapshot===null) {
        if(!Number.isSafeInteger(expected))throw new Error('Falta a revisão do torneio.');
        const rows=checked(await db.from(table).update({snapshot:null}).eq('id',id)
          .eq('snapshot->>revision',String(expected)).select('id'));
        if(!rows?.length)throw Object.assign(new Error('O torneio mudou. Revê a versão atual antes de apagar.'),{conflict:true});
        return;
      }
      if (expected === null) {
        // Repetir uma criação depois de uma interrupção não pode sobrescrever um jogo.
        const result=await db.from(table).insert(row);
        if(result.error?.code==='23505') throw Object.assign(new Error('O torneio já existe.'),{conflict:true});
        checked(result);
        return;
      }
      const saved = checked(await db.rpc('matchday_save', {
        p_id: id, p_snapshot: row.snapshot, p_expected: expected
      }));
      if (!saved) {
        const error = new Error('O torneio foi alterado ou retirado. Atualiza os dados antes de tentar novamente.');
        error.conflict = true;
        throw error;
      }
    });
    writes = request.catch(() => {});
    return request;
  }

  async function save(id, snapshot, expectedRevision) {
    if (!Number.isSafeInteger(expectedRevision) || expectedRevision < 0 ||
        snapshot?.revision !== expectedRevision + 1) throw new Error('A revisão do torneio é inválida.');
    return write(id, snapshot, expectedRevision);
  }

  async function read(id) {
    if (!uuid.test(id)) throw new Error('Endereço inválido.');
    const db = await client(true);
    return checked(await db.from(table).select('snapshot').eq('id',id).maybeSingle())?.snapshot || null;
  }
  async function list() {
    const db = await client(true);
    return checked(await db.from(table).select('id, title:snapshot->>title, updated:snapshot->>updated').not('snapshot','is',null).order('snapshot->>updated',{ascending:false}) .limit(1000)) || [];
  }
  // Usar sempre a sessão do organizador para o diretório. Os nomes ainda
  // não inscritos ficam fora dos dados do torneio enviados ao público.
  async function players() {
    const db=await client(), rows=[], size=500;
    for(let from=0; ;from+=size){
      const page=checked(await db.from('matchday_players').select('player_key,name,hidden')
        .order('player_key').range(from,from+size-1))||[];
      rows.push(...page);
      if(page.length<size)return rows;
    }
  }
  async function savePlayers(rows) {
    if(!rows.length)return;
    const db=await client();
    checked(await db.from('matchday_players').upsert(rows,{onConflict:'player_key'}));
  }
  async function playerLists() {
    const db=await client(), rows=[], size=250;
    for(let from=0; ;from+=size){
      const page=checked(await db.from(table)
        .select('id,title:snapshot->>title,players:snapshot->players,updated:snapshot->>updated')
        .not('snapshot','is',null).order('id').range(from,from+size-1))||[];
      rows.push(...page);
      if(page.length<size)return rows;
    }
  }
  // Ler apenas os apuramentos e os títulos. O calendário completo só é
  // necessário ao apurar uma edição ou ao abrir a sua ligação.
  async function records() {
    const db = await client(true), rows = [], size = 250;
    for (let offset = 0; ; offset += size) {
      const page = checked(await db.from(table)
        .select('id,title:snapshot->>title,record:snapshot->record')
        .not('snapshot','is',null).order('id').range(offset,offset+size-1)) || [];
      rows.push(...page);
      if (page.length < size) return rows;
    }
  }

  function watch(id, onData, onStatus = () => {}) {
    if (!configured || !uuid.test(id)) { onStatus('error'); return () => {}; }
    let db, channel, timer, previous, state;
    let stopped = false, live = false, reading = false, again = false;
    function status(value) {
      if (!stopped && value !== state) { state = value; onStatus(value); }
    }
    function schedule() {
      clearTimeout(timer);
      if (!stopped) timer = setTimeout(read, live && state === 'online' ? 60000 : 10000);
    }
    function subscribe() {
      // Pedir só o ID. Mesmo em ligas grandes a atualização cabe no evento.
      const source = db.channel('matchday-' + id + '-' + ++sequence);
      channel = source;
      source.on('postgres_changes', {
        event: '*', schema: 'public', table, filter: 'id=eq.' + id, select: ['id']
      }, read).subscribe(event => {
        if (stopped || channel !== source) return;
        const wasLive = live;
        live = event === 'SUBSCRIBED';
        if (event === 'CLOSED') channel = null;
        if (live) read(); // Inclui alterações entre a primeira consulta e a (re)ligação.
        else if (wasLive) schedule(); // Erros repetidos não adiam a consulta de recurso.
      });
    }
    async function read() {
      if (stopped) return;
      if (reading) { again = true; return; }
      clearTimeout(timer);
      reading = true;
      try {
        db = await client(true);
        if (stopped) return;
        if (!channel) {
          try { subscribe(); } catch { live = false; channel = null; }
        }
        const result = await db.from(table).select('snapshot').eq('id', id).maybeSingle();
        if (stopped) return;
        if (result.error) {
          status(result.status >= 400 && result.status < 500 ? 'error' : 'offline');
          return;
        }
        status('online');
        const snapshot = result.data?.snapshot ?? null;
        const text = JSON.stringify(snapshot);
        if (text !== previous) { onData(snapshot); previous = text; }
      } catch { status('offline'); }
      finally {
        reading = false;
        if (again) { again = false; read(); }
        else schedule();
      }
    }
    function offline() { status('offline'); }
    function reconnect() { status('connecting'); read(); }
    function visible() { if (!document.hidden) read(); }
    window.addEventListener('online', reconnect);
    window.addEventListener('offline', offline);
    document.addEventListener('visibilitychange', visible);
    reconnect();
    return () => {
      stopped = true;
      clearTimeout(timer);
      window.removeEventListener('online', reconnect);
      window.removeEventListener('offline', offline);
      document.removeEventListener('visibilitychange', visible);
      if (channel) db.removeChannel(channel);
    };
  }

  globalThis.Live = Object.freeze({
    configured, url, read, list, records, players, savePlayers, playerLists, user, login, logout, role, watch, save,
    publish: (id, snapshot) => write(id, snapshot),
    unpublish: (id,revision) => write(id,null,revision)
  });
})();
