const __cReg=(globalThis.__christopiaModules??=Object.create(null));const __cDef=(id,fn)=>{if(!__cReg[id])__cReg[id]={fn,exp:null};};const __cReq=(id)=>{const m=__cReg[id];if(!m)throw new Error("Missing bundled module: "+id);if(!m.exp){m.exp=Object.create(null);m.fn(m.exp,__cReq);}return m.exp;};
__cDef("apps/media/soundtrack.js",(__exp,__cReq)=>{const SAMPLE_RATE=44100;const NUM_CHANNELS=2;const BITS_PER_SAMPLE=16;const BYTES_PER_SAMPLE=BITS_PER_SAMPLE/8;const BLOCK_ALIGN=NUM_CHANNELS*BYTES_PER_SAMPLE;const WAV_HEADER_BYTES=44;const CHUNK_FRAMES=16384;const TWO_PI=Math.PI*2;const tracks=Object.freeze([Object.freeze({id:"campus-sunrise",title:"Quad Sunrise",artist:"Christopia Ensemble",album:"Christopia Disc I: Neon Campus",duration:48,genre:"Synthwave",}),Object.freeze({id:"library-rain",title:"Midnight at the Library",artist:"Christopia Ensemble",album:"Christopia Disc I: Neon Campus",duration:54,genre:"Lo-Fi Chillhop",}),Object.freeze({id:"pixel-arcade",title:"8-Bit Commons",artist:"Christopia Ensemble",album:"Christopia Disc I: Neon Campus",duration:44,genre:"Chiptune Fusion",}),Object.freeze({id:"coffee-circuit",title:"Espresso & Algorithms",artist:"Christopia Ensemble",album:"Christopia Disc I: Neon Campus",duration:58,genre:"Nu-Disco",}),Object.freeze({id:"starlight-drift",title:"Observatory Dome",artist:"Christopia Ensemble",album:"Christopia Disc II: Astral Observatory",duration:62,genre:"Ambient Synth",}),Object.freeze({id:"quantum-echo",title:"Quantum Echoes",artist:"Christopia Ensemble",album:"Christopia Disc II: Astral Observatory",duration:56,genre:"Downtempo",}),Object.freeze({id:"aurora-lab",title:"Aurora Over Menomonie",artist:"Christopia Ensemble",album:"Christopia Disc II: Astral Observatory",duration:66,genre:"Electronic",}),Object.freeze({id:"horizon-theme",title:"Christopia Horizon",artist:"Christopia Ensemble",album:"Christopia Disc II: Astral Observatory",duration:70,genre:"Cinematic Synth",}),]);const stations=Object.freeze([Object.freeze({id:"neon-campus-fm",name:"Neon Campus FM",trackIds:Object.freeze(["campus-sunrise","library-rain","pixel-arcade","coffee-circuit",]),}),Object.freeze({id:"astral-observatory-fm",name:"Astral Observatory FM",trackIds:Object.freeze(["starlight-drift","quantum-echo","aurora-lab","horizon-theme",]),}),Object.freeze({id:"deep-focus-radio",name:"Deep Focus Radio",trackIds:Object.freeze(["library-rain","starlight-drift","quantum-echo","aurora-lab",]),}),Object.freeze({id:"christopia-all-stars",name:"Christopia All-Access",trackIds:Object.freeze(["campus-sunrise","quantum-echo","coffee-circuit","aurora-lab","pixel-arcade","horizon-theme",]),}),]);const SCALES={major:[0,2,4,5,7,9,11],minor:[0,2,3,5,7,8,10],dorian:[0,2,3,5,7,9,10],lydian:[0,2,4,6,7,9,11],mixolydian:[0,2,4,5,7,9,10],majPent:[0,2,4,7,9],minPent:[0,3,5,7,10],};const TRACK_SPECS={"campus-sunrise":{seed:101,bpm:112,rootMidi:62,scale:"major",chords:[[0,2,4,6],[4,6,8,10],[5,7,9,11],[3,5,7,9],],motifA:[0,2,4,null,6,4,2,1,2,null,4,5,4,2,0,null],motifB:[4,5,6,7,6,4,2,null,5,4,2,1,2,4,2,null],arpPattern:[0,1,2,3,2,1,0,2],bassPattern:[0,0,null,0,0,null,4,2],drumStyle:"synthwave",leadTimbre:"warmPulse",padTimbre:"detunedPad",bassTimbre:"subSaw",swing:0,delaySec:0.268,delayMix:0.22,fadeInSec:0.35,fadeOutSec:2.2,},"library-rain":{seed:202,bpm:82,rootMidi:65,scale:"dorian",chords:[[0,2,4,6],[3,5,7,9],[1,3,5,7],[4,6,8,10],],motifA:[4,null,3,2,0,null,1,2,3,null,2,0,-1,null,0,null],motifB:[6,5,4,null,3,4,5,4,2,null,3,2,0,null,-1,null],arpPattern:[0,2,1,3],bassPattern:[0,null,null,0,null,2,0,null],drumStyle:"chillhop",leadTimbre:"softFlute",padTimbre:"fmEpiano",bassTimbre:"warmSub",swing:0.14,delaySec:0.365,delayMix:0.24,fadeInSec:0.6,fadeOutSec:2.6,},"pixel-arcade":{seed:303,bpm:124,rootMidi:60,scale:"lydian",chords:[[0,2,4,6],[1,3,5,7],[4,6,8,10],[5,7,9,11],],motifA:[0,2,4,6,7,6,4,2,3,4,5,4,2,1,0,null],motifB:[7,6,5,4,5,6,7,null,6,4,2,4,5,4,2,null],arpPattern:[0,1,2,3,0,2,1,3],bassPattern:[0,7,0,7,0,4,2,0],drumStyle:"chiptune",leadTimbre:"chipLead",padTimbre:"chipChord",bassTimbre:"chipBass",swing:0,delaySec:0.181,delayMix:0.16,fadeInSec:0.15,fadeOutSec:1.8,},"coffee-circuit":{seed:404,bpm:116,rootMidi:57,scale:"minor",chords:[[0,2,4,6],[5,7,9,11],[2,4,6,8],[4,6,8,10],],motifA:[0,null,2,3,4,null,3,2,4,5,4,2,0,null,-1,null],motifB:[4,5,7,null,5,4,2,3,4,null,2,1,0,null,2,null],arpPattern:[0,2,3,1,2,0,3,2],bassPattern:[0,null,0,4,0,null,2,4],drumStyle:"nudisco",leadTimbre:"fmPluck",padTimbre:"fmEpiano",bassTimbre:"subSaw",swing:0.04,delaySec:0.258,delayMix:0.2,fadeInSec:0.25,fadeOutSec:2.2,},"starlight-drift":{seed:505,bpm:76,rootMidi:64,scale:"lydian",chords:[[0,2,4,6],[1,3,5,7],[3,5,7,9],[4,6,8,10],],motifA:[4,null,null,6,4,null,2,null,1,null,2,4,2,null,null,null],motifB:[7,null,6,4,5,null,4,2,4,null,2,1,0,null,null,null],arpPattern:[0,1,2,3],bassPattern:[0,null,null,null,0,null,4,null],drumStyle:"ambient",leadTimbre:"glassBell",padTimbre:"detunedPad",bassTimbre:"warmSub",swing:0,delaySec:0.394,delayMix:0.32,fadeInSec:1.2,fadeOutSec:3.0,},"quantum-echo":{seed:606,bpm:92,rootMidi:67,scale:"minor",chords:[[0,2,4,6],[3,5,7,9],[5,7,9,11],[4,6,8,10],],motifA:[0,2,3,null,4,3,2,null,3,4,6,4,3,2,0,null],motifB:[7,6,4,null,3,4,5,4,2,3,4,2,0,null,-1,null],arpPattern:[0,2,1,3,2,1],bassPattern:[0,null,0,null,4,null,2,0],drumStyle:"halftime",leadTimbre:"fmPluck",padTimbre:"detunedPad",bassTimbre:"warmSub",swing:0.08,delaySec:0.326,delayMix:0.28,fadeInSec:0.5,fadeOutSec:2.5,},"aurora-lab":{seed:707,bpm:104,rootMidi:66,scale:"minor",chords:[[0,2,4,6],[5,7,9,11],[2,4,6,8],[4,6,8,10],],motifA:[4,2,0,null,2,4,5,4,2,null,3,2,0,-1,0,null],motifB:[7,6,4,2,4,5,7,null,6,4,3,2,4,2,0,null],arpPattern:[0,1,3,2,1,3,2,0],bassPattern:[0,0,4,0,0,2,4,2],drumStyle:"electronic",leadTimbre:"glassBell",padTimbre:"fmEpiano",bassTimbre:"subSaw",swing:0,delaySec:0.288,delayMix:0.26,fadeInSec:0.6,fadeOutSec:2.8,},"horizon-theme":{seed:808,bpm:96,rootMidi:61,scale:"minor",chords:[[0,2,4,6],[5,7,9,11],[2,4,6,8],[4,6,8,10],],motifA:[0,null,2,4,5,null,4,2,4,null,6,7,6,4,2,null],motifB:[7,null,9,7,6,4,5,null,4,2,4,6,4,2,0,null],arpPattern:[0,2,1,3,2,3],bassPattern:[0,null,0,0,null,4,2,0],drumStyle:"cinematic",leadTimbre:"warmPulse",padTimbre:"detunedPad",bassTimbre:"subSaw",swing:0,delaySec:0.312,delayMix:0.27,fadeInSec:0.9,fadeOutSec:3.0,},};function createRng(seed){let state=seed>>>0;return()=>{state=(state*1664525+1013904223)>>>0;return state/4294967296;};}
function midiToFreq(midi){return 440*Math.pow(2,(midi-69)/12);}
function scaleDegreeToMidi(rootMidi,scaleName,degree){const intervals=SCALES[scaleName];const len=intervals.length;const octave=Math.floor(degree/len);const idx=((degree%len)+len)%len;return rootMidi+octave*12+intervals[idx];}
function polyBlep(t,dt){if(t<dt){const x=t/dt;return x+x-x*x-1;}
if(t>1-dt){const x=(t-1)/dt;return x*x+x+x+1;}
return 0;}
function oscPolyBlepSaw(phase01,dt){return 2*phase01-1-polyBlep(phase01,dt);}
function oscPolyBlepPulse(phase01,dt,width=0.5){let v=phase01<width?1:-1;v+=polyBlep(phase01,dt);v-=polyBlep((phase01-width+1)%1,dt);return v;}
function oscTriangle(phase01){return 1-4*Math.abs(Math.round(phase01-0.25)-(phase01-0.25));}
function adsr(t,dur,a,d,s,r){if(t<0)return 0;const releaseStart=Math.max(a+d,dur-r);if(t>=dur)return 0;if(t<a)return a>0?t/a:1;if(t<a+d){const k=(t-a)/d;return 1-(1-s)*k;}
if(t<releaseStart)return s;const relLen=Math.max(0.005,dur-releaseStart);return s*Math.max(0,1-(t-releaseStart)/relLen);}
function createAbortError(signal){if(signal?.reason instanceof Error)return signal.reason;if(typeof signal?.reason==="string"&&signal.reason){return new DOMException(signal.reason,"AbortError");}
return new DOMException("Soundtrack synthesis aborted","AbortError");}
function throwIfAborted(signal){if(signal?.aborted){throw createAbortError(signal);}}
function yieldToEventLoop(signal){throwIfAborted(signal);return new Promise((resolve,reject)=>{const onAbort=()=>{clearTimeout(timer);reject(createAbortError(signal));};const timer=setTimeout(()=>{signal?.removeEventListener?.("abort",onAbort);if(signal?.aborted){reject(createAbortError(signal));}else{resolve();}},0);signal?.addEventListener?.("abort",onAbort,{once:true});});}
function buildTrackEvents(spec,durationSec){const secPerBeat=60/spec.bpm;const barSec=secPerBeat*4;const totalBars=Math.floor(durationSec/barSec);const events=[];const pushNote=(startSec,durSec,kind,freq,vel,pan=0)=>{if(startSec>=durationSec-0.15)return;const clampedDur=Math.min(durSec,durationSec-startSec);if(clampedDur<=0.02)return;events.push({startSample:Math.floor(startSec*SAMPLE_RATE),endSample:Math.floor((startSec+clampedDur)*SAMPLE_RATE),kind,freq,vel,pan,durSec:clampedDur,});};for(let bar=0;bar<totalBars;bar++){const barStart=bar*barSec;const progress=bar/Math.max(1,totalBars-1);const isIntro=bar<2;const isOutro=bar>=totalBars-2;const isBSection=!isIntro&&!isOutro&&bar>=Math.floor(totalBars*0.4)&&bar<Math.floor(totalBars*0.72);const chord=spec.chords[bar%spec.chords.length];const chordRootDegree=chord[0];const padVel=isIntro?0.18:isOutro?0.15:0.24;for(let i=0;i<chord.length;i++){const midi=scaleDegreeToMidi(spec.rootMidi-12,spec.scale,chord[i]);const pan=(i-1.5)*0.22;pushNote(barStart,barSec*0.98,spec.padTimbre,midiToFreq(midi),padVel,pan);}
if(!isOutro){const arpSteps=8;const stepSec=barSec/arpSteps;for(let s=0;s<arpSteps;s++){const chordDegree=chord[spec.arpPattern[s%spec.arpPattern.length]%chord.length];const midi=scaleDegreeToMidi(spec.rootMidi,spec.scale,chordDegree+(isBSection?7:0));const swingOffset=s%2===1?stepSec*spec.swing:0;const vel=isIntro?0.08:0.13;pushNote(barStart+s*stepSec+swingOffset,stepSec*0.85,"arpPluck",midiToFreq(midi),vel,(s%2===0?-0.35:0.35));}}
if(bar>=1&&bar<totalBars-1){const bassSteps=8;const stepSec=barSec/bassSteps;for(let s=0;s<bassSteps;s++){const degOffset=spec.bassPattern[s%spec.bassPattern.length];if(degOffset===null)continue;const midi=scaleDegreeToMidi(spec.rootMidi-24,spec.scale,chordRootDegree+degOffset);const swingOffset=s%2===1?stepSec*spec.swing:0;pushNote(barStart+s*stepSec+swingOffset,stepSec*0.88,spec.bassTimbre,midiToFreq(midi),0.34,0);}}
if(bar>=1&&bar<totalBars-1){const motif=isBSection?spec.motifB:spec.motifA;const halfPhrase=bar%2;const stepSec=barSec/8;for(let s=0;s<8;s++){const deg=motif[halfPhrase*8+s];if(deg===null||deg===undefined)continue;const midi=scaleDegreeToMidi(spec.rootMidi+12,spec.scale,deg);const swingOffset=s%2===1?stepSec*spec.swing:0;const vel=isIntro||isOutro?0.18:0.28+0.04*Math.sin(progress*Math.PI);pushNote(barStart+s*stepSec+swingOffset,stepSec*1.35,spec.leadTimbre,midiToFreq(midi),vel,0.12*Math.sin((bar+s)*0.7));}}
if(bar>=1&&bar<totalBars-1){const drumSteps=16;const stepSec=barSec/drumSteps;for(let s=0;s<drumSteps;s++){const swingOffset=s%2===1?stepSec*spec.swing:0;const t=barStart+s*stepSec+swingOffset;if(spec.drumStyle==="synthwave"||spec.drumStyle==="nudisco"){if(s%4===0)pushNote(t,0.18,"kick",55,0.55,0);if(s===4||s===12)pushNote(t,0.22,"snare",180,0.36,-0.05);if(s%2===0||spec.drumStyle==="nudisco"){pushNote(t,0.07,"hat",6500,s%4===2?0.15:0.08,0.25);}}else if(spec.drumStyle==="chillhop"){if(s===0||s===7||s===10)pushNote(t,0.2,"kick",50,0.52,0);if(s===4||s===12)pushNote(t,0.19,"snare",165,0.3,-0.08);if(s%2===0)pushNote(t,0.06,"hat",5200,s%4===2?0.11:0.06,0.22);}else if(spec.drumStyle==="chiptune"){if(s===0||s===6||s===8)pushNote(t,0.12,"kick",65,0.5,0);if(s===4||s===12)pushNote(t,0.12,"snare",220,0.32,0.1);if(s%2===0)pushNote(t,0.04,"hat",8000,0.1,-0.2);}else if(spec.drumStyle==="halftime"){if(s===0||s===10)pushNote(t,0.22,"kick",48,0.54,0);if(s===8)pushNote(t,0.24,"snare",175,0.34,0.06);if(s%2===1)pushNote(t,0.08,"hat",6000,0.09,-0.22);}else if(spec.drumStyle==="electronic"||spec.drumStyle==="cinematic"){if(s===0||(spec.drumStyle==="electronic"&&s===10)){pushNote(t,0.22,"kick",52,0.52,0);}
if(s===4||s===12)pushNote(t,0.2,"snare",170,0.28,-0.08);if(s%4===2)pushNote(t,0.09,"hat",5800,0.1,0.24);}else{if(s===0)pushNote(t,0.24,"kick",46,0.34,0);if(s===8||s===14)pushNote(t,0.1,"hat",4800,0.06,s===8?-0.3:0.3);}}}}
events.sort((a,b)=>a.startSample-b.startSample);return events;}
function createActiveVoice(ev,rng){return{...ev,phase:rng(),phase2:rng(),lpState:0,noiseSeed:(rng()*0xffffffff)>>>0,};}
function renderVoiceSample(voice,sampleIdx,rng){const t=(sampleIdx-voice.startSample)/SAMPLE_RATE;const dur=voice.durSec;const dt=voice.freq/SAMPLE_RATE;let sample=0;switch(voice.kind){case"warmPulse":{const env=adsr(t,dur,0.015,0.12,0.65,0.14);const vib=1+0.003*Math.sin(TWO_PI*5.2*t);voice.phase=(voice.phase+dt*vib)%1;const raw=0.65*oscPolyBlepPulse(voice.phase,dt,0.35)+0.35*oscTriangle(voice.phase);voice.lpState+=0.18*(raw-voice.lpState);sample=voice.lpState*env*voice.vel;break;}
case"softFlute":{const env=adsr(t,dur,0.04,0.15,0.72,0.16);const vib=1+0.004*Math.sin(TWO_PI*4.8*t);voice.phase=(voice.phase+dt*vib)%1;const tone=0.75*Math.sin(TWO_PI*voice.phase)+0.25*oscTriangle(voice.phase);sample=tone*env*voice.vel;break;}
case"chipLead":{const env=adsr(t,dur,0.005,0.08,0.6,0.06);voice.phase=(voice.phase+dt)%1;sample=oscPolyBlepPulse(voice.phase,dt,0.25)*env*voice.vel*0.72;break;}
case"fmPluck":{const env=adsr(t,dur,0.005,0.18,0.22,0.12);const modEnv=Math.exp(-t*14);voice.phase=(voice.phase+dt)%1;voice.phase2=(voice.phase2+dt*2)%1;const mod=Math.sin(TWO_PI*voice.phase2)*1.8*modEnv;sample=Math.sin(TWO_PI*voice.phase+mod)*env*voice.vel;break;}
case"glassBell":{const env=adsr(t,dur,0.008,0.35,0.25,0.25);const modEnv=Math.exp(-t*7);voice.phase=(voice.phase+dt)%1;voice.phase2=(voice.phase2+dt*3.0)%1;const mod=Math.sin(TWO_PI*voice.phase2)*1.3*modEnv;sample=Math.sin(TWO_PI*voice.phase+mod)*env*voice.vel;break;}
case"arpPluck":{const env=adsr(t,dur,0.004,0.11,0.18,0.08);voice.phase=(voice.phase+dt)%1;const raw=0.6*oscTriangle(voice.phase)+0.4*Math.sin(TWO_PI*voice.phase);sample=raw*env*voice.vel;break;}
case"detunedPad":{const env=adsr(t,dur,0.25,0.3,0.78,0.35);voice.phase=(voice.phase+dt*0.997)%1;voice.phase2=(voice.phase2+dt*1.003)%1;const raw=0.5*(oscPolyBlepSaw(voice.phase,dt)+oscPolyBlepSaw(voice.phase2,dt));voice.lpState+=0.06*(raw-voice.lpState);sample=voice.lpState*env*voice.vel;break;}
case"fmEpiano":{const env=adsr(t,dur,0.01,0.35,0.48,0.22);const modEnv=Math.exp(-t*9);voice.phase=(voice.phase+dt)%1;voice.phase2=(voice.phase2+dt*1)%1;const mod=Math.sin(TWO_PI*voice.phase2)*1.1*modEnv;sample=Math.sin(TWO_PI*voice.phase+mod)*env*voice.vel;break;}
case"chipChord":{const env=adsr(t,dur,0.01,0.12,0.55,0.1);voice.phase=(voice.phase+dt)%1;sample=oscTriangle(voice.phase)*env*voice.vel;break;}
case"subSaw":{const env=adsr(t,dur,0.008,0.09,0.72,0.08);voice.phase=(voice.phase+dt)%1;const raw=0.55*Math.sin(TWO_PI*voice.phase)+0.45*oscPolyBlepSaw(voice.phase,dt);voice.lpState+=0.11*(raw-voice.lpState);sample=voice.lpState*env*voice.vel;break;}
case"warmSub":{const env=adsr(t,dur,0.01,0.12,0.75,0.1);voice.phase=(voice.phase+dt)%1;sample=(0.75*Math.sin(TWO_PI*voice.phase)+0.25*oscTriangle(voice.phase))*env*voice.vel;break;}
case"chipBass":{const env=adsr(t,dur,0.004,0.08,0.65,0.05);voice.phase=(voice.phase+dt)%1;sample=oscPolyBlepPulse(voice.phase,dt,0.5)*env*voice.vel*0.65;break;}
case"kick":{const env=Math.exp(-t*22);const pitchSweep=voice.freq+115*Math.exp(-t*48);voice.phase=(voice.phase+pitchSweep/SAMPLE_RATE)%1;const click=t<0.008?(1-t/0.008)*0.25:0;sample=(Math.sin(TWO_PI*voice.phase)*env+click)*voice.vel;break;}
case"snare":{const env=Math.exp(-t*24);const noise=rng()*2-1;voice.phase=(voice.phase+voice.freq/SAMPLE_RATE)%1;const body=Math.sin(TWO_PI*voice.phase)*Math.exp(-t*36)*0.45;voice.lpState+=0.35*(noise-voice.lpState);sample=(voice.lpState*0.75+body)*env*voice.vel;break;}
case"hat":{const env=Math.exp(-t*58);const noise=rng()*2-1;const hp=noise-voice.lpState;voice.lpState+=0.55*(noise-voice.lpState);sample=hp*env*voice.vel;break;}
default:break;}
return sample;}
function writeWavHeader(view,numFrames){const dataBytes=numFrames*BLOCK_ALIGN;const writeAscii=(offset,str)=>{for(let i=0;i<str.length;i++){view.setUint8(offset+i,str.charCodeAt(i));}};writeAscii(0,"RIFF");view.setUint32(4,36+dataBytes,true);writeAscii(8,"WAVE");writeAscii(12,"fmt ");view.setUint32(16,16,true);view.setUint16(20,1,true);view.setUint16(22,NUM_CHANNELS,true);view.setUint32(24,SAMPLE_RATE,true);view.setUint32(28,SAMPLE_RATE*BLOCK_ALIGN,true);view.setUint16(32,BLOCK_ALIGN,true);view.setUint16(34,BITS_PER_SAMPLE,true);writeAscii(36,"data");view.setUint32(40,dataBytes,true);}
async function synthesize(id,signal){throwIfAborted(signal);const track=tracks.find((t)=>t.id===id);const spec=TRACK_SPECS[id];if(!track||!spec){throw new Error(`Unknown soundtrack track id: ${String(id)}`);}
const totalFrames=Math.round(track.duration*SAMPLE_RATE);const wavBytes=new Uint8Array(WAV_HEADER_BYTES+totalFrames*BLOCK_ALIGN);const view=new DataView(wavBytes.buffer);writeWavHeader(view,totalFrames);const events=buildTrackEvents(spec,track.duration);const rng=createRng(spec.seed);const activeVoices=[];let eventCursor=0;const delayFrames=Math.max(1,Math.round(spec.delaySec*SAMPLE_RATE));const delayL=new Float32Array(delayFrames);const delayR=new Float32Array(delayFrames);let delayIdx=0;const fadeInFrames=Math.max(1,Math.round(spec.fadeInSec*SAMPLE_RATE));const fadeOutFrames=Math.max(1,Math.round(spec.fadeOutSec*SAMPLE_RATE));const fadeOutStart=Math.max(0,totalFrames-fadeOutFrames);for(let chunkStart=0;chunkStart<totalFrames;chunkStart+=CHUNK_FRAMES){throwIfAborted(signal);const chunkEnd=Math.min(totalFrames,chunkStart+CHUNK_FRAMES);for(let i=chunkStart;i<chunkEnd;i++){while(eventCursor<events.length&&events[eventCursor].startSample<=i){if(events[eventCursor].endSample>i){activeVoices.push(createActiveVoice(events[eventCursor],rng));}
eventCursor++;}
let dryL=0;let dryR=0;for(let v=activeVoices.length-1;v>=0;v--){const voice=activeVoices[v];if(i>=voice.endSample){activeVoices.splice(v,1);continue;}
const s=renderVoiceSample(voice,i,rng);const panAngle=(voice.pan+1)*(Math.PI*0.25);dryL+=s*Math.cos(panAngle);dryR+=s*Math.sin(panAngle);}
const tapL=delayL[delayIdx];const tapR=delayR[delayIdx];delayL[delayIdx]=dryL*0.45+tapR*0.36;delayR[delayIdx]=dryR*0.45+tapL*0.36;delayIdx=(delayIdx+1)%delayFrames;let outL=dryL+tapL*spec.delayMix;let outR=dryR+tapR*spec.delayMix;let masterEnv=1;if(i<fadeInFrames){masterEnv*=i/fadeInFrames;}
if(i>=fadeOutStart){masterEnv*=Math.max(0,(totalFrames-1-i)/fadeOutFrames);}
outL=Math.tanh(outL*1.15)*0.82*masterEnv;outR=Math.tanh(outR*1.15)*0.82*masterEnv;const pcmL=Math.max(-32768,Math.min(32767,Math.round(outL*32767)));const pcmR=Math.max(-32768,Math.min(32767,Math.round(outR*32767)));const byteOffset=WAV_HEADER_BYTES+i*BLOCK_ALIGN;view.setInt16(byteOffset,pcmL,true);view.setInt16(byteOffset+2,pcmR,true);}
if(chunkEnd<totalFrames){await yieldToEventLoop(signal);}}
throwIfAborted(signal);return new Blob([wavBytes],{type:"audio/wav"});}
Object.defineProperties(__exp,{"tracks":{enumerable:true,get:()=>tracks},"stations":{enumerable:true,get:()=>stations},"synthesize":{enumerable:true,get:()=>synthesize}});});
__cDef("apps/media/music.js",(__exp,__cReq)=>{const{tracks,stations,synthesize}=__cReq("apps/media/soundtrack.js");const SKINS=Object.freeze([Object.freeze({id:"win98-classic",label:"Win98 Classic",vfdFg:"#6eff9f",vfdDim:"#2b7a4b",vfdAmber:"#ffcf5c",vfdPeak:"#ff5e5e",}),Object.freeze({id:"christopia-glass",label:"Christopia Glass",vfdFg:"#64f0ff",vfdDim:"#1e738a",vfdAmber:"#ffe26a",vfdPeak:"#ff6b9d",}),Object.freeze({id:"hifi-graphite",label:"Hi-Fi Graphite",vfdFg:"#ffb84d",vfdDim:"#7d561c",vfdAmber:"#ffe08a",vfdPeak:"#ff5252",}),Object.freeze({id:"cyber-mint",label:"Cyber Mint",vfdFg:"#7efce0",vfdDim:"#267565",vfdAmber:"#f9ff78",vfdPeak:"#ff77aa",}),]);const SKIN_MAP=new Map(SKINS.map((s)=>[s.id,s]));function formatTime(seconds){if(!Number.isFinite(seconds)||seconds<0)return"00:00";const whole=Math.floor(seconds);const mins=Math.floor(whole/60);const secs=whole%60;return`${String(mins).padStart(2,"0")}:${String(secs).padStart(2,"0")}`;}
function getVirtualCds(){const byAlbum=new Map();for(const track of tracks){if(!byAlbum.has(track.album)){byAlbum.set(track.album,[]);}
byAlbum.get(track.album).push(track.id);}
const cds=[];let idx=0;for(const[album,trackIds]of byAlbum.entries()){cds.push({id:`cd-${idx+1}`,name:album,artKey:idx===0?"disc-neon":"disc-astral",trackIds,});idx+=1;}
return cds;}
const ART_THEMES={"disc-neon":{bg1:"#12092e",bg2:"#ff4fa3",accent:"#58f6ff",ring:"#ffd166"},"disc-astral":{bg1:"#070b24",bg2:"#24478f",accent:"#9be7ff",ring:"#d4a5ff"},"neon-campus-fm":{bg1:"#0c1d3d",bg2:"#00b4d8",accent:"#ffe66d",ring:"#ff6b6b"},"astral-observatory-fm":{bg1:"#150e2e",bg2:"#5a32a3",accent:"#7efce0",ring:"#f8b4ff"},"deep-focus-radio":{bg1:"#0e241f",bg2:"#1b6b59",accent:"#a8ffcb",ring:"#70d6ff"},"christopia-all-stars":{bg1:"#291408",bg2:"#c95b12",accent:"#ffe169",ring:"#ff8fa3"},local:{bg1:"#2b2f36",bg2:"#6b7380",accent:"#d9e2ec",ring:"#9fb3c8"},};function renderDiscArtSvg(artKey){const theme=ART_THEMES[artKey]||ART_THEMES["disc-neon"];const isRadio=artKey in ART_THEMES&&artKey.includes("-");const isLocal=artKey==="local";return`
    <svg class="music-deck__art-svg" viewBox="0 0 64 64" aria-hidden="true">
      <defs>
        <linearGradient id="cd-${artKey}" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stop-color="${theme.bg1}" />
          <stop offset="100%" stop-color="${theme.bg2}" />
        </linearGradient>
      </defs>
      <rect x="0" y="0" width="64" height="64" fill="#101216" />
      <g class="music-deck__disc-spin">
        <circle cx="32" cy="32" r="28" fill="url(#cd-${artKey})" stroke="${theme.accent}" stroke-width="1.5" />
        <circle cx="32" cy="32" r="22" fill="none" stroke="${theme.ring}" stroke-width="0.9" stroke-dasharray="6 4" opacity="0.8" />
        ${isLocal?`<line x1="14" y1="22" x2="50" y2="22" stroke="#ffffff" stroke-width="1.5" opacity="0.6" />
               <line x1="16" y1="42" x2="48" y2="42" stroke="#ffffff" stroke-width="1.5" opacity="0.45" />`:isRadio&&!artKey.startsWith("disc-")?`<path d="M18 38 Q32 22 46 38" fill="none" stroke="${theme.accent}" stroke-width="2" />
                 <path d="M23 42 Q32 30 41 42" fill="none" stroke="${theme.ring}" stroke-width="1.8" />
                 <circle cx="32" cy="18" r="3" fill="${theme.accent}" />`:`<polygon points="32,10 38,26 54,32 38,38 32,54 26,38 10,32 26,26" fill="none" stroke="${theme.accent}" stroke-width="1.3" opacity="0.85" />`}
        <circle cx="32" cy="32" r="9" fill="#d4d0c8" stroke="#111111" stroke-width="1" />
        <circle cx="32" cy="32" r="4" fill="#101216" />
      </g>
    </svg>
  `.trim();}
function getTrackById(id){return tracks.find((t)=>t.id===id)||null;}
function mount({root,notify}={}){if(!root){throw new Error("music.mount requires a root element.");}
const sendNotice=(msg)=>{if(typeof notify==="function"&&msg){notify(String(msg));}};const virtualCds=getVirtualCds();const trackMap=new Map(tracks.map((t)=>[t.id,t]));let destroyed=false;let isSuspended=false;let playbackState="stopped";let currentSkinId="win98-classic";let activeLibraryTab="cds";let activeSourceType="cd";let activeSourceId=virtualCds[0]?.id||"";let queue=(virtualCds[0]?.trackIds||[]).map((id)=>trackMap.get(id)).filter(Boolean).map((t)=>({...t,isLocal:false,artKey:virtualCds[0]?.artKey||"disc-neon"}));let currentIndex=queue.length>0?0:-1;let volume=0.8;let isMuted=false;let isSeeking=false;let loadGeneration=0;let synthAbortController=null;let rafId=null;const objectUrls=new Set();const synthUrlCache=new Map();const uiAbortController=new AbortController();const{signal:uiSignal}=uiAbortController;const AudioElemCtor=globalThis.Audio||(()=>root.ownerDocument.createElement("audio"));const audioEl=new AudioElemCtor();audioEl.preload="metadata";let audioCtx=null;let sourceNode=null;let analyserNode=null;let gainNode=null;let freqData=null;const peakCaps=new Float32Array(16);const doc=root.ownerDocument||globalThis.document;const reducedMotionQuery=typeof globalThis.matchMedia==="function"?globalThis.matchMedia("(prefers-reduced-motion: reduce)"):null;function prefersReducedMotion(){const docSetting=doc?.documentElement?.dataset?.reducedMotion;if(docSetting==="true")return true;if(docSetting==="false")return false;return Boolean(reducedMotionQuery?.matches);}
root.innerHTML="";const deck=root.ownerDocument.createElement("section");deck.className="music-deck";deck.dataset.skin=currentSkinId;deck.dataset.state=playbackState;deck.setAttribute("aria-label","Christopia Hi-Fi Music Deck");deck.tabIndex=-1;deck.innerHTML=`
    <div class="music-deck__hardware">
      <div class="music-deck__badge-row">
        <span class="music-deck__brand">
          <span class="music-deck__led" aria-hidden="true"></span>
          <span>CHRISTOPIA HI-FI DECK 98</span>
        </span>
        <div class="music-deck__top-tools">
          <label class="music-deck__skin-label" for="music-skin-select">Skin:</label>
          <select id="music-skin-select" class="music-deck__select" data-role="skin" aria-label="Player skin">
            ${SKINS.map((s)=>`<option value="${s.id}">${s.label}</option>`).join("")}
          </select>
          <button type="button" class="music-deck__btn" data-action="open-local" aria-label="Open local audio files">
            Open Audio...
          </button>
          <input type="file" class="music-deck__file-input" data-role="file-input" accept="audio/*" multiple aria-label="Choose local audio files" />
        </div>
      </div>

      <div class="music-deck__display-bay">
        <div class="music-deck__art-frame" data-role="art"></div>
        <div class="music-deck__vfd" aria-live="polite">
          <div class="music-deck__vfd-top">
            <span class="music-deck__time" data-role="time">00:00 / 00:00</span>
            <span class="music-deck__status-pill" data-role="status">STOPPED</span>
          </div>
          <div class="music-deck__track-title" data-role="title">No track selected</div>
          <div class="music-deck__track-meta" data-role="meta">Select a Virtual CD, Radio Station, or Local Audio</div>
          <div class="music-deck__spectrum-wrap">
            <canvas class="music-deck__spectrum" data-role="spectrum" width="240" height="36" aria-label="Audio frequency spectrum"></canvas>
          </div>
        </div>
      </div>

      <div class="music-deck__seek-row">
        <input
          type="range"
          class="music-deck__range"
          data-role="seek"
          min="0"
          max="100"
          step="0.1"
          value="0"
          aria-label="Seek track position"
        />
      </div>

      <div class="music-deck__controls">
        <div class="music-deck__transport" role="group" aria-label="Playback controls">
          <button type="button" class="music-deck__btn" data-action="prev" aria-label="Previous track" title="Previous (P)">|&lt;&lt;</button>
          <button type="button" class="music-deck__btn music-deck__btn--primary" data-action="play-pause" aria-label="Play" title="Play / Pause (Space)">&#9654; Play</button>
          <button type="button" class="music-deck__btn" data-action="stop" aria-label="Stop" title="Stop (S)">&#9632;</button>
          <button type="button" class="music-deck__btn" data-action="next" aria-label="Next track" title="Next (N)">&gt;&gt;|</button>
        </div>

        <div class="music-deck__volume-group">
          <button type="button" class="music-deck__btn" data-action="mute" aria-pressed="false" aria-label="Mute audio" title="Mute (M)">Mute</button>
          <input
            type="range"
            class="music-deck__range"
            data-role="volume"
            min="0"
            max="100"
            step="1"
            value="80"
            aria-label="Volume"
          />
          <span class="music-deck__volume-pct" data-role="volume-pct">80%</span>
        </div>
      </div>
    </div>

    <div class="music-deck__library">
      <div class="music-deck__tabs" role="tablist" aria-label="Music sources">
        <button type="button" role="tab" class="music-deck__tab" data-tab="cds" aria-selected="true">Virtual CDs</button>
        <button type="button" role="tab" class="music-deck__tab" data-tab="stations" aria-selected="false">Radio Stations (4)</button>
        <button type="button" role="tab" class="music-deck__tab" data-tab="queue" aria-selected="false">Queue (<span data-role="queue-count">0</span>)</button>
      </div>
      <div class="music-deck__panel" data-role="panel" tabindex="0" aria-label="Source and queue list"></div>
    </div>
  `;root.appendChild(deck);const skinSelect=deck.querySelector('[data-role="skin"]');const fileInput=deck.querySelector('[data-role="file-input"]');const artFrame=deck.querySelector('[data-role="art"]');const timeEl=deck.querySelector('[data-role="time"]');const statusEl=deck.querySelector('[data-role="status"]');const titleEl=deck.querySelector('[data-role="title"]');const metaEl=deck.querySelector('[data-role="meta"]');const spectrumCanvas=deck.querySelector('[data-role="spectrum"]');const seekInput=deck.querySelector('[data-role="seek"]');const playPauseBtn=deck.querySelector('[data-action="play-pause"]');const stopBtn=deck.querySelector('[data-action="stop"]');const prevBtn=deck.querySelector('[data-action="prev"]');const nextBtn=deck.querySelector('[data-action="next"]');const muteBtn=deck.querySelector('[data-action="mute"]');const volumeInput=deck.querySelector('[data-role="volume"]');const volumePctEl=deck.querySelector('[data-role="volume-pct"]');const queueCountEl=deck.querySelector('[data-role="queue-count"]');const panelEl=deck.querySelector('[data-role="panel"]');const tabBtns=Array.from(deck.querySelectorAll("[data-tab]"));function currentTrack(){if(currentIndex<0||currentIndex>=queue.length)return null;return queue[currentIndex];}
function abortActiveSynthesis(){if(synthAbortController){synthAbortController.abort();synthAbortController=null;}}
function cancelSpectrumLoop(){if(rafId!==null&&typeof globalThis.cancelAnimationFrame==="function"){globalThis.cancelAnimationFrame(rafId);}
rafId=null;}
function applyAudioGain(){const effectiveVol=isMuted?0:volume;if(gainNode){gainNode.gain.value=effectiveVol;}else{audioEl.volume=effectiveVol;}
audioEl.muted=isMuted;}
async function ensureAudioGraphOnGesture(){if(destroyed||isSuspended)return false;const AudioCtx=globalThis.AudioContext||globalThis.webkitAudioContext;if(!AudioCtx){applyAudioGain();return true;}
if(!audioCtx){audioCtx=new AudioCtx();if(typeof audioCtx.createMediaElementSource==="function"){sourceNode=audioCtx.createMediaElementSource(audioEl);analyserNode=audioCtx.createAnalyser();analyserNode.fftSize=64;analyserNode.smoothingTimeConstant=0.78;gainNode=audioCtx.createGain();sourceNode.connect(analyserNode);analyserNode.connect(gainNode);gainNode.connect(audioCtx.destination);freqData=new Uint8Array(analyserNode.frequencyBinCount);}}
applyAudioGain();if(audioCtx.state==="suspended"&&typeof audioCtx.resume==="function"){await audioCtx.resume();}
return true;}
function drawSpectrumFrame(forceClear=false){const ctx=spectrumCanvas?.getContext?.("2d");if(!ctx)return;const w=spectrumCanvas.width||240;const h=spectrumCanvas.height||36;const skin=SKIN_MAP.get(currentSkinId)||SKINS[0];ctx.clearRect(0,0,w,h);const bars=16;const gap=3;const barW=Math.max(4,Math.floor((w-gap*(bars-1))/bars));const offsetX=Math.floor((w-(barW*bars+gap*(bars-1)))/2);if(!forceClear&&analyserNode&&freqData&&playbackState==="playing"){analyserNode.getByteFrequencyData(freqData);}
for(let i=0;i<bars;i++){let level=0;if(!forceClear&&playbackState==="playing"&&freqData&&freqData.length>0){const binIndex=Math.min(freqData.length-1,Math.floor((i*freqData.length)/bars));level=freqData[binIndex]/255;}
if(level>=peakCaps[i]){peakCaps[i]=level;}else{peakCaps[i]=Math.max(0,peakCaps[i]-0.035);}
const barH=Math.max(2,Math.round(level*(h-6)));const x=offsetX+i*(barW+gap);const y=h-barH;ctx.fillStyle=level>0.72?skin.vfdAmber:skin.vfdFg;ctx.fillRect(x,y,barW,barH);if(peakCaps[i]>0.05&&!forceClear){const peakY=Math.max(1,h-Math.round(peakCaps[i]*(h-6))-2);ctx.fillStyle=skin.vfdPeak;ctx.fillRect(x,peakY,barW,2);}}}
function startSpectrumLoop(){cancelSpectrumLoop();if(destroyed||isSuspended||playbackState!=="playing"||prefersReducedMotion()){if(prefersReducedMotion()){peakCaps.fill(0);}
drawSpectrumFrame(playbackState!=="playing"||prefersReducedMotion());return;}
const tick=()=>{if(destroyed||isSuspended||playbackState!=="playing"||prefersReducedMotion()){rafId=null;if(!destroyed&&prefersReducedMotion()){peakCaps.fill(0);drawSpectrumFrame(true);}
return;}
drawSpectrumFrame(false);if(typeof globalThis.requestAnimationFrame==="function"){rafId=globalThis.requestAnimationFrame(tick);}};if(typeof globalThis.requestAnimationFrame==="function"){rafId=globalThis.requestAnimationFrame(tick);}else{drawSpectrumFrame(false);}}
function syncReducedMotion(){if(destroyed)return;if(prefersReducedMotion()){cancelSpectrumLoop();peakCaps.fill(0);drawSpectrumFrame(true);}else if(!isSuspended&&playbackState==="playing"&&rafId===null){startSpectrumLoop();}}
function updateTimeDisplay(){const track=currentTrack();const cur=Number.isFinite(audioEl.currentTime)?audioEl.currentTime:0;const dur=Number.isFinite(audioEl.duration)&&audioEl.duration>0?audioEl.duration:track?.duration||0;timeEl.textContent=`${formatTime(cur)} / ${formatTime(dur)}`;if(!isSeeking){seekInput.max=dur>0?String(dur):"100";seekInput.value=dur>0?String(Math.min(cur,dur)):"0";seekInput.disabled=!track||dur<=0||playbackState==="loading";}}
function updateTransportUi(){const track=currentTrack();deck.dataset.state=playbackState;const labels={stopped:"STOPPED",loading:"SYNTHESIZING",playing:"PLAYING",paused:"PAUSED",};statusEl.textContent=labels[playbackState]||"STOPPED";if(playbackState==="playing"){playPauseBtn.innerHTML="&#10074;&#10074; Pause";playPauseBtn.setAttribute("aria-label","Pause");}else{playPauseBtn.innerHTML="&#9654; Play";playPauseBtn.setAttribute("aria-label","Play");}
const hasQueue=queue.length>0;playPauseBtn.disabled=!hasQueue;stopBtn.disabled=!hasQueue||(playbackState==="stopped"&&audioEl.currentTime===0);prevBtn.disabled=queue.length<=1;nextBtn.disabled=queue.length<=1;if(track){titleEl.textContent=track.title;metaEl.textContent=`${track.artist} — ${track.album} (${track.genre})`;artFrame.innerHTML=renderDiscArtSvg(track.artKey||"disc-neon");}else{titleEl.textContent="No track selected";metaEl.textContent="Select a Virtual CD, Radio Station, or Local Audio";artFrame.innerHTML=renderDiscArtSvg("disc-neon");}
muteBtn.setAttribute("aria-pressed",String(isMuted));muteBtn.textContent=isMuted?"Unmute":"Mute";const pct=Math.round(volume*100);volumeInput.value=String(pct);volumePctEl.textContent=`${isMuted?0:pct}%`;queueCountEl.textContent=String(queue.length);updateTimeDisplay();}
function escapeHtml(text){return String(text??"").replace(/[&<>"']/g,(ch)=>{switch(ch){case"&":return"&amp;";case"<":return"&lt;";case">":return"&gt;";case'"':return"&quot;";case"'":return"&#39;";default:return ch;}});}
function renderPanel(){for(const btn of tabBtns){const selected=btn.dataset.tab===activeLibraryTab;btn.setAttribute("aria-selected",String(selected));}
if(activeLibraryTab==="cds"){panelEl.innerHTML=`
        <div class="music-deck__source-grid">
          ${virtualCds.map((cd)=>{const isCurrent=activeSourceType==="cd"&&activeSourceId===cd.id;return`
                <button type="button" class="music-deck__source-card" data-select-cd="${escapeHtml(cd.id)}" aria-current="${isCurrent}">
                  <span class="music-deck__source-thumb">${renderDiscArtSvg(cd.artKey)}</span>
                  <span class="music-deck__source-info">
                    <span class="music-deck__source-name">${escapeHtml(cd.name)}</span>
                    <span class="music-deck__source-sub">${cd.trackIds.length} tracks • Virtual CD</span>
                  </span>
                </button>
              `;}).join("")}
        </div>
      `;return;}
if(activeLibraryTab==="stations"){panelEl.innerHTML=`
        <div class="music-deck__source-grid">
          ${stations.map((st)=>{const isCurrent=activeSourceType==="station"&&activeSourceId===st.id;return`
                <button type="button" class="music-deck__source-card" data-select-station="${escapeHtml(st.id)}" aria-current="${isCurrent}">
                  <span class="music-deck__source-thumb">${renderDiscArtSvg(st.id)}</span>
                  <span class="music-deck__source-info">
                    <span class="music-deck__source-name">${escapeHtml(st.name)}</span>
                    <span class="music-deck__source-sub">${st.trackIds.length} tracks • Offline Radio</span>
                  </span>
                </button>
              `;}).join("")}
        </div>
      `;return;}
if(queue.length===0){panelEl.innerHTML=`<div class="music-deck__empty">Queue is empty. Pick a Virtual CD, Radio Station, or Open Audio.</div>`;return;}
panelEl.innerHTML=`
      <ol class="music-deck__queue-list">
        ${queue.map((item,idx)=>`
          <li class="music-deck__queue-item" data-active="${idx===currentIndex}">
            <button type="button" class="music-deck__queue-btn" data-queue-index="${idx}">
              <span class="music-deck__queue-name">${idx+1}. ${escapeHtml(item.title)}</span>
              <span class="music-deck__queue-dur">${item.duration>0?formatTime(item.duration):"LOCAL"}</span>
            </button>
            ${item.isLocal?`<button type="button" class="music-deck__queue-remove" data-remove-index="${idx}" aria-label="Remove ${escapeHtml(item.title)}">&times;</button>`:""}
          </li>
        `,).join("")}
      </ol>
    `;}
async function loadAndPlayIndex(index,{autoplay=true}={}){if(destroyed||index<0||index>=queue.length)return;currentIndex=index;const track=queue[index];loadGeneration+=1;const gen=loadGeneration;abortActiveSynthesis();cancelSpectrumLoop();audioEl.pause();if(autoplay){await ensureAudioGraphOnGesture();if(destroyed||isSuspended||gen!==loadGeneration)return;}
if(track.isLocal&&track.srcUrl){audioEl.src=track.srcUrl;audioEl.currentTime=0;if(autoplay){try{await audioEl.play();if(destroyed||isSuspended||gen!==loadGeneration){audioEl.pause();return;}
playbackState="playing";startSpectrumLoop();}catch{playbackState="paused";sendNotice("Press Play to start local audio.");}}else{playbackState="stopped";}
updateTransportUi();renderPanel();return;}
let url=synthUrlCache.get(track.id);if(!url){playbackState="loading";updateTransportUi();renderPanel();const controller=new AbortController();synthAbortController=controller;try{const blob=await synthesize(track.id,controller.signal);if(destroyed||isSuspended||gen!==loadGeneration||controller.signal.aborted){return;}
url=URL.createObjectURL(blob);objectUrls.add(url);synthUrlCache.set(track.id,url);}catch(err){if(err?.name==="AbortError"||destroyed||gen!==loadGeneration){return;}
playbackState="stopped";updateTransportUi();sendNotice(`Could not synthesize "${track.title}".`);return;}finally{if(synthAbortController===controller){synthAbortController=null;}}}
if(destroyed||isSuspended||gen!==loadGeneration)return;audioEl.src=url;audioEl.currentTime=0;if(autoplay){try{await audioEl.play();if(destroyed||isSuspended||gen!==loadGeneration){audioEl.pause();return;}
playbackState="playing";startSpectrumLoop();}catch{playbackState="paused";sendNotice("Audio playback requires a user gesture.");}}else{playbackState="stopped";}
updateTransportUi();renderPanel();}
async function togglePlayPause(){if(destroyed||isSuspended||queue.length===0)return;await ensureAudioGraphOnGesture();if(playbackState==="playing"){audioEl.pause();playbackState="paused";cancelSpectrumLoop();drawSpectrumFrame(true);updateTransportUi();return;}
if(playbackState==="paused"&&audioEl.src){try{await audioEl.play();if(!destroyed&&!isSuspended){playbackState="playing";startSpectrumLoop();updateTransportUi();}}catch{sendNotice("Audio playback was blocked by the browser.");}
return;}
const idx=currentIndex>=0?currentIndex:0;await loadAndPlayIndex(idx,{autoplay:true});}
function stopPlayback(){if(destroyed)return;loadGeneration+=1;abortActiveSynthesis();cancelSpectrumLoop();audioEl.pause();if(audioEl.src){audioEl.currentTime=0;}
playbackState="stopped";drawSpectrumFrame(true);updateTransportUi();}
async function nextTrack(autoplay=true){if(destroyed||queue.length===0)return;const nextIdx=(currentIndex+1)%queue.length;await loadAndPlayIndex(nextIdx,{autoplay});}
async function prevTrack(autoplay=true){if(destroyed||queue.length===0)return;if(audioEl.currentTime>3){audioEl.currentTime=0;updateTimeDisplay();return;}
const prevIdx=(currentIndex-1+queue.length)%queue.length;await loadAndPlayIndex(prevIdx,{autoplay});}
function selectVirtualCd(cdId,autoplay=true){const cd=virtualCds.find((c)=>c.id===cdId);if(!cd)return;activeSourceType="cd";activeSourceId=cd.id;queue=cd.trackIds.map((id)=>getTrackById(id)).filter(Boolean).map((t)=>({...t,isLocal:false,artKey:cd.artKey}));currentIndex=queue.length>0?0:-1;sendNotice(`Loaded ${cd.name}`);loadAndPlayIndex(0,{autoplay});}
function selectStation(stationId,autoplay=true){const st=stations.find((s)=>s.id===stationId);if(!st)return;activeSourceType="station";activeSourceId=st.id;queue=st.trackIds.map((id)=>getTrackById(id)).filter(Boolean).map((t)=>({...t,isLocal:false,artKey:st.id}));currentIndex=queue.length>0?0:-1;sendNotice(`Tuned to ${st.name}`);loadAndPlayIndex(0,{autoplay});}
function addLocalFiles(fileList){const files=Array.from(fileList||[]).filter((f)=>f&&f.size>=0);if(files.length===0)return;const added=files.map((file,i)=>{const url=URL.createObjectURL(file);objectUrls.add(url);const cleanName=String(file.name||`Local Track ${i+1}`).replace(/\.[^.]+$/,"");return{id:`local-${Date.now()}-${i}-${Math.random().toString(36).slice(2,7)}`,title:cleanName,artist:"Local Audio",album:"User Disc",genre:file.type||"Audio",duration:0,srcUrl:url,isLocal:true,artKey:"local",};});const firstNewIdx=queue.length;queue=[...queue,...added];activeSourceType="local";activeLibraryTab="queue";if(currentIndex<0)currentIndex=firstNewIdx;sendNotice(`Added ${added.length} local audio file${added.length>1?"s":""} to queue.`);renderPanel();loadAndPlayIndex(firstNewIdx,{autoplay:true});}
skinSelect.addEventListener("change",()=>{currentSkinId=skinSelect.value;deck.dataset.skin=currentSkinId;drawSpectrumFrame(playbackState!=="playing");},{signal:uiSignal},);deck.addEventListener("click",(e)=>{const actionBtn=e.target.closest("[data-action]");if(actionBtn){const action=actionBtn.dataset.action;if(action==="play-pause")togglePlayPause();else if(action==="stop")stopPlayback();else if(action==="next")nextTrack(true);else if(action==="prev")prevTrack(true);else if(action==="mute"){isMuted=!isMuted;applyAudioGain();updateTransportUi();}else if(action==="open-local"){fileInput.click();}
return;}
const tabBtn=e.target.closest("[data-tab]");if(tabBtn){activeLibraryTab=tabBtn.dataset.tab;renderPanel();return;}
const cdBtn=e.target.closest("[data-select-cd]");if(cdBtn){selectVirtualCd(cdBtn.dataset.selectCd,true);return;}
const stBtn=e.target.closest("[data-select-station]");if(stBtn){selectStation(stBtn.dataset.selectStation,true);return;}
const qBtn=e.target.closest("[data-queue-index]");if(qBtn){const idx=Number(qBtn.dataset.queueIndex);if(Number.isInteger(idx))loadAndPlayIndex(idx,{autoplay:true});return;}
const remBtn=e.target.closest("[data-remove-index]");if(remBtn){const idx=Number(remBtn.dataset.removeIndex);const removed=queue[idx];if(!removed||!removed.isLocal)return;if(idx===currentIndex)stopPlayback();if(removed.srcUrl&&objectUrls.has(removed.srcUrl)){URL.revokeObjectURL(removed.srcUrl);objectUrls.delete(removed.srcUrl);}
queue.splice(idx,1);if(currentIndex>idx)currentIndex-=1;if(currentIndex>=queue.length)currentIndex=queue.length-1;updateTransportUi();renderPanel();}},{signal:uiSignal},);fileInput.addEventListener("change",()=>{addLocalFiles(fileInput.files);fileInput.value="";},{signal:uiSignal},);volumeInput.addEventListener("input",()=>{volume=Math.max(0,Math.min(1,Number(volumeInput.value)/100));if(volume>0&&isMuted)isMuted=false;applyAudioGain();updateTransportUi();},{signal:uiSignal},);seekInput.addEventListener("pointerdown",()=>{isSeeking=true;},{signal:uiSignal},);seekInput.addEventListener("input",()=>{isSeeking=true;const target=Number(seekInput.value);if(Number.isFinite(target)){const track=currentTrack();const dur=Number.isFinite(audioEl.duration)?audioEl.duration:track?.duration||0;timeEl.textContent=`${formatTime(target)} / ${formatTime(dur)}`;}},{signal:uiSignal},);seekInput.addEventListener("change",()=>{isSeeking=false;const target=Number(seekInput.value);if(Number.isFinite(target)&&audioEl.src){audioEl.currentTime=target;}
updateTimeDisplay();},{signal:uiSignal},);deck.addEventListener("keydown",(e)=>{const tag=e.target?.tagName;if(tag==="INPUT"||tag==="SELECT"||tag==="TEXTAREA")return;if(e.key===" "||e.key.toLowerCase()==="k"){e.preventDefault();togglePlayPause();}else if(e.key.toLowerCase()==="s"){e.preventDefault();stopPlayback();}else if(e.key.toLowerCase()==="n"){e.preventDefault();nextTrack(true);}else if(e.key.toLowerCase()==="p"){e.preventDefault();prevTrack(true);}else if(e.key.toLowerCase()==="m"){e.preventDefault();isMuted=!isMuted;applyAudioGain();updateTransportUi();}},{signal:uiSignal},);audioEl.addEventListener("timeupdate",()=>{if(!destroyed)updateTimeDisplay();},{signal:uiSignal},);audioEl.addEventListener("loadedmetadata",()=>{if(destroyed)return;const track=currentTrack();if(track&&track.isLocal&&Number.isFinite(audioEl.duration)){track.duration=audioEl.duration;renderPanel();}
updateTimeDisplay();},{signal:uiSignal},);audioEl.addEventListener("ended",()=>{if(destroyed||isSuspended)return;nextTrack(true);},{signal:uiSignal},);let motionObserver=null;if(typeof globalThis.MutationObserver==="function"&&doc?.documentElement){motionObserver=new globalThis.MutationObserver(()=>{syncReducedMotion();});try{motionObserver.observe(doc.documentElement,{attributes:true,attributeFilter:["data-reduced-motion"],});}catch{motionObserver.disconnect();motionObserver=null;}}
const onMediaQueryChange=()=>{syncReducedMotion();};if(typeof reducedMotionQuery?.addEventListener==="function"){reducedMotionQuery.addEventListener("change",onMediaQueryChange,{signal:uiSignal});}else if(typeof reducedMotionQuery?.addListener==="function"){reducedMotionQuery.addListener(onMediaQueryChange);}
updateTransportUi();renderPanel();drawSpectrumFrame(true);return{suspend(){if(destroyed||isSuspended)return;isSuspended=true;loadGeneration+=1;abortActiveSynthesis();cancelSpectrumLoop();if(!audioEl.paused){audioEl.pause();}
if(playbackState==="playing"||playbackState==="loading"){playbackState="paused";}
if(audioCtx&&audioCtx.state==="running"&&typeof audioCtx.suspend==="function"){audioCtx.suspend().catch(()=>{});}
drawSpectrumFrame(true);updateTransportUi();},resume(){if(destroyed)return;isSuspended=false;updateTransportUi();renderPanel();},destroy(){if(destroyed)return;destroyed=true;isSuspended=true;loadGeneration+=1;abortActiveSynthesis();cancelSpectrumLoop();uiAbortController.abort();if(motionObserver){motionObserver.disconnect();motionObserver=null;}
if(typeof reducedMotionQuery?.removeEventListener==="function"){reducedMotionQuery.removeEventListener("change",onMediaQueryChange);}else if(typeof reducedMotionQuery?.removeListener==="function"){reducedMotionQuery.removeListener(onMediaQueryChange);}
audioEl.pause();audioEl.removeAttribute?.("src");if(typeof audioEl.load==="function"){audioEl.load();}
for(const url of objectUrls){URL.revokeObjectURL(url);}
objectUrls.clear();synthUrlCache.clear();try{sourceNode?.disconnect();analyserNode?.disconnect();gainNode?.disconnect();}catch{}
if(audioCtx&&typeof audioCtx.close==="function"){audioCtx.close().catch(()=>{});}
audioCtx=null;sourceNode=null;analyserNode=null;gainNode=null;freqData=null;root.innerHTML="";},};}
Object.defineProperties(__exp,{"SKINS":{enumerable:true,get:()=>SKINS},"formatTime":{enumerable:true,get:()=>formatTime},"getVirtualCds":{enumerable:true,get:()=>getVirtualCds},"mount":{enumerable:true,get:()=>mount}});});
const __cEntry=__cReq("apps/media/music.js");
export const SKINS=__cEntry.SKINS,formatTime=__cEntry.formatTime,getVirtualCds=__cEntry.getVirtualCds,mount=__cEntry.mount;
