/* All offsets are measured from raw audio-clock timestamps, never quantized playback. */
(function(root){
const clamp=v=>Math.max(0,Math.min(1,v));
const mean=a=>a.length?a.reduce((s,v)=>s+v,0)/a.length:0;
const sd=a=>Math.sqrt(mean(a.map(x=>(x-mean(a))**2)));
const raw=n=>typeof n==='number'?n:(n.inputT??n.rawT??n.t);
const mod=(n,m)=>(n%m+m)%m;
function repeated(events,period,tolerance){
 const groups=new Map();
 for(const e of events){if(e.q<0)continue;const key=mod(e.q,period)+':'+(e.type??'hat');if(!groups.has(key))groups.set(key,[]);groups.get(key).push(e);}
 const differences=[],pattern=[];let repeats=0;
 for(const values of groups.values()){
  // Multiple hits in one grid cell are not evidence of repeating across cycles.
  const cycles=new Map();for(const e of values){const cycle=Math.floor(e.q/period);if(!cycles.has(cycle))cycles.set(cycle,[]);cycles.get(cycle).push(e.offset);}
  const averages=Array.from(cycles.values(),mean);
  if(averages.length<2)continue;
  const center=mean(averages);averages.forEach(x=>differences.push(Math.abs(x-center)));
  pattern.push(center);repeats=Math.max(repeats,averages.length);
 }
 const evidence=clamp(differences.length/6);
 return {score:clamp(1-mean(differences)/tolerance)*evidence,evidence,noise:mean(differences),spread:sd(pattern),repeats};
}
function analyzeHat(input,bpm=120,duration=8*60/bpm){
 const beat=60/bpm,step=beat/4;
 const times=input.map(raw).filter(t=>Number.isFinite(t)&&t>=-beat&&t<duration).sort((a,b)=>a-b);
 const events=times.map(t=>{const q=Math.round(t/step);return {t,q,offset:t-q*step};});
 const intervals=times.slice(1).map((t,i)=>t-times[i]);
 const offsets=events.map(e=>e.offset),averageOffset=mean(offsets),tolerance=Math.max(.012,Math.min(.026,beat*.05));
 const micro=repeated(events,8,tolerance),bars=repeated(events,16,tolerance);
 const repetition=Math.max(micro.score,bars.score);
 const confidence=clamp(times.length/8)*Math.max(micro.evidence,bars.evidence);
 const uniformity=intervals.length>1?clamp(1-sd(intervals)/Math.max(.01,mean(intervals))):0;
 const odd=[],even=[];
 for(const t of times){const eighth=Math.round(t/(beat/2)),offset=t-eighth*beat/2;(mod(eighth,2)?odd:even).push(offset);}
 const swingOffset=mean(odd)-mean(even);
 const swingPurity=Math.exp(-(sd(odd)+sd(even))/.008);
 const swing=odd.length>=2&&even.length>=2?clamp(swingOffset/(beat*.18))*repetition*swingPurity:0;
 const meanConsistency=clamp(1-sd(offsets)/Math.max(.018,step*.45));
 const laidBack=clamp(averageOffset/.045)*Math.max(meanConsistency,repetition)*confidence;
 const pushed=clamp(-averageOffset/.035)*Math.max(meanConsistency,repetition)*confidence;
 const bestPattern=micro.score>=bars.score?micro:bars;
 const unstable=clamp(bestPattern.noise/tolerance)*clamp(sd(offsets)/.018)*confidence;
 // Repeating nonuniform offsets count as drunk; residual noise does not.
 const drunk=clamp(Math.max(micro.spread,bars.spread)/.018)*repetition*(1-unstable)*confidence*(1-.75*swing);
 const tight=Math.exp(-Math.sqrt(mean(offsets.map(x=>x*x)))/.018)*confidence;
 return {count:times.length,meanInterval:mean(intervals),meanOffset:averageOffset,ahead:mean(offsets.filter(x=>x<0)),behind:mean(offsets.filter(x=>x>0)),offbeatOffset:mean(events.filter(e=>mod(e.q,4)!==0).map(e=>e.offset)),uniformity,swingOffset,microTimingRepetition:micro.score,barReproducibility:bars.score,repetitions:Math.max(micro.repeats,bars.repeats),randomInstability:unstable,confidence,tight,laidBack,pushed,swing,drunk,unstable,events,bpm,duration};
}
function analyzeRelations(input,hats,bpm=120,duration=8*60/bpm){
 const hat=analyzeHat(hats,bpm,duration),beat=60/bpm,step=beat/4;
 const hatTimes=hat.events.map(e=>e.t),events=[];
 // An eighth-note Hat is a clock, not the only playable subdivision. Measure
 // sixteenths against its interpolated phase; midpoint ties must not invent feel.
 const eighthClock=values=>{
  const indices=values.map(t=>Math.round(t/(beat/2)));
  return values.length>=6&&new Set(indices).size===values.length&&values.every((t,i)=>{const d=t-indices[i]*beat/2;return Math.abs(d)<=beat*.26+1e-8&&(indices[i]%2||Math.abs(d)<=beat*.14+1e-8);});
 };
 const drumTimes=input.map(raw).filter(Number.isFinite),eighthDrums=eighthClock(drumTimes);
 const eighthHat=eighthClock(hatTimes);
 const clock=hat.events.map(e=>{const q=eighthHat?2*Math.round(e.t/(beat/2)):e.q;return {q,offset:e.t-q*step};}).sort((a,b)=>a.q-b.q);
 for(const n of input){
  const t=raw(n);if(!hatTimes.length||!Number.isFinite(t))continue;
  const q=eighthDrums?2*Math.round(t/(beat/2)):Math.round(t/step);
  const left=clock.findLast(e=>e.q<=q)??clock[0],right=clock.find(e=>e.q>=q)??clock.at(-1);
  const phase=left.q===right.q?left.offset:left.offset+(right.offset-left.offset)*(q-left.q)/(right.q-left.q);
  const nearest=q*step+phase,offset=Math.abs(t-nearest)<1e-8?0:t-nearest;
  if(Math.abs(offset)>beat*.45)continue;
  events.push({t,type:n.type,hatT:nearest,offset,q});
 }
 const kicks=events.filter(e=>e.type==='kick').map(e=>e.offset),snares=events.filter(e=>e.type==='snare').map(e=>e.offset);
 const consistency=values=>values.length<2?0:Math.exp(-sd(values)/.018)*clamp(values.length/3);
 const kickMean=mean(kicks),snareMean=mean(snares),kickConsistency=consistency(kicks),snareConsistency=consistency(snares);
 // A late second Kick need not share the first Kick's phase. Learn each
 // instrument's position separately across bars; a single late hit is no proof.
 const positions=[];
 for(const type of ['kick','snare'])for(let slot=0;slot<16;slot++){
  const grouped=new Map();
  for(const e of events.filter(e=>e.type===type&&mod(e.q,16)===slot)){
   const cycle=Math.floor(e.q/16);if(!grouped.has(cycle))grouped.set(cycle,[]);grouped.get(cycle).push(e.offset);
  }
  const values=[...grouped.values()].map(mean);if(values.length<2)continue;
  const offset=mean(values),control=Math.exp(-sd(values)/.018);
  positions.push({type,slot,offset,control,late:clamp(offset/.045)*control});
 }
 const lateKicks=positions.filter(p=>p.type==='kick'&&p.offset>.008&&p.late>.2),lateSnares=positions.filter(p=>p.type==='snare'&&p.offset>.008&&p.late>.2);
 const kickLaidBack=Math.max(clamp(kickMean/.045)*kickConsistency,mean(lateKicks.map(p=>p.late)));
 const snareLaidBack=Math.max(clamp(snareMean/.045)*snareConsistency,mean(lateSnares.map(p=>p.late)));
 const selective=lateKicks.length>0&&positions.some(p=>p.type==='kick'&&p.offset<=.008&&p.control>.7);
 const coordination=lateKicks.length&&lateSnares.length?Math.sqrt(mean(lateKicks.map(p=>p.late))*mean(lateSnares.map(p=>p.late))):0;
 const laidBackProfile={variant:kickLaidBack>.2?(selective?'selective':snareLaidBack>.2?'shared':'kick'):'snare',positions,coordination,kickLaidBack,snareLaidBack};
 const micro=repeated(events,8,.023),bars=repeated(events,16,.023),repeat=Math.max(micro.score,bars.score);
 const confidence=clamp(events.length/6)*clamp(hatTimes.length/4);
 const tightRelative=Math.exp(-Math.sqrt(mean(events.map(e=>e.offset**2)))/.018)*confidence;
 const laidBack=Math.max(snareLaidBack,kickLaidBack,hat.laidBack*.65)*confidence;
 const pushed=Math.max(clamp(-kickMean/.035)*kickConsistency,hat.pushed*.65)*confidence;
 // A consistent leading Snare is its own intention, independent of leading Kick.
 const snarePushed=clamp((-snareMean-.008)/Math.min(.04,beat*.08))*snareConsistency*confidence;
 const pocket=Math.sqrt(clamp(-kickMean/.03)*clamp(snareMean/.045)*kickConsistency*snareConsistency)*confidence;
 const bestPattern=micro.score>=bars.score?micro:bars;
 const relativeNoise=clamp(bestPattern.noise/.023)*clamp(sd(events.map(e=>e.offset))/.022)*confidence;
 const unstable=Math.max(hat.unstable,relativeNoise);
 const centered=events.map(e=>({...e,offset:e.offset-(e.type==='kick'?kickMean:snareMean)}));
 const residualMicro=repeated(centered,8,.023),residualBars=repeated(centered,16,.023);
 const drunk=Math.max(hat.drunk,clamp(Math.max(residualMicro.spread,residualBars.spread)/.02)*repeat*(1-unstable)*confidence);
 const offbeats=events.filter(e=>mod(e.q,4)>=2).map(e=>e.offset);
 const swing=Math.max(hat.swing,clamp(mean(offbeats)/.05)*consistency(offbeats)*repeat);
 const tight=Math.sqrt(hat.tight*tightRelative);
 return {pocket,laidBack,laidBackProfile,kickLaidBack,pushed,snarePushed,swing,drunk,tight,unstable,confidence,hat,kickMean,snareMean,kickConsistency,snareConsistency,barReproducibility:bars.score,microTimingRepetition:micro.score,repetitions:Math.max(hat.repetitions,micro.repeats,bars.repeats),matched:events.length,events};
}
function enrich(analysis,groove){
 const a={...analysis,scores:{...analysis.scores},groove};
 if(!groove||groove.confidence===0)return a;
 const oldWeight=a.weight;
 const intentional=Math.max(groove.laidBack,groove.drunk,groove.pocket,groove.swing,groove.snarePushed??0);
 a.weight=clamp(a.weight+.12*groove.laidBack*(1-groove.swing));
 a.groovePower=Math.max((6*groove.laidBack+1.5*(groove.laidBackProfile?.coordination??0)*groove.confidence)*(1-groove.swing),4*groove.pocket,3*groove.pushed,3*(groove.snarePushed??0));
 a.power+=18*(a.weight-oldWeight)+a.groovePower;
 a.hits=Math.min(8,Math.max(1,a.hits+Math.round(groove.pushed)));
 const p=precision(groove),q=a.performanceQuality;
 if(p.score!=null){
  const pNorm=clamp(p.score/100);
  const recognized=!['unstable','other','none'].includes(p.id);
  const effective=recognized&&pNorm>.8&&(!q||q.score>=.25)?pNorm:Math.min(pNorm,q?.score??pNorm);
  const conf=Math.max(q?.confidence??0,groove.confidence);
  // Same leniency curve as rhythm.js.
  const felt=effective<=.5?effective:.5+.5*Math.pow(clamp((effective-.5)/.5),.6),skill=.9*Math.pow(clamp((felt-.55)/.45),1.6);
  const mult=Math.max(.1,Math.min(2.2,1+conf*(.12+.78*Math.pow(felt,1.5)+skill-1)));
  a.performanceQuality={...q,multiplier:mult,precisionScore:p.score};
  a.accuracy=Math.min(.98,Math.max(.15,.18+.80*Math.pow(felt,.85)+.04*Math.max(groove.tight,groove.pocket,intentional)));
 }else{
  const unstablePenalty=groove.unstable>.35?clamp(1-(groove.unstable-.35)/.45*.75):1;
  if(q&&unstablePenalty<1)a.performanceQuality={...q,multiplier:Math.max(.1,q.multiplier*unstablePenalty)};
  a.accuracy=Math.min(.98,Math.max(.15,a.accuracy+Math.max(.12*groove.tight,.08*groove.pocket,.08*intentional)-.45*groove.unstable));
 }
 a.instability=Math.min(.55,Math.max(0,(a.instability??0)*(1-.7*intentional)+.2*groove.unstable));
 a.scores.lightning+=.7*groove.drunk;a.scores.wind+=.35*groove.swing;
 a.element=Object.keys(a.scores).reduce((x,y)=>a.scores[x]>=a.scores[y]?x:y);
 a.effect=clamp(a.effect+.25*groove.drunk);
 return a;
}
function affinity(g,kind){
 if(!g)return [];
 const choices=kind==='stone'?[['laidBack',.25],['pocket',.12]]:kind==='fly'?[['pushed',.25],['snarePushed',.2],['swing',.18]]:kind==='machine'?[['tight',.2],['drunk',.26]]:kind==='plant'?[['swing',.18],['laidBack',.12]]:kind==='ghost'?[['laidBack',.25],['drunk',.25]]:kind==='crystal'?[['pocket',.2],['tight',.15]]:kind==='furnace'?[['swing',.18],['pocket',.15]]:kind==='conductor'?[['tight',.15],['laidBack',.12]]:[];
 const bonuses=choices.map(([id,strength])=>({id,multiplier:1+strength*(g[id]??0)}));
 return bonuses.length?[bonuses.reduce((best,next)=>next.multiplier>best.multiplier?next:best)]:[];
}
function classify(g){
 if(!g||!g.matched)return 'none';
 if(g.unstable>.55)return 'unstable';
 if(g.snarePushed>.2&&g.snarePushed>=Math.max(g.pocket,g.laidBack,g.pushed,g.drunk,g.swing))return 'snarePushed';
 if(g.drunk>.35&&g.drunk>Math.max(g.laidBack,g.pushed,g.pocket,g.swing)*1.15)return 'drunk';
 if(g.swing>.6&&g.swing>=Math.max(g.laidBack,g.pushed,g.pocket,g.drunk)*.9)return 'swing';
 if(g.pocket>.25)return 'pocket';
 if(g.laidBack>.2&&(g.snareMean>.008||(g.kickLaidBack??0)>.2))return 'laidBack';
 if(g.pushed>.2&&g.kickMean<-.008)return 'pushed';
 if(g.swing>.6)return 'swing';
 if(g.drunk>.2)return 'drunk';
 if(g.swing>.2)return 'swing';
 if(g.hat.laidBack>.2)return 'hatLaidBack';
 if(g.hat.pushed>.2)return 'hatPushed';
 return g.tight>.35?'tight':'other';
}
function describe(g){
 const id=classify(g),millis=n=>Math.round(Math.abs(n)*1000);
 if(id==='none')return 'Hatとの対応が少ないため、今回は音の特徴から攻撃。';
 if(id==='unstable')return 'ズレ方が毎回変わっている → 不安定。';
 if(id==='snarePushed')return `SnareがHatより平均${millis(g.snareMean)}ms前 → 前ノリスネア。`;
 if(id==='drunk')return `同じズレ方を${Math.max(2,g.repetitions)}回再現 → ドランク。`;
 if(id==='swing')return '裏拍を繰り返し遅らせた → スウィング。';
 if(id==='pocket')return `KickがHatより${millis(g.kickMean)}ms前、Snareが${millis(g.snareMean)}ms後ろ → ポケット。`;
 if(id==='laidBack'){
  const p=g.laidBackProfile;
  if(p?.variant==='selective'){
   const late=p.positions.filter(p=>p.type==='kick'&&p.offset>.008&&p.late>.2),beats=late.map(p=>`${1+p.slot/4}拍目`).join('・');
   const head=p.positions.some(p=>p.type==='kick'&&p.slot===0&&Math.abs(p.offset)<=.008);
   return `${head?'頭のKickを残し、':'Kickを拍ごとに置き分け、'}${beats}のKickを平均${millis(mean(late.map(p=>p.offset)))}ms後ろ${p.snareLaidBack>.2?'、Snareも後ろ':''} → レイドバック。`;
  }
  if(p?.variant==='shared')return `KickがHatより平均${millis(g.kickMean)}ms、Snareが平均${millis(g.snareMean)}ms後ろ → レイドバック。`;
  if(p?.variant==='kick')return `KickがHatより平均${millis(g.kickMean)}ms後ろ → レイドバック。`;
  return `SnareがHatより平均${millis(g.snareMean)}ms後ろ → レイドバック。`;
 }
 if(id==='pushed')return `KickがHatより平均${millis(g.kickMean)}ms前 → 前ノリ。`;
 if(id==='hatLaidBack')return `Hatを平均${millis(g.hat.meanOffset)}ms後ろに配置 → レイドバック。`;
 if(id==='hatPushed')return `Hatを平均${millis(g.hat.meanOffset)}ms前に配置 → 前ノリ。`;
 return id==='tight'?'Hatと低音・高音がほぼ同時 → タイト。':'Hatとの間隔を変えて、自分のノリを試そう。';
}
// Compare separate cycles, so a single hit cannot define its own perfect target.
// Intentional feel is measured against its recurring phase, not straight-grid error.
function precision(g){
 const id=classify(g),names={tight:'タイト／ジャスト',swing:'スウィング',drunk:'ドランク',laidBack:'レイドバック',pushed:'前ノリ',snarePushed:'前ノリスネア',pocket:'ポケット',hatLaidBack:'Hat後ノリ',hatPushed:'Hat前ノリ',unstable:'不安定',other:'ノリ探索中',none:'判定待ち'};
 // Fast tempi are never stricter in milliseconds than BPM 82 (the first enemy). Input denser than
 // sixteenth notes (mashing) keeps the strict tempo-relative tolerance.
 const bpm=g?.hat?.bpm??120,step=60/bpm/4,mashing=(g?.events?.length??0)>bpm*8/60*4;
 const tolerance=(mashing?step:Math.max(step,60/82/4))*.2;
 const errors=[];let total=0;
 const measure=(events,hat=false)=>{
  total+=events.length;
  if(id==='tight'){errors.push(...events.map(e=>Math.abs(e.offset)));return;}
  // Swing alternates eighths; drunk repeats its unequal offsets each bar.
  const period=['drunk','unstable','other','laidBack'].includes(id)?16:id==='swing'?4:1;
  const groups=new Map();
  for(const e of events){const q=hat&&id==='swing'?2*Math.round(e.t/(step*2)):e.q;
   const key=(e.type??'hat')+':'+mod(q,period);
   if(!groups.has(key))groups.set(key,[]);
   groups.get(key).push({...e,q,cycle:Math.floor(q/Math.max(period,16)),value:hat&&id==='swing'?e.t-q*step:e.offset});
  }
  for(const group of groups.values())for(const e of group){
   const peers=group.filter(p=>p.cycle!==e.cycle);
   if(peers.length)errors.push(Math.abs(e.value-mean(peers.map(p=>p.value))));
  }
 };
 measure(g?.hat?.events??[],true);const hatErrors=errors.length;measure(g?.events??[]);
 const coverage=total?errors.length/total:0,ready=id!=='none'&&errors.length>=6&&errors.length-hatErrors>=4&&coverage>=.5&&(g?.matched??0)>=4;
 const error=mean(errors);
 const variant=g?.laidBackProfile?.variant,label=names[id]+(id==='laidBack'?({selective:'・Kick置き分け',shared:'・Kick＋Snare',kick:'・Kick'})[variant]??'':'');
 return {id,label,score:ready?100*clamp(1-error/tolerance):null,errorMs:ready?error*1000:null,coverage,count:errors.length};
}
root.Groove={analyzeHat,analyzeRelations,enrich,affinity,classify,describe,precision};
if(typeof module!=='undefined')module.exports=root.Groove;
})(typeof window!=='undefined'?window:globalThis);
