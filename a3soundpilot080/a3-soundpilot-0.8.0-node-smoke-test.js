const fs = require('fs');
const vm = require('vm');
const assert = require('assert');
class Param {
  constructor(v=0){this.value=v;}
  setValueAtTime(v){this.value=v;}
  exponentialRampToValueAtTime(v){this.value=v;}
  setTargetAtTime(v,t,tc){this.value=v;}
  cancelScheduledValues(){}
}
class Node {
  constructor(){this.gain=new Param();this.frequency=new Param();this.type='sine';this.listeners={};this.connections=[];}
  connect(n){this.connections.push(n);}
  disconnect(){this.connections=[];}
  start(){this.started=true;}
  stop(){this.stopped=true;}
  addEventListener(n,fn){this.listeners[n]=fn;}
}
class FakeAudioContext {
  constructor(){this.currentTime=0;this.destination={};this.state='running';this.sampleRate=8000;}
  createGain(){return new Node();}
  createOscillator(){return new Node();}
  createBuffer(channels,length,rate){const data=new Float32Array(length);return {getChannelData(){return data;}};}
  createBufferSource(){return new Node();}
  resume(){return Promise.resolve();}
}
const window={AudioContext:FakeAudioContext,setTimeout,clearTimeout};
vm.runInNewContext(fs.readFileSync(__dirname+'/a3-soundpilot-audio.js','utf8'),{window,Date,Map,Set,Math,Number,Array,Object,String,Error});
(async()=>{
 const engine=window.A3SoundPilotAudio.create({dangerDuration:40});
 assert.equal(engine.version,'0.8.0');
 assert.throws(()=>engine.getVoiceHost(),/Start the Audio Engine/);
 await engine.start();
 const host=engine.getVoiceHost();
 assert.strictEqual(host,engine.getVoiceHost(),'Voice Host object is stable');
 assert.throws(()=>host.createVoice({id:'bad',channel:'master',definition:{kind:'oscillator',frequency:220}}),/channel/);
 assert.throws(()=>host.createVoice({id:'bad',channel:'music',definition:{kind:'oscillator',frequency:0}}),/frequency/);
 assert.throws(()=>host.createVoice({id:'bad',channel:'music',definition:{kind:'oscillator',frequency:220},gain:NaN}),/finite/);
 const music=host.createVoice({id:'forest-base',channel:'music',definition:{kind:'oscillator',waveform:'sine',frequency:110},gain:0.4});
 assert.equal(host.activeVoiceCount,1);
 assert.equal(music.getState().state,'created');
 music.setGain(0.35);
 assert.equal(music.start({fadeInMs:100}),true);
 assert.equal(music.start(),false,'start is idempotent');
 assert.equal(music.setGain(0.6,{fadeMs:100}),0.6);
 assert.throws(()=>host.createVoice({id:'forest-base',channel:'music',definition:{kind:'oscillator',frequency:220}}),/already exists/);
 const noise=host.createVoice({id:'forest-wind',channel:'environment',definition:{kind:'noise',seed:'forest-01'},gain:0.2});
 noise.start();
 assert.equal(noise.getState().kind,'noise');
 let ended=0; music.onEnded(()=>ended++);
 music.stop({fadeOutMs:100});
 assert.equal(music.getState().state,'stopping');
 music.dispose();
 assert.equal(music.getState().state,'disposed');
 assert.equal(host.activeVoiceCount,1,'disposed voice removed from registry');
 assert.equal(noise.stop(),true);
 assert.equal(host.activeVoiceCount,0);
 assert.equal(ended,1,'ended callback notified on disposal path');
 const fading=host.createVoice({id:'fade-cleanup',channel:'effects',definition:{kind:'oscillator',frequency:440},gain:0.1});
 fading.start();fading.stop({fadeOutMs:20});
 await new Promise(r=>setTimeout(r,90));
 assert.equal(fading.getState().state,'disposed','fade-stop releases voice after its bounded transition');
 assert.equal(host.activeVoiceCount,0);
 // Engine 0.7 context / overlay behavior remains intact.
 const states=[];const off=engine.onStateChange(s=>states.push(s));
 engine.setContext({location:'Mysterious Ruins',audioScene:'Mystery'});
 engine.handleEvent({type:'COMBAT_STARTED',payload:{}});
 engine.setContext({location:'Forest',audioScene:'Exploration'});
 assert.equal(engine.getState().baseContext.scene,'Exploration');
 assert.equal(engine.getState().scene,'Danger');
 await new Promise(r=>setTimeout(r,60));
 assert.deepEqual(engine.getState().overlays.map(x=>x.key),['combat']);
 engine.handleEvent({type:'COMBAT_ENDED',payload:{}});
 assert.equal(engine.getState().scene,'Exploration');
 off();
 console.log('PASS: Voice Host availability and stability, validation, channel routing handles, oscillator/noise creation, idempotent start, gain updates, duplicate-ID protection, fade-stop lifecycle and timed cleanup, disposal, state notifications, and 0.7.0 context/overlay restoration.');
})().catch(e=>{console.error(e);process.exit(1);});
