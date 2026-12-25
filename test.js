'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto');
const {spawnSync}=require('node:child_process');
const {main,releaseAsset,validateResult,unpack,logLines,summary}=require('./run');
const version='0.3.6';
const valid={schemaVersion:1,status:'pass',baseline:{flash:1,ram:1},current:{flash:2,ram:2},delta:{flash:1,ram:1},violations:[]};
test('stderr warnings do not override valid outcomes; errors and contradictions fail',()=>{
 for(const status of [0,2]) {
  const report={...valid,status:status===0?'pass':'budget_exceeded',violations:status===0?[]:[{memory:'ram',metric:'growth_bytes',actual:1,limit:0}]};
  assert.equal(validateResult({status,stdout:JSON.stringify(report),stderr:'Warning: ignored extra CA certificate'}).status,report.status);
 }
 for(const result of [{status:1,stdout:JSON.stringify(valid)},{status:2,stdout:JSON.stringify(valid)},{status:0,stdout:'invalid'},{status:0,stdout:JSON.stringify({...valid,schemaVersion:2})},{status:null,error:Error('timeout')}])assert.throws(()=>validateResult(result));
 assert.throws(()=>validateResult({status:null,error:Error('spawnSync node ENOBUFS'),stderr:'License notice'}),/ENOBUFS License notice/);
});
test('log and job summary name each exceeded budget with its actual value, limit and overage',()=>{
 const check=(memory,metric,actual,limit,region)=>({memory,...(region?{region}:{}),metric,actual,limit,basis:'region_extent'});
 const checks=[check('flash','usage_bytes',20148,65536),check('flash','growth_bytes',13468,65536),check('flash','growth_bytes',13468,4096,'FLASH')];
 const report={...valid,status:'budget_exceeded',violations:[{memory:'flash',region:'FLASH',metric:'growth_bytes',actual:13468,limit:4096}],budgetChecks:checks};
 assert.equal(validateResult({status:2,stdout:JSON.stringify(report)}).status,'budget_exceeded');
 const lines=logLines(report),text=summary(report);
 assert.equal(lines.length,3);
 assert.equal(lines[0],'FW Mem Guard: EXCEEDED Flash growth, region FLASH: actual 13,468 B, limit 4,096 B, over by 9,372 B');
 assert.equal(lines[1],'FW Mem Guard: OK Flash total, all regions: actual 20,148 B, limit 65,536 B');
 assert.ok(text.includes('| Flash growth | `FLASH` | 13,468 B | 4,096 B | **Exceeded by 9,372 B** |'));
 const pass={...valid,budgetChecks:[check('flash','growth_bytes',32,4096,'FLASH'),check('ram','growth_bytes',4096,4096)]};
 assert.ok(summary(pass).includes('| Flash growth | `FLASH` | 32 B | 4,096 B | OK |'));
 assert.ok(summary(pass).includes('| RAM growth | All | 4,096 B | 4,096 B | OK |'),'equality with a limit passes');
 assert.ok(!logLines(pass).join().includes('EXCEEDED'));
 // Older pinned CLI versions may report violations only.
 const older={...report,budgetChecks:undefined};
 assert.deepEqual(logLines(older),[lines[0]]);
 assert.ok(!summary(valid).includes('| Budget |'));
 for(const budgetChecks of [checks.slice(0,2),{},[null],[{...checks[2],actual:'13468'}],[{...checks[2],metric:'other'}],[{...checks[2],region:1}]])
  assert.throws(()=>validateResult({status:2,stdout:JSON.stringify({...report,budgetChecks})}),/budget check/);
});
test('region names cannot become Markdown or workflow commands',()=>{
 const region='##[error]|`<b>::set-output\n'+'x'.repeat(100);
 const report={...valid,status:'budget_exceeded',violations:[{memory:'ram',region,metric:'usage_bytes',actual:2,limit:1}]};
 const [line]=logLines(report),row=summary(report).split('\n').find(l=>l.startsWith('| RAM total'));
 assert.doesNotMatch(line,/##\[|::|\n|`|</);
 assert.equal(row.split('|').length,7);assert.equal(row.split('`').length,3);assert.doesNotMatch(row,/[<\[]/);
 assert.ok(line.length<200);
});
test('action.yml description stays below the 125 characters that GitHub Marketplace allows',()=>{
 const lines=fs.readFileSync(path.join(__dirname,'action.yml'),'utf8').split(/\r?\n/),found=lines.filter(l=>l.startsWith('description:'));
 assert.equal(found.length,1);
 const text=found[0].slice('description:'.length).trim(),next=lines[lines.indexOf(found[0])+1];
 assert.match(text,/^[A-Za-z]/,'keep the description a plain value on one line, so that this check can measure it');
 assert.match(next,/^\S/,'keep the description on one line');
 assert.ok([...text].length<125,`description has ${[...text].length} characters; the limit is below 125`);
});
test('unknown versions cannot execute; immutable pin selects a direct download URL',()=>{
 assert.throws(()=>releaseAsset('999.999.999',{}),/pinned/);
 for(const v of ['latest','../escape','0.3.6\n'])assert.throws(()=>releaseAsset(v,{}));
 const a=releaseAsset(version,{[version]:{'linux-x64':{sha256:'a'.repeat(64)}}});
 assert.equal(a.browser_download_url,`https://github.com/itainover-create/fw-mem-guard/releases/download/v${version}/${a.name}`);
});
test('offline and online archives share pin validation; warning-only never masks errors',{skip:process.platform!=='linux'||process.arch!=='x64'},async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'fwmg-action-v2-')),env={...process.env},fetch=global.fetch,log=console.log;
 const annotations=[];console.log=(...args)=>annotations.push(args.join(' '));
 try {
  const root=path.join(dir,`fw-mem-guard-${version}-linux-x64`);fs.mkdirSync(path.join(root,'src'),{recursive:true});
  fs.writeFileSync(path.join(root,'src/cli.js'),`const fs=require('fs');const r=JSON.parse(fs.readFileSync(process.argv[3]));console.error('Warning: optional certificate unavailable');if(r.error){process.exitCode=1}else{console.log(JSON.stringify(r));process.exitCode=r.status==='pass'?0:2}`);
  const archive=path.join(dir,'original.tar.gz');assert.equal(spawnSync('tar',['-czf',archive,'-C',dir,path.basename(root)]).status,0);
  const bytes=fs.readFileSync(archive),registry={[version]:{'linux-x64':{sha256:crypto.createHash('sha256').update(bytes).digest('hex')}}};
  Object.assign(process.env,{GITHUB_WORKSPACE:dir,INPUT_PROJECT:'firmware.fwmg.json',INPUT_VERSION:version,'INPUT_CLI-ARCHIVE':archive,GITHUB_OUTPUT:path.join(dir,'outputs'),'INPUT_FAIL-ON-BUDGET-EXCEEDED':'true'});
  delete process.env.GITHUB_STEP_SUMMARY;
  let requests=0;global.fetch=async()=>{requests++;throw Error('Network forbidden');};
  let index=0;
  async function run(report,expected) {
   process.env.INPUT_REPORT=`report-${index++}.json`;fs.writeFileSync(path.join(dir,'firmware.fwmg.json'),JSON.stringify(report));fs.writeFileSync(process.env.GITHUB_OUTPUT,'');
   assert.equal(await main(registry),expected);
   return fs.readFileSync(process.env.GITHUB_OUTPUT,'utf8');
  }
  assert.match(await run(valid,0),/result=pass/);
  const exceeded={...valid,status:'budget_exceeded',violations:[{memory:'ram',metric:'growth_bytes',actual:1,limit:0}]};
  assert.match(await run(exceeded,2),/result=budget-exceeded/);
  const details='x'.repeat(5*1024*1024);
  for(const [report,code] of [[valid,0],[exceeded,2]]) {
   await run({...report,details},code);
   assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir,process.env.INPUT_REPORT),'utf8')),{...report,details},'large reports must stay complete');
  }
  assert.match(await run({...valid,details:'x'.repeat(16*1024*1024)},1),/result=error/);
  assert.equal(fs.existsSync(path.join(dir,process.env.INPUT_REPORT)),false,'an oversized report must not be saved');
  process.env['INPUT_FAIL-ON-BUDGET-EXCEEDED']='false';
  assert.equal(annotations.length,0,'enforced violations must not emit warning-only annotations');
  process.env.GITHUB_STEP_SUMMARY=path.join(dir,'summary');
  assert.match(await run(exceeded,0),/exit-code=2/);
  assert.equal(annotations.length,1);assert.match(annotations[0],/^::warning title=FW Mem Guard::/);
  assert.match(fs.readFileSync(process.env.GITHUB_STEP_SUMMARY,'utf8'),/warning-only mode is enabled/);
  assert.match(await run({error:true},1),/result=error/);
  assert.equal(annotations.length,1,'infrastructure errors must not emit budget warnings');
  assert.equal(fs.existsSync(path.join(dir,process.env.INPUT_REPORT)),false);
  process.env['INPUT_CLI-ARCHIVE']=path.join(dir,'missing');await run(valid,1);
  process.env['INPUT_CLI-ARCHIVE']=archive;fs.appendFileSync(archive,'tampered');await run(valid,1);
  assert.equal(requests,0);
  delete process.env['INPUT_CLI-ARCHIVE'];
  global.fetch=async url=>{requests++;assert.equal(url,releaseAsset(version,registry).browser_download_url);assert.ok(!url.includes('api.github.com'));return new Response(bytes);};
  await run(valid,0);assert.equal(requests,1);
  assert.equal(await main(registry),1,'existing report must not be overwritten');
  assert.equal(requests,1);
  const linkRoot=path.join(dir,'links');fs.mkdirSync(linkRoot);fs.symlinkSync('/tmp',path.join(root,'link'));
  assert.equal(spawnSync('tar',['-czf',archive,'-C',dir,path.basename(root)]).status,0);
  assert.throws(()=>unpack(archive,linkRoot,version),/Unsafe/);
 }finally {console.log=log;global.fetch=fetch;for(const k of Object.keys(process.env))if(!(k in env))delete process.env[k];Object.assign(process.env,env);fs.rmSync(dir,{recursive:true,force:true});}
});
