const types={webm:'video/webm',png:'image/png',ttf:'font/ttf',js:'application/javascript',css:'text/css',html:'text/html; charset=utf-8'}
function json(value,status=200){
  return Response.json(value,{status,headers:{'Cache-Control':'no-store'}})
}
export default {
 async fetch(req,env){
  const url=new URL(req.url)
  const path=url.pathname
  if(path==='/api/scan' && req.headers.get('x-taskly-write')==='1'){
    if(req.method==='POST')return scan(env.DB)
    if(req.method==='PUT'){
      const input=await req.json()
      if(!['ITW','Hi Talents'].includes(input.source)||!Array.isArray(input.pages)||input.pages.length>4)return json({error:'Invalid board'},400)
      const board=boards.find(([name])=>name===input.source)
      const jobs=input.pages.flatMap(html=>extract(...board,html))
      await cacheBoard(env.DB,input.source,jobs)
      return json({source:input.source,count:jobs.length})
    }
  }
  if(path==='/api/tracker'){
    const db=env.DB
    if(req.method==='GET'){
      const row=await db.prepare('SELECT * FROM tracker WHERE id=1').first()
      return json(row?{version:row.version,...JSON.parse(row.payload)}:{version:0,...initial})
    }
    if(req.method!=='PUT'||!req.headers.get('content-type')?.startsWith('application/json')|| req.headers.get('x-taskly-write')!=='1')return json({error:'Invalid request'},403)
    const input=await req.json().catch(()=>null)
    if(!input || !Number.isInteger(input.version)||!Array.isArray(input.records)||!Array.isArray(input.templates)||typeof input.reviewed!=='string')return json({error:'Invalid data'},400)
    const {version,records,templates,reviewed}=input
    if(new Set(records.map(r=>r.id)).size!==records.length||records.some(r=>!r.id||!r.company||!Array.isArray(r.links)||r.links.some(l=>!/^https:\/\//.test(l[1])))||templates.some(t=>!Array.isArray(t)||typeof t[1]!=='string'))return json({error:'Invalid record'},400)
    const stored=await db.prepare('SELECT * FROM tracker WHERE id=1').first()
    if((stored?.version??0)!==version)return json({error:'Newer changes exist. Reload and merge your edits.'},409)
    const previous=stored?JSON.parse(stored.payload).records:initial.records
    const byId=new Map(previous.map(item=>[item.id,item]))
    const today=new Date().toLocaleDateString('sv-SE',{timeZone:'Europe/Warsaw'})
    for(const record of records){
      const old=byId.get(record.id)
      for(const field of ['drafts','contacts','readAlerts','applied','reply','interview','created']){
        if(old?.[field]!==undefined&&record[field]===undefined)record[field]=old[field]
      }
      record.history=old?.history||[]
      if(!old)record.created=today
      if(old?.status!==record.status){
        record.history.push({from:old?.status||'',to:record.status,at:new Date().toISOString()})
      }
    }
    const payload=JSON.stringify({records,templates,reviewed})
    const result=version===0?await db.prepare('INSERT OR IGNORE INTO tracker VALUES (1,1,?)').bind(payload).run():await db.prepare('UPDATE tracker SET payload=?,version=version+1 WHERE id=1 AND version=?').bind(payload,version).run()
    return result.meta.changes?json({version:version+1,records}):json({error:'Newer changes exist. Reload and merge your edits.'},409)
  }
  const name=path==='/'?'/index.html':path
  if(!Object.hasOwn(assets,name))return new Response('Not found',{status:404})
  const bytes=Uint8Array.from(atob(assets[name]),c=>c.charCodeAt(0))
  const headers={'Content-Type':types[name.split('.').pop()],'Cache-Control':'private, max-age=300','Accept-Ranges':'bytes'}
  const range=req.headers.get('range')?.match(/^bytes=(\d+)-(\d*)$/)
  if(range){
    const start=Number(range[1]),end=Math.min(Number(range[2]||bytes.length-1),bytes.length-1)
    if(start>end)return new Response(null,{status:416})
    headers['Content-Range']='bytes '+start+'-'+end+'/'+bytes.length
    return new Response(bytes.slice(start,end+1),{status:206,headers})
  }
  return new Response(bytes,{headers})
 }
}

const boards=[
 ['Hi Talents','https://hi-talents.com/internships'],
 ['ITW','https://besoins.itwplateforme.com/missions'],
 ['ITW','https://besoins.itwplateforme.com/missions?page=2'],
 ['ITW','https://besoins.itwplateforme.com/missions?page=3']
]
function plain(value=''){
 return value.replace(/<[^>]*>/g,' ').replace(/&amp;/g,'&').replace(/&#x27;|&#39;/g,"'").replace(/&quot;/g,'"').replace(/\s+/g,' ').trim()
}
function extract(source,url,html){
 const hi=source==='Hi Talents'
 const cards=hi?html.match(/<a [^>]*href="\/internships\/[^"]+"[^>]*>[\s\S]*?<\/a>/gi):html.match(/<article\b[^>]*>[\s\S]*?<\/article>/gi)
 if(!cards)throw Error('No readable cards')
 const matches=[]
 for(const card of cards){
  const path=card.match(/href="(\/(?:internships|b)\/[a-z0-9_-]+)"/i)?.[1]
  const role=plain(card.match(/<h[23]\b[^>]*>([\s\S]*?)<\/h[23]>/i)?.[1])
  const meta=plain(card.match(/<p\b[^>]*>([\s\S]*?)<\/p>/i)?.[1])
  if(!path||!role||(!hi&&!/\bstage\b|internship/i.test(meta+' '+role)))continue
  if(!/full[ -]?stack|devops|front[ -]?end|back[ -]?end|software|logiciel|react|angular|python|java\b|cloud|node\.?js|web\b|plateforme (intelligente|de gestion)|intelligence artificielle|AI ETL/i.test(role))continue
  const company=hi?meta.split('•')[0].trim():'ITW · Employer to verify'
  const city=hi?plain(card.match(/<span class="capitalize">([^<]+)/)?.[1]):meta.split('·')[1]?.trim()
  const details=plain(card)
  const duration=details.match(/\b\d(?:\s*[-à]\s*\d)? mois/i)?.[0]
  matches.push([company||source,role,city||'Location to verify',source,new URL(path,url).href,[duration,/Rémunéré/i.test(details)?'Paid listing':'',/Présentiel/i.test(details)?'On site':''].filter(Boolean).join(' · ')||'Software engineering keyword match. Review the full listing.'])
 }
 return matches
}
async function cacheBoard(db,source,jobs){
 const payload=JSON.stringify({jobs,checked:new Date().toISOString()})
 await db.prepare('INSERT OR REPLACE INTO tracker (id,version,payload) VALUES (?,1,?)').bind(source==='ITW'?2:3,payload).run()
}
async function scan(db){
 const result=await Promise.allSettled(boards.map(async([source,url])=>{
   const response=await fetch(url,{signal:AbortSignal.timeout(10000),redirect:'error'})
   if(!response.ok)throw Error('Board unavailable')
   return extract(source,url,await response.text())
 }))
 const failed=result.flatMap((r,i)=>r.status==='rejected'?[boards[i][0]]:[])
 const jobs=result.flatMap(r=>r.status==='fulfilled'?r.value:[])
 const cached=[]
 const unavailable=[]
 for(const source of ['Hi Talents','ITW']){
  if(!failed.includes(source)){
   await cacheBoard(db,source,jobs.filter(j=>j[3]===source))
   continue
  }
  const row=await db.prepare('SELECT payload FROM tracker WHERE id='+(source==='ITW'?2:3)).first()
  if(!row){unavailable.push(source);continue}
  const prior=JSON.parse(row.payload)
  cached.push(source+' ('+prior.checked.slice(0,10)+')')
  if(Date.now()-Date.parse(prior.checked)<7*86400000)jobs.push(...prior.jobs)
 }
 return json({jobs,failed:unavailable,cached})
}
