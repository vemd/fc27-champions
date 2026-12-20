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

  function url(id) {
    try {
      const link = new URL(siteURL || location.href);
      if (!/^https?:$/.test(link.protocol) || link.username || link.password || !uuid.test(id)) return '';
      link.hash = '';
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
      auth: { detectSessionInUrl: false },
      global: { fetch: (input, init = {}) => fetch(input, {
        ...init, cache: 'no-store', signal: init.signal || AbortSignal.timeout?.(15000)
      }) }
    };
    // O leitor não acede à sessão de quem organiza, mesmo no mesmo navegador.
    if (spectator) {
      options.auth = { ...options.auth, persistSession: false, autoRefreshToken: false, storageKey: 'matchday.viewer' };
      return reader ||= createClient(supabaseURL, publishableKey, options);
    }
    return writer ||= createClient(supabaseURL, publishableKey, options);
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

  async function signup(email, password) {
    const db = await client();
    const { data, error } = await db.auth.signUp({ email: email.trim(), password });
    if (error) {
      if (error.status === 429) throw new Error('Demasiadas tentativas. Aguarda antes de voltar a tentar.');
      if (error.code === 'weak_password') throw new Error('Escolhe uma palavra-passe mais forte.');
      if (error.code === 'signup_disabled') throw new Error('O registo de contas está desativado no Supabase.');
      throw new Error(error.status >= 400 && error.status < 500
        ? 'Não foi possível criar a conta. Verifica o email ou tenta iniciar sessão.' : network);
    }
    return data.session?.user.email || null;
  }

  async function logout() {
    if (!configured) return;
    const db = await client();
    const { error } = await db.auth.signOut({ scope: 'local' });
    if (error) throw new Error('Sessão encerrada localmente. O servidor não confirmou a saída.');
  }

  function checked({ data, error, status }) {
    if (!error) return data;
    if (status === 401) throw new Error('Verifica a chave pública e volta a iniciar sessão.');
    if (status === 403 || error.code === '42501') throw new Error('Esta conta não tem autorização para esta ação. Verifica as permissões com o organizador.');
    if (error.code === '22023') throw new Error('A revisão do torneio é inválida.');
    if (status >= 400 && status < 500) throw new Error('Pedido recusado. Verifica se o projeto tem a versão atual de supabase.sql.');
    throw new Error(network);
  }

  async function role() {
    if (!await user()) return null;
    const db = await client();
    const value = checked(await db.rpc('matchday_role'));
    return value === 'owner' || value === 'scorer' ? value : null;
  }

  async function allow(email, grant) {
    if (typeof grant !== 'boolean') throw new Error('Escolhe se queres dar ou retirar acesso.');
    const db = await client();
    const ok = checked(await db.rpc('matchday_allow', { p_email: email.trim(), p_allow: grant }));
    if (!ok) throw new Error('Indica o email de outra conta já registada e confirmada.');
    return true;
  }

  // O último resultado e uma eventual remoção têm de chegar pela ordem de envio.
  let writes = Promise.resolve();
  async function write(id, snapshot, expected = null) {
    if (!uuid.test(id)) throw new Error('Identificador do torneio inválido.');
    const row = { id, snapshot: JSON.parse(JSON.stringify(snapshot)) };
    const request = writes.then(async () => {
      const db = await client();
      if (expected === null) {
        checked(await db.from(table).upsert(row, { onConflict: 'id' }));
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
    return checked(await db.from(table).select('id, title:snapshot->>title, updated:snapshot->>updated').not('snapshot','is',null).order('snapshot->>updated',{ascending:false}).limit(40)) || [];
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
        if (text !== previous) { previous = text; onData(snapshot); }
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
    configured, url, read, list, user, login, signup, logout, role, allow, watch, save,
    publish: (id, snapshot) => write(id, snapshot),
    unpublish: id => write(id, null)
  });
})();
