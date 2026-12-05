const fs=require('fs'),vm=require('vm'),assert=require('assert');
class Param{constructor(v=0){this.value=v;}setValueAtTime(v){this.value=v;}exponentialRampToValueAtTime(v){this.value=v;}setTargetAtTime(v){this.value=v;}cancelScheduledValues(){}}
class Node{constructor(){this.gain=new Param();this.frequency=new Param();this.type='sine';this.listeners={};}connect(){}disconnect(){}start(){}stop(){}addEventListener(n,f){this.listeners[n]=f;}}
class FakeAudioContext{constructor(){this.currentTime=0;this.destination={};this.state='running';this.sampleRate=8000;}createGain(){return new Node();}createOscillator(){return new Node();}createBuffer(c,l){const a=new Float32Array(l);return{getChannelData(){return a;}};}createBufferSource(){return new Node();}resume(){return Promise.resolve();}}
const window={AudioContext:FakeAudioContext,setTimeout,clearTimeout};
for(const f of ['a3-soundpilot-audio.js','a3-soundpilot-orchestrator.js'])vm.runInNewContext(fs.readFileSync(__dirname+'/'+f,'utf8'),{window,Date,Map,Set,Math,Number,Array,Object,String,Error,JSON});
(async()=>{const engine=window.A3SoundPilotAudio.create({dangerDuration:40});const orchestrator=window.A3SoundPilotOrchestrator.create({engine});await orchestrator.start();
let m=orchestrator.getMixState();assert.equal(m.priority,'none');assert(Math.abs(m.levels.music-.214)<1e-9);assert.equal(m.levels.effects,.3);
engine.setContext({location:'Mysterious Ruins',audioScene:'Mystery'});m=orchestrator.getMixState();assert.equal(m.baseScene,'Mystery');assert(Math.abs(m.levels.environment-.28)<1e-9);
orchestrator.handleEvent({type:'COMBAT_STARTED',payload:{}});m=orchestrator.getMixState();assert.equal(m.priority,'combat');assert(Math.abs(m.levels.music-(.07*1.07*.72))<1e-9);
orchestrator.handleEvent({type:'DANGER_DETECTED',payload:{}});m=orchestrator.getMixState();assert.equal(m.priority,'danger');assert(Math.abs(m.levels.effects-.3)<1e-9);
engine.setContext({location:'Forest',audioScene:'Exploration'});m=orchestrator.getMixState();assert.equal(m.baseScene,'Exploration');assert.equal(m.scene,'Danger');
await new Promise(r=>setTimeout(r,70));m=orchestrator.getMixState();assert.equal(m.priority,'combat');assert.deepEqual(m.overlays,['combat']);
orchestrator.handleEvent({type:'COMBAT_ENDED',payload:{}});m=orchestrator.getMixState();assert.equal(m.priority,'none');assert.equal(m.scene,'Exploration');assert(Math.abs(m.levels.music-.214)<1e-9);
assert.throws(()=>engine.setLevels({music:NaN}),/finite numbers/);orchestrator.dispose();console.log('PASS: unchanged 0.7.0 Orchestrator regression — startup mix, Mystery baseline, Combat ducking, Danger priority, base-context changes during overlays, Danger expiry, restoration, effects protection, and invalid-level validation.');})().catch(e=>{console.error(e);process.exit(1);});
