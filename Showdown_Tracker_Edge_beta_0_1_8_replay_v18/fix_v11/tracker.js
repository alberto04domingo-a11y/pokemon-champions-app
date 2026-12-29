(() => {
  const TARGET='byalbertoxx05';
  const rooms=new Map(), seen=new Set(), replayRequested=new Set(), replayAttached=new Set();
  const log=(...a)=>console.warn('[Showdown Tracker]',...a);
  const norm=s=>(s||'').trim().toLowerCase().replace(/[^a-z0-9]/g,'');
  // Showdown's ordinary battle protocol does not expose a universal BO3 flag.
  // Classify as BO3 only when the room/format explicitly identifies it.
  function classifyMode(format,room){
    const evidence=[format,room].filter(Boolean).join(' ');
    return /(?:\bbo\s*3\b|\bbest[ -]?of[ -]?three\b|\bbest[ -]?of[ -]?3\b)/i.test(evidence)
      ? {mode:'bo3',reason:'explicit-bo3-marker'}
      : {mode:'ladder',reason:'no-explicit-bo3-marker'};
  }
  function stateFor(room){if(!rooms.has(room))rooms.set(room,{players:{},format:'',ended:false,recordId:null});return rooms.get(room);}
  function finalReplayUrl(url,room){
    try{
      const u=new URL(url,location.href);
      if(u.origin!=='https://replay.pokemonshowdown.com')return '';
      const slug=u.pathname.replace(/^\/+|\/+$/g,'');
      const expected=String(room||'').replace(/^battle-/,'');
      if(!slug || slug==='download' || slug!==expected)return '';
      return u.href;
    }catch{return '';}
  }
  function attachReplayFromPopup(room,html){
    const st=stateFor(room);
    if(!st.recordId||replayAttached.has(room)||typeof html!=='string')return false;
    const matches=[...html.matchAll(/href\s*=\s*["']([^"']+)["']/gi)];
    for(const m of matches){
      const url=finalReplayUrl(m[1],room);
      if(!url)continue;
      replayAttached.add(room);
      log('ENLACE DEFINITIVO EXTRAÍDO DEL POPUP',room,url);
      window.postMessage({source:'PS_CHAMPIONS_TRACKER',type:'PS_ATTACH_REPLAY',recordId:st.recordId,replay:url},location.origin);
      return true;
    }
    return false;
  }
  function emit(payload){log('RESULTADO DETECTADO',payload.result,payload.opponent||'(rival pendiente)',payload.format);window.postMessage({source:'PS_CHAMPIONS_TRACKER',payload},location.origin);}
  function askToSaveReplay(room,recordId){
    if(replayRequested.has(room))return;
    replayRequested.add(room);
    log('PREPARANDO CAPTURA DEL REPLAY',room);
    let finished=false, observer=null, timeout=null;
    const roomElement=document.getElementById('room-'+room)
      || document.querySelector(`[id$="${CSS.escape(room)}"]`);
    const existingLinks=new Set(Array.from(document.querySelectorAll('a[href]'))
      .map(a=>a.href).filter(h=>!!finalReplayUrl(h,room)));
    const finish=(url)=>{
      if(finished)return;
      finished=true;
      if(observer)observer.disconnect();
      if(timeout)clearTimeout(timeout);
      log('ENLACE REAL DEL REPLAY CAPTURADO',room,url);
      window.postMessage({source:'PS_CHAMPIONS_TRACKER',type:'PS_ATTACH_REPLAY',recordId,replay:url},location.origin);
    };
    const scan=()=>{
      // Solo usamos la URL real que devuelve Showdown; nunca fabricamos una a partir de la sala.
      const anchors=Array.from(document.querySelectorAll('a[href]'));
      for(const a of anchors){
        let url='';
        try{url=new URL(a.href,location.href).href;}catch{continue;}
        url=finalReplayUrl(url,room);
        if(!url)continue;
        if(existingLinks.has(url))continue;
        const context=(a.closest('.ps-popup, .popup, .dialog, .ps-overlay, [role="dialog"]')||a.parentElement||document.body).innerText||'';
        if(/replay|uploaded|subido|guardado|available at|disponible/i.test(context)){
          finish(url);return true;
        }
      }
      return false;
    };
    observer=new MutationObserver(()=>scan());
    observer.observe(document.documentElement,{childList:true,subtree:true,attributes:true,attributeFilter:['href']});
    timeout=setTimeout(()=>{
      if(finished)return;
      observer.disconnect();
      log('NO SE RECIBIÓ EL ENLACE REAL DEL REPLAY',room,'Showdown no mostró el popup de confirmación.');
      window.postMessage({source:'PS_CHAMPIONS_TRACKER',type:'REPLAY_SAVE_FAILED',recordId,reason:'No apareció el enlace real del replay de Showdown.'},location.origin);
    },60000);
    // El DOM real de Showdown identifica el botón con data-cmd="/savereplay".
    // Esperamos hasta 12 s porque el panel de controles puede montarse después del mensaje |win|.
    let buttonAttempts=0;
    const findSaveButton=()=>{
      const scopes=roomElement?[roomElement,document]:[document];
      for(const scope of scopes){
        const exact=scope.querySelector('button[data-cmd="/savereplay"], [data-cmd="/savereplay"]');
        if(exact && !exact.disabled) return exact;
      }
      const normalizeLabel=value=>(value||'').toString().normalize('NFD').replace(/[\\u0300-\\u036f]/g,'').toLowerCase().replace(/\\s+/g,' ').trim();
      const candidates=Array.from(document.querySelectorAll('button, input[type="button"], input[type="submit"], a, [role="button"]'));
      return candidates.find(el=>{
        const label=normalizeLabel([el.innerText,el.textContent,el.value,el.getAttribute('aria-label'),el.title].filter(Boolean).join(' '));
        return !el.disabled && /(upload|subir).*(share|compartir).*(replay|repeticion)|(share|compartir).*(replay|repeticion)|(save|guardar).*(replay|repeticion)/i.test(label);
      })||null;
    };
    const clickWhenReady=()=>{
      if(finished)return;
      const button=findSaveButton();
      if(button){
        log('BOTÓN OFICIAL DETECTADO',room,'data-cmd=',button.getAttribute('data-cmd')||'(sin data-cmd)');
        log('PULSANDO BOTÓN OFICIAL DE GUARDAR REPLAY',room);
        button.click();
        let checks=0;
        const poll=()=>{if(finished||scan())return;if(++checks<40)setTimeout(poll,500);};
        setTimeout(poll,250);
        return;
      }
      if(++buttonAttempts<24){setTimeout(clickWhenReady,500);return;}
      observer.disconnect();clearTimeout(timeout);
      log('NO SE ENCONTRÓ EL BOTÓN OFICIAL DE GUARDAR REPLAY',room,'tras',buttonAttempts,'intentos');
      window.postMessage({source:'PS_CHAMPIONS_TRACKER',type:'REPLAY_SAVE_FAILED',recordId,reason:'No apareció el botón data-cmd="/savereplay" en la sala.'},location.origin);
    };
    setTimeout(clickWhenReady,300);
  }
  function handleLine(room,line){
    const s=stateFor(room);
    let m=line.match(/^\|player\|(p[1-4])\|([^|]+)/);
    if(m){s.players[m[1]]=m[2].trim();log('JUGADOR DETECTADO',m[1],m[2].trim());}
    m=line.match(/^\|tier\|(.+)/);if(m)s.format=m[1].trim();
    m=line.match(/^\|format\|(.+)/);if(m&&!s.format)s.format=m[1].trim();
    if(line.startsWith('|request|')){
      try{const req=JSON.parse(line.slice(9));if(req.side?.name&&req.side?.id)s.players[req.side.id]=req.side.name;if(req.format&&!s.format)s.format=req.format;}catch{}
    }
    if(s.ended||(!line.startsWith('|win|')&&line!=='|tie'))return;
    const winner=line.startsWith('|win|')?line.slice(5).trim():'';
    const me=Object.values(s.players).find(n=>norm(n)===norm(TARGET));
    // No bloquear el estado si el mensaje final llega antes que |player|.
    // La siguiente traza puede completar los jugadores y permitir clasificarlo.
    if(!me){log('FIN DETECTADO; ESPERANDO IDENTIFICACIÓN DEL USUARIO',room,s.players);return;}
    s.ended=true;
    const opponent=Object.values(s.players).find(n=>norm(n)!==norm(TARGET))||'';
    const result=line==='|tie'?'tie':norm(winner)===norm(TARGET)?'win':'loss';
    const signature=[room,s.format,s.players.p1,s.players.p2,result].join('|');
    if(seen.has(signature))return;seen.add(signature);
    const id='ps-'+Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,12);
    s.recordId=id;
    const finalFormat=s.format||room;
    const classification=classifyMode(finalFormat,room);
    emit({id,username:TARGET,mode:classification.mode,modeDetection:classification.reason,result,format:finalFormat,opponent,room,timestamp:new Date().toISOString(),replay:'',source:'edge-extension',needsReplay:true});
    askToSaveReplay(room,id);
  }
  function parseProtocolText(text){
    if(typeof text!=='string')return;
    let room=null;
    for(const raw of text.split(/\r?\n/)){
      if(!raw)continue;
      let m=raw.match(/^\|?>(battle-[^|]+)$/);
      if(m){room=m[1];continue;}
      m=raw.match(/^\|?(battle-[^|]+)\|(\|?.*)$/s);
      if(m){room=m[1];let rest=m[2];if(!rest.startsWith('|'))rest='|'+rest;if(rest.startsWith('|popup||html|'))attachReplayFromPopup(room,rest.slice('|popup||html|'.length));handleLine(room,rest);continue;}
      if(room&&raw.startsWith('|'))handleLine(room,raw);
    }
  }
  function parseFrame(data){
    if(typeof data!=='string')return;
    if(data.startsWith('a')){
      try{const arr=JSON.parse(data.slice(1));if(Array.isArray(arr)){for(const item of arr)parseProtocolText(item);return;}}
      catch(e){log('ERROR PARSEANDO SOCKJS',String(e));}
    }
    if(data==='o'||data==='h'||data.startsWith('c'))return;
    parseProtocolText(data);
  }
  async function parseAny(data){
    if(typeof data==='string')parseFrame(data);
    else if(data instanceof Blob){try{parseFrame(await data.text())}catch(e){log('ERROR BLOB',String(e));}}
    else if(data instanceof ArrayBuffer)parseFrame(new TextDecoder().decode(data));
  }
  // Instrumenta WebSocket y workers para diagnosticar dónde abre Showdown la conexión.
  const NativeWS=window.WebSocket;
  if(NativeWS&&!NativeWS.__psTracker){
    const WrappedWS=new Proxy(NativeWS,{
      construct(target,args){
        const ws=Reflect.construct(target,args,target);
        log('WEBSOCKET CREADO',String(args[0]).slice(0,180));
        ws.addEventListener('open',()=>log('WEBSOCKET ABIERTO',String(args[0]).slice(0,180)));
        ws.addEventListener('message',ev=>parseAny(ev.data));
        ws.addEventListener('error',()=>log('ERROR WEBSOCKET',String(args[0]).slice(0,180)));
        ws.addEventListener('close',ev=>log('WEBSOCKET CERRADO',ev.code,ev.reason||''));
        return ws;
      }
    });
    Object.defineProperty(WrappedWS,'__psTracker',{value:true});
    window.WebSocket=WrappedWS;
    log('INTERCEPTOR WEBSOCKET INSTALADO');
  }else log('INTERCEPTOR WEBSOCKET NO INSTALADO',!!NativeWS);

  // Showdown puede delegar parte de la red a workers; registramos su creación
  // para saber si la conexión se está abriendo fuera de window.
  const NativeWorker=window.Worker;
  if(NativeWorker&&!NativeWorker.__psTracker){
    const WrappedWorker=new Proxy(NativeWorker,{
      construct(target,args){
        log('WORKER CREADO',String(args[0]).slice(0,180));
        const worker=Reflect.construct(target,args,target);
        worker.addEventListener('error',e=>log('ERROR WORKER',e.message||''));
        return worker;
      }
    });
    Object.defineProperty(WrappedWorker,'__psTracker',{value:true});
    window.Worker=WrappedWorker;
  }
  const NativeSharedWorker=window.SharedWorker;
  if(NativeSharedWorker&&!NativeSharedWorker.__psTracker){
    const WrappedSharedWorker=new Proxy(NativeSharedWorker,{
      construct(target,args){
        log('SHAREDWORKER CREADO',String(args[0]).slice(0,180));
        return Reflect.construct(target,args,target);
      }
    });
    Object.defineProperty(WrappedSharedWorker,'__psTracker',{value:true});
    window.SharedWorker=WrappedSharedWorker;
  }

  // Showdown escribe las líneas de batalla en su propia consola como:
  // "✅ [battle-room-id] |request|..." y "✅ [battle-room-id] ...|win|..."
  // Capturamos esas trazas además del WebSocket, que no estaba llegando al wrapper.
  function parseShowdownConsole(args){
    const text=args.map(v=>typeof v==='string'?v:(v&&typeof v==='object'?JSON.stringify(v):String(v))).join(' ');
    const roomMatch=text.match(/\[(battle-[^\]]+)\]\s*/);
    if(!roomMatch)return;
    const room=roomMatch[1];
    const payload=text.slice(roomMatch.index+roomMatch[0].length);
    if(!payload.includes('|'))return;
    const popupIndex=payload.indexOf('|popup||html|');
    if(popupIndex>=0)attachReplayFromPopup(room,payload.slice(popupIndex+'|popup||html|'.length));
    const st=stateFor(room);
    const playerRe=/\|player\|(p[1-4])\|([^|]+)/g;
    let m;
    while((m=playerRe.exec(payload))){st.players[m[1]]=m[2].trim();log('JUGADOR DETECTADO',m[1],m[2].trim());}
    const requestIndex=payload.indexOf('|request|');
    if(requestIndex>=0){
      const raw=payload.slice(requestIndex+9);
      const brace=raw.indexOf('{');
      if(brace>=0){
        try{
          const req=JSON.parse(raw.slice(brace));
          if(req.side?.name&&req.side?.id)st.players[req.side.id]=req.side.name;
          if(req.format&&!st.format)st.format=req.format;
        }catch{}
      }
    }
    const tier=payload.match(/\|tier\|([^|]+)/)||payload.match(/\|format\|([^|]+)/);
    if(tier)st.format=tier[1].trim();
    const win=payload.match(/\|win\|([^|\s<\r\n]+)/);
    const tie=/\|tie(?:\||$)/.test(payload);
    if(st.ended||(!win&&!tie))return;
    const me=Object.values(st.players).find(n=>norm(n)===norm(TARGET));
    // No marcar la sala como finalizada hasta poder identificar al usuario.
    if(!me){log('FIN DETECTADO; ESPERANDO IDENTIFICACIÓN DEL USUARIO',room,st.players);return;}
    st.ended=true;
    const opponent=Object.values(st.players).find(n=>norm(n)!==norm(TARGET))||'';
    const winnerName=win ? win[1].trim().replace(/[^a-z0-9_-].*$/i,'') : '';
    const result=tie?'tie':(norm(winnerName)===norm(TARGET)?'win':'loss');
    log('COMPARACIÓN OFICIAL DE GANADOR',room,{winnerRaw:win?.[1]||'(empate)',winnerNormalized:norm(winnerName),targetNormalized:norm(TARGET),result});
    const signature=[room,st.format,st.players.p1,st.players.p2,result].join('|');
    if(seen.has(signature))return; seen.add(signature);
    const id='ps-'+Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,12);
    st.recordId=id;
    const finalFormat=st.format||room;
    const classification=classifyMode(finalFormat,room);
    log('RESULTADO DETECTADO DESDE CONSOLA',result,'ganador:',winnerName||'empate','rival:',opponent||'(pendiente)');
    emit({id,username:TARGET,mode:classification.mode,modeDetection:classification.reason,result,format:finalFormat,opponent,room,timestamp:new Date().toISOString(),replay:'',source:'edge-extension-console',needsReplay:true});
    askToSaveReplay(room,id);
  }
  for(const method of ['log','info','debug']){
    const original=console[method];
    if(typeof original!=='function'||original.__psTracker)continue;
    const wrapped=function(...args){
      try{parseShowdownConsole(args);}catch(e){log('ERROR LEYENDO TRAZA DE SHOWDOWN',String(e));}
      return Reflect.apply(original,this,args);
    };
    Object.defineProperty(wrapped,'__psTracker',{value:true});
    console[method]=wrapped;
  }
  log('CAPTURA DE TRAZAS DE SHOWDOWN INSTALADA');

  log('DETECTOR INSTALADO · REPLAYS AUTOMÁTICOS ACTIVOS');
})();