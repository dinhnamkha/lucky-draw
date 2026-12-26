/* DOM integration tests; no browser, network, real user data or visual assertions. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('../.test-runtime/node_modules/jsdom');
const { IDBFactory } = require('../.test-runtime/node_modules/fake-indexeddb');
const root = path.resolve(__dirname, '..');
const delay = () => new Promise(resolve => setTimeout(resolve, 25));
let checks = 0;
function pass(message) { checks++; console.log('PASS', message); }

async function boot() {
  const dom = new JSDOM(fs.readFileSync(path.join(root,'index.html'),'utf8'), {url:'https://condor-test.invalid/',runScripts:'outside-only',pretendToBeVisual:true});
  const w = dom.window;
  await new Promise(resolve => w.addEventListener('load', resolve, {once:true}));
  w.indexedDB = new IDBFactory(); w.structuredClone = structuredClone;
  // fake-indexeddb uses Node structuredClone, so media must be native Blobs.
  w.Blob = Blob;
  w.FileReader = class { readAsDataURL(blob) { blob.arrayBuffer().then(buffer => { this.result='data:'+blob.type+';base64,'+Buffer.from(buffer).toString('base64'); this.onload(); },()=>this.onerror()); } };
  w.TextEncoder = TextEncoder; w.TextDecoder = TextDecoder;
  w.URL.createObjectURL = () => 'blob:test'; w.URL.revokeObjectURL = () => {};
  w.requestAnimationFrame = () => 1; w.cancelAnimationFrame = () => {};
  w.HTMLCanvasElement.prototype.getContext = () => ({setTransform(){},clearRect(){}});
  w.HTMLMediaElement.prototype.play = () => Promise.resolve(); w.HTMLMediaElement.prototype.pause = () => {}; w.HTMLMediaElement.prototype.load = () => {};
  w.HTMLElement.prototype.animate = () => ({cancel(){}});
  // jsdom has no layout; provide only visibility for focus-management tests.
  w.HTMLElement.prototype.getClientRects = function () { return this.closest('.hidden') ? [] : [{width:100,height:30}]; };
  w.matchMedia = () => ({matches:false,addEventListener(){}});
  w.confirm = () => true;
  for (const script of w.document.querySelectorAll('script[src]')) w.eval(fs.readFileSync(path.join(root,script.getAttribute('src')),'utf8'));
  await w.AppState.ready;
  w.document.dispatchEvent(new w.Event('DOMContentLoaded'));
  await delay();
  w.document.body.classList.add('reduce-motion');
  w.document.getElementById('unlockAudioOverlay').classList.add('hidden');
  return dom;
}
async function main() {
  const dom = await boot(), w = dom.window, $ = id => w.document.getElementById(id), state = w.AppState;
  try {
    assert.match($('readinessStats').textContent,/Nhân viên/); pass('Checklist boots with empty data');
    await state.replaceEmployees([{id:'001',name:'Nguyễn An',department:'QA',isWinner:false},{id:'002',name:'Trần Bình',department:'HR',isWinner:false},{id:'003',name:'Lê Chi',department:'IT',isWinner:false}]);
    await state.addPrize({id:'p1',nameVN:'Giải đặc biệt',description:'Tivi 55 inch',quantity:1});
    await state.addPrize({id:'p2',nameVN:'Giải may mắn',description:'Quà lưu niệm',quantity:2});
    state.setCurrentPrize('p1'); w.setView('live');
    assert.equal($('prizePrevBtn').disabled,true); assert.equal($('prizeNextBtn').disabled,false); pass('Prize navigation respects boundaries');

    const commit = w.Storage.commitWinner;
    w.Storage.commitWinner = async () => { throw new Error('simulated disk error'); };
    await w.runDraw();
    const pendingId = state.pendingDraw.id, pendingEmployee = state.pendingDraw.employee.id;
    assert.equal(state.winners.length,0); assert.equal(w.isDrawing(),false);
    assert.ok(await w.Storage.get('settings','pendingDraw')); assert.ok($('retryDrawBtn'));
    assert.equal($('prizeNextBtn').disabled,true); state.setCurrentPrize('p2'); assert.equal(state.currentPrizeId,'p1');
    pass('Save failure keeps pending identity durable, unlocks retry and blocks prize changes');
    // Simulate state reload: init must restore the exact candidate, not choose again.
    state.pendingDraw=null; await state.init();
    assert.equal(state.pendingDraw.id,pendingId); assert.equal(state.pendingDraw.employee.id,pendingEmployee); pass('Reload restores the same pending draw');
    w.Storage.commitWinner = commit;
    await w.runDraw();
    assert.equal(state.winners.length,1); assert.equal(state.winners[0].id,pendingId); assert.equal(state.winners[0].employeeId,pendingEmployee);
    assert.equal(state.pendingDraw,null); assert.equal(await w.Storage.get('settings','pendingDraw'),undefined);
    assert.equal((await w.Storage.get('employees',pendingEmployee)).isWinner,true);
    assert.equal(w.Lottery.getEligibleEmployees(state.employees).length,2);
    assert.match($('drawStage').textContent,/Giải đặc biệt/); assert.match($('drawStage').textContent,/Đã lưu kết quả/);
    pass('Retry commits once before reveal and updates eligibility in memory and IndexedDB');
    const originalWinner = state.winners[0];
    await w.Storage.commitWinner({...originalWinner});
    assert.equal((await w.Storage.getAll('winners')).length,1); pass('Same draw ID is idempotent');
    await assert.rejects(w.Storage.commitWinner({...originalWinner,id:'duplicate',prizeId:'p2'}));
    assert.equal((await w.Storage.getAll('winners')).length,1); pass('Atomic winner commit rejects duplicate employee across prizes');
    await assert.rejects(w.Storage.atomic(['employees'], t => { t.objectStore('employees').clear(); throw new Error('rollback'); }));
    assert.equal((await w.Storage.getAll('employees')).length,3); pass('Transaction abort rolls back all mutations');

    // Modal cancellation must leave the yield button usable for a later attempt.
    const choose = w.Workflow.choose;
    w.Workflow.choose = async () => null; $('yieldPrizeBtn').click(); await delay();
    assert.equal(state.winners[0].status,'won');
    w.Workflow.choose = async () => 'yield'; $('yieldPrizeBtn').click(); await delay();
    assert.equal(state.winners[0].status,'yielded'); assert.equal(state.getPrizeRemaining(state.prizes[0]),1);
    assert.equal((await w.Storage.get('employees',pendingEmployee)).isWinner,true);
    pass('Yield works after cancel, reopens slot and keeps employee excluded');
    w.Workflow.choose = choose;
    await state.replaceEmployees(state.employees.map(e => ({...e,isWinner:false})));
    assert.equal(state.employees.find(e=>e.id===pendingEmployee).isWinner,true); pass('Reimport reconciles winner/yield history by employee ID');

    $('revealCloseBtn').click();
    w.AudioSystem.setBackgroundMusic(new w.Blob(['music'],{type:'audio/mpeg'}));
    w.AudioSystem.setVolume(.2); assert.equal(w.document.querySelector('audio:last-of-type') !== null,true);
    const music = [...w.document.querySelectorAll('body > audio')][0];
    assert.equal(music.volume,.2); w.AudioSystem.setVolume(0); assert.equal(music.volume,0);
    w.AudioSystem.setMuted(true); assert.equal(music.muted,true); pass('Uploaded music follows volume including zero and mute');

    const countBefore = state.winners.length;
    $('muteToggle').focus(); $('muteToggle').dispatchEvent(new w.KeyboardEvent('keydown',{code:'Enter',key:'Enter',bubbles:true})); await delay();
    assert.equal(state.winners.length,countBefore); assert.equal(w.isDrawing(),false); pass('Enter on focused control cannot trigger a draw');

    $('viewEmployeeListBtn').focus(); w.openEmployeeModal();
    assert.equal($('employeeListModal').getAttribute('aria-modal'),'true');
    $('employeeListModal').dispatchEvent(new w.KeyboardEvent('keydown',{key:'Escape',code:'Escape',bubbles:true}));
    assert.equal($('employeeListModal').classList.contains('hidden'),true); assert.equal(w.document.activeElement.id,'viewEmployeeListBtn'); pass('Modal Escape closes and returns focus');

    let rows,filename;
    w.XLSXLite.downloadWorkbook = (r,f) => { rows=r; filename=f; };
    w.ExportExcel.exportWinnersToExcel(state.winners,{p1:{description:'Changed description'}});
    assert.equal(rows[0][3],'Chi tiết giải'); assert.equal(rows[1][3],'Tivi 55 inch'); assert.match(filename,/\.xlsx$/); assert.ok(!filename.includes('Lucky_Draw_Result_2027'));
    pass('Export preserves prize snapshot and uses event/date filename');

    // Real XLSX parser used for import preview; cancel must perform no mutation.
    const originalImport = w.ExcelImport.importEmployeesFromFile;
    w.ExcelImport.importEmployeesFromFile = async () => ({employees:[{id:'999',name:'Test preview',department:'QA',isWinner:false}],errors:[],warnings:[]});
    w.Workflow.choose=async options=>{assert.equal(options.choices.length,3); assert.equal(options.rows[0][0],'999'); return null;};
    Object.defineProperty($('adminImportInput'),'files',{configurable:true,value:[{name:'test.xlsx'}]});
    $('adminImportInput').dispatchEvent(new w.Event('change')); await delay();
    assert.equal(state.employees.length,3); pass('Employee import previews rows with explicit three-way choice; cancel is inert');
    w.ExcelImport.importEmployeesFromFile=originalImport; w.Workflow.choose=choose;

    const bytes = [0,1,2,250,255];
    await w.Storage.put('media',{key:'logo',blob:new w.Blob([new Uint8Array(bytes)],{type:'image/png'})});
    await state.saveSettings({titleVN:'Sự kiện thử nghiệm'});
    const snapshot=await w.Storage.snapshot();
    const encoded=await w.EventBackup.encode(snapshot), decoded=w.EventBackup.decode(JSON.parse(JSON.stringify(encoded)));
    assert.equal(encoded.stores.media[0].base64,w.btoa(String.fromCharCode(...bytes))); assert.equal(decoded.media[0].blob.size,5);
    assert.equal(decoded.winners[0].prizeDescription,'Tivi 55 inch');
    await w.Storage.replaceSnapshot(decoded);
    assert.equal((await w.Storage.getAll('employees')).length,3); assert.equal((await w.Storage.get('media','logo')).blob.size,5);
    pass('Full backup round-trip preserves event, winner history and exact media bytes');
    const bad=JSON.parse(JSON.stringify(encoded)); bad.version=99;
    assert.throws(()=>w.EventBackup.decode(bad));
    bad.version=1; bad.stores.prizes[0].quantity=-1; assert.throws(()=>w.EventBackup.decode(bad));
    assert.equal((await w.Storage.getAll('employees')).length,3); pass('Malformed or unsupported backup rejected before any data mutation');

    // Hold a commit open to exercise controls while the actual draw lock is active.
    $('revealCloseBtn')?.click(); state.setCurrentPrize('p2');
    let release, saving;
    const reachedSaving = new Promise(resolve => { saving=resolve; });
    w.Storage.commitWinner = async winner => { saving(); await new Promise(resolve=>{release=resolve;}); return commit.call(w.Storage,winner); };
    const draw = w.runDraw(); await reachedSaving;
    assert.equal(w.isDrawing(),true); assert.equal($('prizePrevBtn').disabled,true);
    assert.equal($('drawButtonMain').textContent.includes('Đang lưu'),true);
    state.setCurrentPrize('p1'); assert.equal(state.currentPrizeId,'p2');
    await w.runDraw(); assert.equal(state.winners.length,1);
    release(); await draw; w.Storage.commitWinner=commit;
    assert.equal(state.winners.length,2); pass('Saving state synchronizes buttons and blocks concurrent draw/navigation');
    $('revealCloseBtn').click();
    await w.runDraw();
    assert.equal(state.winners.length,3); assert.equal(new Set(state.winners.map(w=>w.employeeId)).size,3);
    assert.equal($('drawButtonMain').disabled,true); assert.match($('drawButtonMain').textContent,/Đã trao đủ/);
    pass('Multiple draws fill quantity exactly with no repeat, including yielded employee exclusion');
    $('revealCloseBtn').click();
    w.setView('admin'); let checklistCalls=0;
    w.Workflow.choose=async()=>{checklistCalls++;return null;}; $('goLiveBtn').click(); await delay();
    assert.equal(checklistCalls,1); assert.equal(w.document.body.classList.contains('mode-admin'),true); pass('Start Live checklist cancellation stays in preparation view');
    w.Workflow.choose=choose;
    w.setView('live'); $('hideControlsBtn').click(); assert.equal(w.document.body.classList.contains('controls-hidden'),true);
    $('showControlsBtn').click(); assert.equal(w.document.body.classList.contains('controls-hidden'),false); pass('Presentation controls can be hidden and shown again');
    const labels=w.document.querySelectorAll('#wheelOpacitySlider[aria-label], #wheelZoomSlider[aria-label], #volumeSlider[aria-label]');
    assert.equal(labels.length,3); pass('Presentation sliders have accessible names');

    // Pre-event fixes: large media backups, conflicting draws, late yield, stray keys.
    const large=JSON.parse(JSON.stringify(encoded)); large.stores.media[0].base64='A'.repeat(8*1024*1024);
    assert.equal(w.EventBackup.decode(large).media[0].blob.size,6*1024*1024);
    for (const broken of ['AAA','AA=A','A===','AA*A']) { large.stores.media[0].base64=broken; assert.throws(()=>w.EventBackup.decode(large)); }
    pass('Backup accepts media above 3MB and still rejects malformed base64');

    const winnersBefore=state.winners.length, taken=state.employees.find(e=>e.isWinner);
    state.pendingDraw={id:'stale',employee:{...taken},prize:{...state.prizes[0]}};
    await w.Storage.put('settings',{key:'pendingDraw',value:state.pendingDraw});
    await w.runDraw(); assert.ok($('discardDrawBtn')); assert.equal($('retryDrawBtn'),null);
    $('discardDrawBtn').click(); await delay();
    assert.equal(state.pendingDraw,null); assert.equal(await w.Storage.get('settings','pendingDraw'),undefined); assert.equal(state.winners.length,winnersBefore);
    pass('A draw that can never be saved can be discarded without touching saved results');

    w.setView('admin'); const won=state.winners.find(x=>x.status==='won');
    w.Workflow.choose=async()=>'yield'; w.document.querySelector('[data-yield-id="'+won.id+'"]').click(); await delay(); w.Workflow.choose=choose;
    assert.equal(won.status,'yielded'); assert.equal(w.document.querySelector('[data-yield-id="'+won.id+'"]'),null);
    pass('A prize can be yielded from Admin results after the reveal was closed');

    await state.replaceEmployees(state.employees.concat({id:'004',name:'Phạm Dung',department:'QA',isWinner:false}));
    state.setCurrentPrize('p2'); w.setView('live'); await w.runDraw();
    const revealed=state.winners.length; assert.ok($('revealCloseBtn')); assert.equal(w.document.activeElement.className,'stage-reveal');
    for (const code of ['Space','Enter','Escape']) w.document.activeElement.dispatchEvent(new w.KeyboardEvent('keydown',{code,key:code,bubbles:true,cancelable:true}));
    await delay(); assert.ok($('revealCloseBtn')); assert.equal(state.winners.length,revealed); $('revealCloseBtn').click();
    pass('Stray keys right after the reveal neither hide the winner nor start a draw');

    await state.resetAllResults();
    assert.equal(state.winners.length,0); assert.ok(state.employees.every(e=>!e.isWinner)); pass('Reset results retains roster and clears eligibility flags');
    console.log('\n'+checks+' integration checks passed. Visual/browser/device QA remains separate.');
  } finally { dom.window.close(); }
}
main().catch(error=>{console.error(error);process.exitCode=1;});
