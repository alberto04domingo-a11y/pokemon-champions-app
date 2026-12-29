(() => {
  const TARGET='byalbertoxx05';
  const rooms=new Map(), seen=new Set(), replayRequested=new Set();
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
  function emit(payload){log('RESULTADO DETECTADO',payload.result,payload.opponent||'(rival pendiente)',payload.format);window.postMessage({source:'PS_CHAMPIONS_TRACKER',payload},location.origin);}
  function askToSaveReplay(room,recordId){
    if(replayRequested.has(room))return;
    replayRequested.add(room);
    log('INTENTANDO GUARDAR REPLAY AUTOMÁTICAMENTE',room);
    let tries=0, lastState='';
    const report=(state,detail='')=>{
      if(state!==lastState){log(state,room,detail);lastState=state;}
    };
    const attempt=()=>{
      tries++;
      const roomElement=document.getElementById('room-'+room)
        || document.querySelector(`[id$="${CSS.escape(room)}"]`);
      // Showdown's markup has changed over time. Try the battle-local chat first,
      // then the known chatbox variants without ever targeting a different room.
      const scopes=roomElement?[roomElement]:[];
      const forms=[];
      for(const scope of scopes){
        for(const selector of [
          '.battle-log-add form.chatbox',
          '.battle-log-add form',
          'form.chatbox',
          'form'
        ]){
          const found=scope.querySelector(selector);
          if(found && !forms.includes(found))forms.push(found);
        }
      }
      let form=null,input=null;
      for(const candidate of forms){
        const field=candidate.querySelector(
          'textarea.textbox:not([disabled]), textarea[name="message"]:not([disabled]), textarea:not([disabled]), input.chatbox:not([disabled])'
        );
        if(field && field.getClientRects().length){
          form=candidate;input=field;break;
        }
      }
      // Some layouts place the textarea directly in the battle log container.
      if(!input && roomElement){
        input=roomElement.querySelector(
          '.battle-log-add textarea.textbox:not([disabled]), .battle-log-add textarea:not([disabled])'
        );
        form=input?.closest('form')||null;
      }
      if(!roomElement||!input){
        report('ESPERANDO AL CHAT DE LA BATALLA',`intento ${tries}/30; sala=${!!roomElement}`);
        if(tries<30){setTimeout(attempt,1000);return;}
        log('NO SE ENCONTRÓ EL CHAT DE LA BATALLA PARA ENVIAR /savereplay',room);
        window.postMessage({source:'PS_CHAMPIONS_TRACKER',type:'REPLAY_SAVE_FAILED',recordId,reason:'No se encontró un campo de chat visible dentro de la sala de batalla.'},location.origin);
        return;
      }
      try{
        const command='/savereplay';
        input.focus();
        const proto=input instanceof HTMLTextAreaElement
          ? HTMLTextAreaElement.prototype
          : HTMLInputElement.prototype;
        const setter=Object.getOwnPropertyDescriptor(proto,'value')?.set;
        if(setter)setter.call(input,command);else input.value=command;
        input.dispatchEvent(new InputEvent('input',{bubbles:true,inputType:'insertText',data:command}));
        input.dispatchEvent(new Event('change',{bubbles:true}));
        // Showdown handles chat submission from the textarea's Enter key handler.
        const enter={bubbles:true,cancelable:true,key:'Enter',code:'Enter',keyCode:13,which:13};
        input.dispatchEvent(new KeyboardEvent('keydown',enter));
        input.dispatchEvent(new KeyboardEvent('keypress',enter));
        input.dispatchEvent(new KeyboardEvent('keyup',enter));
        // Fallback for markup variants whose chatbox uses a native submit handler.
        if(form && typeof form.requestSubmit==='function'){
          setTimeout(()=>{
            if(input.isConnected && input.value.trim()==='/savereplay'){
              try{form.requestSubmit();}catch(e){log('ENVÍO NATIVO ALTERNATIVO NO DISPONIBLE',String(e));}
            }
          },250);
        }
        log('COMANDO /savereplay ENVIADO AL CHAT DE LA BATALLA',room);
        const replay='https://replay.pokemonshowdown.com/'+room.replace(/^battle-/,'');
        // Give Showdown time to publish the replay; background.js retries the URL check.
        setTimeout(()=>{
          window.postMessage({source:'PS_CHAMPIONS_TRACKER',type:'PS_VERIFY_REPLAY',recordId,replay,room},location.origin);
        },2500);
      }catch(e){
        log('ERROR ENVIANDO /savereplay',String(e));
        window.postMessage({source:'PS_CHAMPIONS_TRACKER',type:'REPLAY_SAVE_FAILED',recordId,reason:String(e)},location.origin);
      }
    };
    setTimeout(attempt,1200);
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
    s.ended=true;
    const winner=line.startsWith('|win|')?line.slice(5).trim():'';
    const me=Object.values(s.players).find(n=>norm(n)===norm(TARGET));
    if(!me){log('FIN DETECTADO SIN IDENTIFICAR USUARIO',s.players);return;}
    const opponent=Object.values(s.players).find(n=>norm(n)!==norm(TARGET))||'';
    const result=line==='|tie'?'tie':norm(winner)===norm(TARGET)?'win':'loss';
    const signature=[room,s.format,s.players.p1,s.players.p2,result].join('|');
    if(seen.has(signature))return;seen.add(signature);
    const id='ps-'+btoa(unescape(encodeURIComponent(signature))).replace(/[^a-z0-9]/gi,'').slice(0,32);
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
      if(m){room=m[1];let rest=m[2];if(!rest.startsWith('|'))rest='|'+rest;handleLine(room,rest);continue;}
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
    const win=payload.match(/\|win\|([^|\r\n]+)/);
    const tie=/\|tie(?:\||$)/.test(payload);
    if(st.ended||(!win&&!tie))return;
    st.ended=true;
    const me=Object.values(st.players).find(n=>norm(n)===norm(TARGET));
    if(!me){log('FIN DETECTADO SIN IDENTIFICAR USUARIO',room,st.players);return;}
    const opponent=Object.values(st.players).find(n=>norm(n)!==norm(TARGET))||'';
    const result=tie?'tie':norm(win[1].trim())===norm(TARGET)?'win':'loss';
    const signature=[room,st.format,st.players.p1,st.players.p2,result].join('|');
    if(seen.has(signature))return; seen.add(signature);
    const id='ps-'+btoa(unescape(encodeURIComponent(signature))).replace(/[^a-z0-9]/gi,'').slice(0,32);
    const finalFormat=st.format||room;
    const classification=classifyMode(finalFormat,room);
    log('RESULTADO DETECTADO DESDE CONSOLA',result,'ganador:',win?.[1]?.trim()||'empate','rival:',opponent||'(pendiente)');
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