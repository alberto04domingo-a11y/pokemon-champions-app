const API=['http://127.0.0.1:8798/api/showdown/records','http://localhost:8798/api/showdown/records'];
async function request(path,options){
  let last;
  for(const base of API){
    try{
      const res=await fetch(base+path,{...options,cache:'no-store',credentials:'omit'});
      const txt=await res.text();let data={};try{data=txt?JSON.parse(txt):{}}catch{data={raw:txt.slice(0,250)}}
      if(!res.ok)throw Error(`HTTP ${res.status}: ${data.error||txt.slice(0,160)}`);
      return data;
    }catch(e){last=e;}
  }
  throw last||Error('Servidor local no disponible');
}
async function waitForReplay(url){
  let last='Showdown todavía no ha publicado el replay.';
  for(let i=0;i<16;i++){
    try{
      const res=await fetch(url+'.json',{cache:'no-store'});
      if(res.ok){
        const data=await res.json();
        if(data && typeof data==='object' && (data.id || data.log || data.inputLog || data.outputLog || data.format)) return true;
        // A successful JSON response is enough: Showdown may change its replay schema.
        if(data && typeof data==='object' && !Array.isArray(data)) return true;
        last='Showdown respondió, pero el replay aún no parece estar listo.';
      }else last=`El replay todavía no está disponible (HTTP ${res.status}).`;
    }catch(e){last=e.message;}
    await new Promise(r=>setTimeout(r,1500));
  }
  throw Error(last);
}
async function attachReplayWithRetry(recordId,replay){
  let last;
  for(let i=0;i<12;i++){
    try{
      const data=await request('/'+encodeURIComponent(recordId),{
        method:'PATCH',
        headers:{'Content-Type':'application/json'},
        body:JSON.stringify({replay})
      });
      return data;
    }catch(e){
      last=e;
      // The result POST and replay PATCH are independent messages; wait for POST to finish.
      await new Promise(r=>setTimeout(r,1000));
    }
  }
  throw last||Error('No se pudo asociar el replay al combate.');
}

chrome.runtime.onMessage.addListener((msg,sender,sendResponse)=>{
  if(msg?.type==='PS_TEST_CONNECTION'){
    request('',{method:'GET'}).then(d=>sendResponse({ok:true,message:'Servidor local accesible. Registros: '+(d.count??'?')})).catch(e=>sendResponse({ok:false,error:e.message}));
    return true;
  }
  if(msg?.type==='PS_SAVE_RECORD'){
    request('',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(msg.record)})
      .then(data=>sendResponse({ok:true,data})).catch(e=>sendResponse({ok:false,error:e.message}));
    return true;
  }
  if(msg?.type==='PS_ATTACH_REPLAY'){
    (async()=>{
      await waitForReplay(msg.replay);
      const data=await attachReplayWithRetry(msg.recordId,msg.replay);
      sendResponse({ok:true,replay:data.replay});
    })().catch(e=>sendResponse({ok:false,error:e.message}));
    return true;
  }
});
