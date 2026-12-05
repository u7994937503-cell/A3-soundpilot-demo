const fs = require('fs');
const vm = require('vm');
const assert = require('assert');
const calls = [];
class Param {
  constructor(v=0){this.value=v;}
  setValueAtTime(v){this.value=v;}
  exponentialRampToValueAtTime(v){this.value=v;}
  setTargetAtTime(v,t,tc){this.value=v;calls.push(v);}
  cancelScheduledValues(){}
}
class Node {
  constructor(){this.gain=new Param();this.frequency=new Param();this.type='sine';}
  connect(){}
  start(){}
  stop(){}
}
class FakeAudioContext {
  constructor(){this.currentTime=0;this.destination={};this.state='running';}
  createGain(){return new Node();}
  createOscillator(){return new Node();}
  resume(){return Promise.resolve();}
}
const window={AudioContext:FakeAudioContext,setTimeout,clearTimeout};
vm.runInNewContext(fs.readFileSync(__dirname+'/a3-soundpilot-audio.js','utf8'),{window,Date,Map,Set,Math,Number,Array,Object,String,Error});
vm.runInNewContext(fs.readFileSync(__dirname+'/a3-soundpilot-orchestrator.js','utf8'),{window,Date,Map,Set,Math,Number,Array,Object,String,Error,JSON});
(async()=>{
 const engine=window.A3SoundPilotAudio.create({dangerDuration:40});
 const orchestrator=window.A3SoundPilotOrchestrator.create({engine});
 await orchestrator.start();
 let m=orchestrator.getMixState();
 assert.equal(m.priority,'none'); assert(Math.abs(m.levels.music-.214)<1e-9); assert.equal(m.levels.effects,.3);
 engine.setContext({location:'Mysterious Ruins',audioScene:'Mystery'});
 m=orchestrator.getMixState(); assert.equal(m.baseScene,'Mystery'); assert(Math.abs(m.levels.environment-.28)<1e-9);
 orchestrator.handleEvent({type:'COMBAT_STARTED',payload:{}});
 m=orchestrator.getMixState(); assert.equal(m.priority,'combat'); assert(Math.abs(m.levels.music-(.07*1.07*.72))<1e-9);
 orchestrator.handleEvent({type:'DANGER_DETECTED',payload:{}});
 m=orchestrator.getMixState(); assert.equal(m.priority,'danger'); assert(Math.abs(m.levels.effects-.3)<1e-9);
 engine.setContext({location:'Forest',audioScene:'Exploration'});
 m=orchestrator.getMixState(); assert.equal(m.baseScene,'Exploration'); assert.equal(m.scene,'Danger');
 await new Promise(r=>setTimeout(r,70));
 m=orchestrator.getMixState(); assert.equal(m.priority,'combat'); assert.deepEqual(m.overlays,['combat']);
 orchestrator.handleEvent({type:'COMBAT_ENDED',payload:{}});
 m=orchestrator.getMixState(); assert.equal(m.priority,'none'); assert.equal(m.scene,'Exploration'); assert(Math.abs(m.levels.music-.214)<1e-9);
 // Invalid levels are rejected rather than sending NaN to Web Audio.
 assert.throws(()=>engine.setLevels({music:NaN}),/finite numbers/);
 orchestrator.dispose();
 console.log('PASS: startup baseline, scene baseline, Combat ducking, Danger priority, base-context change during overlays, Danger expiry preserves Combat, restoration, effects protection, invalid-level validation.');
})().catch(e=>{console.error(e);process.exit(1);});
