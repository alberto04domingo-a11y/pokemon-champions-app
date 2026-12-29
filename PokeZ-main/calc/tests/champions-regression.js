// Regressiones locales del adaptador Champions + motor @smogon/calc incluido.
global.window=global;
const fs=require('fs');
const path=require('path');
eval(fs.readFileSync(path.join(__dirname,'../champions-engine.bundle.js'),'utf8'));
const C=global.ChampionsDamage, gen=C.Generations.get(9);
const dex=JSON.parse(fs.readFileSync(path.join(__dirname,'champions-pokedex.json'),'utf8'));
function assert(ok,msg){if(!ok)throw new Error(msg)}
function mon(name,sp=[0,0,0,0,0,0],nature='Serious'){
  const entry=dex[name]; assert(!!entry,`Missing dex entry: ${name}`);
  const natures={Serious:[1,1,1,1,1,1],Adamant:[1,1.1,1,0.9,1,1]};
  const mods=natures[nature];
  const values=entry.stats.map((base,i)=>i===0?base+75+sp[i]:Math.floor((base+20+sp[i])*mods[i]));
  const stats={hp:values[0],atk:values[1],def:values[2],spa:values[3],spd:values[4],spe:values[5]};
  const p=new C.Pokemon(gen,name,{level:50,nature:'Serious'});
  p.stats={...stats};p.rawStats={...stats};
  const map={Lucha:'Fighting',Veneno:'Poison',Fuego:'Fire',Siniestro:'Dark',Eléctrico:'Electric',Tierra:'Ground',Dragón:'Dragon'};
  p.types=entry.types.map(t=>map[t]||t);p.spValues=sp;
  return p;
}
// 1) Benchmark proporcionado: 0 SP, naturaleza neutral.
const a=mon('Sneasler'), d=mon('Incineroar');
const result=C.calculateChampions(gen,a,d,new C.Move(gen,'Close Combat'),new C.Field({gameType:'Singles'}));
const range=result.range(), pct=range.map(n=>n/d.maxHP()*100);
assert(range[0]===186&&range[1]===222,`Sneasler/Close Combat range mismatch: ${range}`);
assert(pct[0].toFixed(1)==='109.4'&&pct[1].toFixed(1)==='130.6',`Sneasler/Close Combat percent mismatch: ${pct}`);
assert(Array.isArray(result.damage)&&result.damage.length===16,'Damage engine must return all 16 rolls');
console.log(`PASS benchmark Sneasler Close Combat vs Incineroar: ${range[0]}-${range[1]} PS (${pct[0].toFixed(1)}-${pct[1].toFixed(1)}%)`);
// 2) SP and nature are applied before passing stats to the engine.
const boosted=mon('Sneasler',[0,32,0,0,0,0],'Adamant');
assert(boosted.rawStats.atk===200,`Adamant +32 Atk should be 200, got ${boosted.rawStats.atk}`);
assert(boosted.rawStats.hp===155,'HP should not be nature-modified');
console.log('PASS Champions stats: level 50, perfect IVs, SP cap input and nature modifier');
// 3) Type immunities are delegated to the engine (no partial hand-written chart).
const electric=new C.Pokemon(gen,'Pikachu',{level:50,nature:'Serious'});
electric.stats={hp:150,atk:150,def:120,spa:150,spd:120,spe:100};electric.rawStats={...electric.stats};electric.types=['Electric'];
const ground=new C.Pokemon(gen,'Garchomp',{level:50,nature:'Serious'});
ground.stats={hp:170,atk:150,def:120,spa:100,spd:100,spe:100};ground.rawStats={...ground.stats};ground.types=['Dragon','Ground'];
const immune=C.calculateChampions(gen,electric,ground,new C.Move(gen,'Thunderbolt'),new C.Field({gameType:'Singles'}));
assert(immune.range()[0]===0&&immune.range()[1]===0,'Electric move must do zero damage to Ground');
console.log('PASS engine type immunity: Electric vs Ground = 0');
