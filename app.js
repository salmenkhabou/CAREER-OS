const $=id=>document.getElementById(id)
const dialog=document.querySelector('dialog')
const video=document.querySelector('video')
const stages=['Research','Warm lead','Applied','Submitted','Blocked','Interview scheduled','Awaiting decision','Offer','Accepted','Rejected','Paused','Closed']
const fields={company:'Company or lead',role:'Role',city:'Location',source:'Source',description:'Job description or required skills',eligibility:'International eligibility',contact:'Contact',status:'Status',applied:'Application date',reply:'First human response',interview:'Interview date',last:'Last activity',due:'Follow-up date',timing:'Date type',next:'Next action',notes:'Confirmed details',verify:'Still to verify'}
let data,saveAction
function element(tag,value,cls){
 const node=document.createElement(tag)
 node.textContent=value
 if(cls)node.className=cls
 return node
}
function show(title){
 $('heading').textContent=title
 $('error').textContent=''
 $('fields').replaceChildren()
 $('save').hidden=true
 dialog.showModal()
}
function route(){
 const key=location.hash.slice(1)
 const buttons=[...document.querySelectorAll('[data-tab]')]
 $('alerts').hidden=key!=='alerts'
 const tab=key==='alerts'?'alerts':buttons.some(btn=>btn.dataset.tab===key)?key:key==='tracker'?'applications':'overview'
 for(const btn of buttons){
  const selected=btn.dataset.tab===tab
  btn.classList.toggle('active',selected)
  $(btn.dataset.tab).hidden=!selected
  if(selected)btn.scrollIntoView({block:'nearest',inline:'nearest'})
 }
 window.scrollTo(0,0)
}
$('addMore').onclick=()=>edit()
window.onhashchange=route
document.querySelectorAll('[data-tab]').forEach(btn=>btn.onclick=()=>{location.hash=btn.dataset.tab;route()})
$('close').onclick=()=>dialog.close()
function date(value){
 return value?new Date(value+'T12:00:00').toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric'}):'No date set'
}
function row(record){
 const button=element('button','','row')
 const name=element('span',record.company)
 name.append(element('em',[record.role,record.contact].filter(Boolean).join(' · ')))
 const follow=element('span',date(record.due)+(record.due?' · '+record.timing:''))
 follow.append(element('em',record.next))
 button.append(name,element('span',record.status,'pill'),follow)
 button.onclick=()=>edit(record)
 return button
}
function render(){
 if(!data)return
 drawFeed()
 const tracked=data.records.filter(r=>!isLead(r))
 const rows=tracked.filter(r=>(!$('filter').value||r.status===$('filter').value||($('filter').value==='Sent stages'&&sentStage(r)))&&Object.values(r).join(' ').toLowerCase().includes($('search').value.toLowerCase()))
 $('review').textContent=tracked.length+' opportunities · Last source review '+date(data.reviewed)+' · Warsaw time'
 $('rows').replaceChildren(...rows.map(row))
 if(!rows.length)$('rows').append(element('p','No matching opportunities.'))
 const queue=tracked.filter(r=>r.due&&!['Closed','Rejected','Paused','Accepted'].includes(r.status)).sort((a,b)=>a.due.localeCompare(b.due))
 drawWorkspace(tracked,queue)
 dashboard(tracked,queue)
 $('queue').replaceChildren(...queue.map(row))
 if(!queue.length)$('queue').append(element('p','No follow-ups scheduled.'))
 $('templates').replaceChildren(...data.templates.map(([name,body])=>{
   const card=element('article','')
   const area=element('textarea',body)
   area.setAttribute('aria-label',name)
   const copy=element('button','Copy message','blue')
   copy.onclick=async()=>{try{await navigator.clipboard.writeText(area.value);copy.textContent='Copied'}catch{area.select();copy.textContent='Select and copy'}}
   card.append(element('h3',name),area,copy)
   return card
 }))
}
async function persist(records){
 const current=data
 const response=await fetch('/api/tracker',{method:'PUT',headers:{'Content-Type':'application/json','X-Taskly-Write':'1'},body:JSON.stringify({...data,records})})
 const result=await response.json()
 if(!response.ok)throw Error(result.error||'Unable to save')
 if(data.version>result.version)return
 data={...current,records:result.records||records,version:result.version}
 render()
}
function edit(record){
 show(record?.company||'Add opportunity')
 if(record){$('fields').append(docButton(record),timeline(record))}
 const draft=record?{...record}:{id:crypto.randomUUID(),status:'Research',timing:'Proposed',links:[]}
 for(const [key,label] of Object.entries(fields)){
  const container=element('label',label)
  const options=key==='eligibility'?['Unknown','Confirmed','Ineligible']:key==='status'?(isLead(draft)?['Discover',...stages]:stages):key==='timing'?['Proposed','Reminder','Confirmed']:null
  const input=document.createElement(options?'select':['next','notes','verify','description'].includes(key)?'textarea':'input')
  if(options)for(const item of options)input.add(new Option(item,item))
  if(['last','due','applied','reply','interview'].includes(key))input.type='date'
  input.required=key==='company'
  input.value=draft[key]||(key==='eligibility'?'Unknown':'')
  input.name=key
  container.append(input)
  $('fields').append(container)
 }
 for(const [title,url] of draft.links){
  const link=element('a',title)
  link.href=url;link.target='_blank';link.rel='noopener'
  $('fields').append(link)
 }
 $('save').hidden=false
 saveAction=async form=>{
  Object.assign(draft,Object.fromEntries(new FormData(form)))
  if(!draft.company.trim())throw Error('Enter a company or contact.')
  await persist(record?data.records.map(r=>r.id===draft.id?draft:r):[...data.records,draft])
 }
}
document.querySelector('form').onsubmit=async e=>{
 e.preventDefault()
 if($('save').hidden)return
 $('save').disabled=true
 try{await saveAction(e.target);dialog.close()}catch(err){$('error').textContent=err.message}finally{$('save').disabled=false}
}
$('filter').add(new Option('All statuses',''))
for(const status of [...stages,'Sent stages'])$('filter').add(new Option(status,status))
$('filter').onchange=$('search').oninput=render
$('add').onclick=()=>edit()
$('export').onclick=()=>{
 const link=document.createElement('a')
 link.href=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}))
 link.download='CareerOS.json';link.click();setTimeout(()=>URL.revokeObjectURL(link.href),1000)
}
$('motion').onclick=()=>video.paused?video.play():video.pause()
video.onpause=()=>$('motion').textContent='Play animation'
video.onplay=()=>$('motion').textContent='Pause animation'
if(matchMedia('(prefers-reduced-motion: reduce)').matches){video.autoplay=false;video.pause();$('motion').textContent='Play animation'}
async function refresh(){
 if(dirty||dialog.open||document.hidden||document.activeElement?.tagName==='TEXTAREA')return
 try{
  const result=await fetch('/api/tracker',{cache:'no-store'})
  if(!result.ok)throw Error()
  const latest=await result.json()
  if(!dirty&&!dialog.open&&(!data||latest.version>data.version)){data=latest;render()}
 }catch{$('review').textContent='Could not refresh. Retrying shortly.'}
 $('add').disabled=$('export').disabled=!data
}
$('add').disabled=$('export').disabled=true


const isLead=r=>['Discover','Dismissed'].includes(r.status)
function normalize(value){
 return value.toLowerCase().normalize('NFD').replace(/[^a-z0-9]/g,'')
}
function addListings(records,jobs){
 const today=warsawDay()
 const fresh=[]
 for(const [company,role,city,source,url,notes] of jobs){
  if([...records,...fresh].some(r=>r.links.some(l=>l[1]===url)||normalize(r.company+r.role)===normalize(company+role)))continue
  fresh.push({id:crypto.randomUUID(),company,role,city,source,notes,found:today,links:[[source,url]],status:'Discover',last:'',contact:'',due:'',timing:'Proposed',next:'Check eligibility and application deadline.',verify:'Opening status, pay, February start, six-month duration and work authorization.'})
 }
 return fresh
}
function drawFeed(){
 const leads=data.records.filter(isLead)
 for(const [id,key,label] of [['board','source','All sources'],['city','city','All locations']]){
  const select=$(id), value=select.value
  const choices=[...new Set(leads.map(r=>r[key]).filter(Boolean))].sort()
  select.replaceChildren(new Option(label,''),...choices.map(x=>new Option(x,x)))
  if(choices.includes(value))select.value=value
 }
 const list=leads.filter(r=>r.status===($('hiddenJobs').checked?'Dismissed':'Discover')&&(!$('board').value||$('board').value===r.source)&&(!$('city').value||$('city').value===r.city)&&[r.company,r.role,r.notes].join(' ').toLowerCase().includes($('keywords').value.toLowerCase()))
 list.sort((a,b)=>($('sorting').value==='Best match'?score(b).total-score(a).total:0)||(b.found||'').localeCompare(a.found||''))
 $('matches').textContent=list.length+' matches'
 $('cards').replaceChildren(...list.map(r=>{
  const card=element('article','')
  const title=element('h3',r.role)
  const link=element('a','View listing ↗')
  link.href=r.links[0][1];link.target='_blank';link.rel='noopener noreferrer'
  const actions=element('div','','actions')
  actions.append(link)
  if(r.status==='Discover')actions.append(docButton(r))
  const buttons=r.status==='Dismissed'?[['Restore','Discover']]:[['Save to tracker','Research'],['Dismiss','Dismissed']]
  for(const [label,status] of buttons){
    const button=element('button',label,status==='Research'?'blue':'')
    button.onclick=async()=>{
      button.disabled=true
      try{
       await persist(data.records.map(item=>item.id===r.id?{...item,status}:item))
       $('scanInfo').textContent=r.company+' · '+(status==='Research'?'Saved under Applications as Research':status==='Discover'?'Restored':'Dismissed')
      }catch(err){$('scanInfo').textContent=err.message;button.disabled=false}
    }
    actions.append(button)
  }
  card.append(breakdown(r),element('span',r.source+' · '+r.city,'pill'),title,element('strong',r.company),element('p',r.notes),element('p','Check · '+r.verify,'verify'),element('small','Found '+date(r.found)),actions)
  return card
 }))
 if(!list.length)$('cards').append(element('p','No matches in this view. Try clearing filters or reviewing dismissed listings.'))
}
for(const id of ['keywords','board','city','hiddenJobs','sorting'])$(id).oninput=()=>{if(data)drawFeed()}
$('scan').onclick=async()=>{
 if(!data)return
 $('scan').disabled=true
 $('scanInfo').textContent='Checking public listings on ITW and Hi Talents…'
 try{
  const result=await fetch('/api/scan',{method:'POST',headers:{'X-Taskly-Write':'1'}})
  if(!result.ok)throw Error('Search unavailable. Your saved results are still here.')
  const {jobs,failed,cached}=await result.json()
  const fresh=addListings(data.records,jobs)
  if(fresh.length)await persist([...fresh,...data.records])
  $('scanInfo').textContent=fresh.length+' new listings added.'+(cached.length?' Live access limited. Last successful scans · '+cached.join(', ')+'. Only results under seven days old are imported.':'')+(failed.length?' Some pages unavailable on '+failed.join(', ')+'.':'')
 }catch(err){$('scanInfo').textContent=err.message}finally{$('scan').disabled=false}
}

const stack=['React','Angular','TypeScript','JavaScript','Node.js','NestJS','Next.js','Java','Spring','Python','Flask','.NET','SQL','PostgreSQL','Docker','Linux','Git','Nginx','CI/CD','MongoDB','Keycloak','Grafana']
function score(r){
 const text=[r.role,r.notes,r.description].join(' ')
 const skills=stack.filter(skill=>new RegExp('(?:^|[^a-z])'+skill.replaceAll('.','\\.')+'(?![a-z])','i').test(text))
 const dev=/e-learning|full[ -]?stack|engineer|développeur|devops|software|backend|frontend|web|logiciel|applied ai/i.test(text)
 const six=/(?:6|six)[ -]?(?:months?|mois)/i.test(text)
 const dateMatch=/15 (?:february|février) 2027|february 15,? 2027/i.test(text)
 const paid=/€|\bpaid\b|rémunéré/i.test(text)&&!/unpaid|non rémunéré/i.test(text)
 const city=/Paris|Berlin|Vienna|Wien|Luxembourg|Neuilly|[City]|Warsaw|Remote Europe/i.test(r.city||r.role)
 const eligibility=r.eligibility||'Unknown'
 const rows=[
 ['Technical skills',Math.min(30,(dev?10:0)+10*skills.length),30,skills.join(', ')||(dev?'Engineering role, stack unspecified':'Needs job details')],
 ['Experience',dev?(/fin d.études|final.year|intern|stage/i.test(text)?20:12):0,20,dev?'Software engineering and five internships':'Check role scope'],
 ['Eligibility',eligibility==='Confirmed'?20:0,20,eligibility],
 ['Dates',Number(six)*8+Number(dateMatch)*7,15,[six?'Six months possible':'Duration to verify',dateMatch?'target date mentioned':'check February start'].join(' · ')],
 ['Pay',paid?10:0,10,paid?'Compensation mentioned':'Unconfirmed or unpaid'],
 ['Location',city?5:0,5,r.city||'Check location']
 ]
 return {rows,skills,total:rows.reduce((sum,row)=>sum+row[1],0)}
}
function breakdown(r){
 const {rows,total}=score(r)
 const details=element('details','')
 details.append(element('summary',total+'/100 · Match details'))
 for(const [name,n,max,why] of rows)details.append(element('p',name+' · '+n+'/'+max+' — '+why))
 details.append(element('small','Keyword-based points. Unknowns earn zero. Verify dates and authorization before applying.'))
 if(r.insight)details.append(element('p',r.insight))
 return details
}
function sentStage(r){
 return !!r.applied||r.history?.some(step=>['Applied','Submitted'].includes(step.from))||['Submitted','Applied','Interview scheduled','Awaiting decision','Offer','Accepted','Rejected'].includes(r.status)
}
function dashboard(tracked,queue){
 const today=warsawDay()
 const ranked=data.records.filter(r=>r.status==='Discover'&&r.eligibility!=='Ineligible').sort((a,b)=>score(b).total-score(a).total)
 const due=queue.filter(r=>r.due<=today).length
 const sent=tracked.filter(sentStage).length
 $('brief').textContent=due?due+' follow-up'+(due===1?'':'s')+' due today or overdue.':queue.length?'Next follow-up · '+queue[0].company+' on '+date(queue[0].due):'No upcoming follow-ups.'
 const interviews=tracked.filter(r=>r.status==='Interview scheduled').length
 const stats=[['Tracked',tracked.length,'applications'],['Applications sent',sent,'applications'],['Scheduled interviews',interviews,'applications'],['Discoveries',ranked.length,'discover']]
 $('stats').replaceChildren(...stats.map(([label,count,page])=>{
  const button=element('button',label)
  button.prepend(element('strong',count))
  button.onclick=()=>{
   $('filter').value=label==='Scheduled interviews'?'Interview scheduled':label==='Applications sent'?'Sent stages':''
   $('search').value=''
   $('hiddenJobs').checked=false
   $('city').value=$('board').value=$('keywords').value=''
   render();location.hash=page
  }
  return button
 }))
 function tasks(id,items,match){
  const area=$(id)
  area.replaceChildren(...items.slice(0,3).map(r=>{
   const button=element('button','','task')
   const info=element('span',r.company)
   info.append(element('small',match?r.role:[r.timing,r.next].filter(Boolean).join(' · ')))
   button.append(element('b',match?score(r).total+'/100':date(r.due).slice(0,6),!match&&r.due<today?'late':''),info)
   button.onclick=()=>match?openStudio(r):edit(r)
   return button
  }))
  if(!items.length)area.append(element('p',match?'Explore listings in Discover.':'Set a follow-up date on an opportunity.'))
 }
 tasks('upcoming',queue,false)
 tasks('ranked',ranked,true)
 const target=$('target'),previous=target.value
 target.replaceChildren(...[...ranked,...tracked].map(r=>new Option(r.company+' · '+r.role,r.id)))
 if([...target.options].some(o=>o.value===previous))target.value=previous
 if(!dirty||previous!==target.value)loadDraft()
}

let dirty=false
const experience=[
 ['[Company A]','06–07/2026','Built [Learning platform] features with React, Node.js and PostgreSQL. Implemented access controls and deployed with Docker and GitLab CI/CD.','Développement d’[Learning platform] avec React, Node.js et PostgreSQL. Gestion des accès et déploiement avec Docker et GitLab CI/CD.'],
 ['[Company B]','06–08/2025','Developed ERP features using Angular and .NET.','Développement de fonctionnalités ERP avec Angular et .NET.'],
 ['[Company C]','02–05/2024','Built recruitment workflows with React, TypeScript, NestJS and MongoDB. Used Python and Flask for CV search.','Développement de parcours de recrutement avec React, TypeScript, NestJS et MongoDB. Recherche de CV avec Python et Flask.'],
 ['[Project D]','Freelance','Delivered a bilingual learning platform with Next.js, NestJS and PostgreSQL. Deployed five Docker containers behind Nginx.','Réalisation d’une plateforme bilingue avec Next.js, NestJS et PostgreSQL. Déploiement de cinq conteneurs Docker derrière Nginx.']
]
function generate(r,lang,kind){
 const fr=lang==='Français'
 const role=r.role?.split(' · ')[0]|| (fr?'stage en génie logiciel':'software engineering internship')
 const company=r.company
 const greeting=fr?'Madame, Monsieur,':'Dear hiring team,'
 const signature=fr?'Bien cordialement,':'Kind regards,'
 const contact='[Your name]\n[Email] · [Phone]'
 const skills=score(r).skills
 const text=[role,r.description,r.notes].join(' ')
 const focus=/Angular|\.NET|Spring/i.test(text)?1:/python|flask|AI Trainer|intelligence artificielle/i.test(text)?2:/e-learning|formation|cloud|devops|docker/i.test(text)?3:0
 const selected=experience[focus]
 const story=fr?[
  'Chez [Company A], j’ai travaillé sur [Learning platform], de l’interface React aux services Node.js et à la base PostgreSQL. J’ai également sécurisé les accès et participé au déploiement avec Docker et GitLab CI/CD.',
  'Chez [Company B], j’ai développé des fonctionnalités ERP en Angular et .NET. Cette expérience m’a appris à traduire les besoins métier en interfaces et traitements côté serveur.',
  'Chez [Company C], j’ai relié une application de recrutement en React et NestJS à un service Flask de recherche de CV. Pour classer les résultats, j’ai utilisé la pondération TF-IDF et la similarité cosinus.',
  'Pour [Project D], j’ai développé une plateforme bilingue avec Next.js, NestJS et PostgreSQL. J’ai aussi déployé cinq conteneurs Docker sur un VPS OVH avec Nginx et GitLab CI/CD.'
 ][focus]:[
  'At [Company A], I worked on [Learning platform] across the React interface, Node.js services and PostgreSQL database. I also implemented access controls and helped deploy the application with Docker and GitLab CI/CD.',
  'At [Company B], I built ERP features with Angular and .NET. I learned to translate business requirements into changes to both the interface and the underlying services.',
  'At [Company C], I connected a React and NestJS recruitment platform to a Python and Flask search service. I used TF-IDF and cosine similarity to rank CVs against a query.',
  'For [Project D], I built a bilingual learning platform using Next.js, NestJS and PostgreSQL. I deployed five Docker containers on an OVH server with Nginx and GitLab CI/CD.'
 ][focus]
 const availability=fr?'Je suis disponible pour six mois à partir du 15 février 2027. Mon établissement peut signer une convention de stage.':'I am available for six months from 15 February 2027. My university can sign an internship agreement.'
 const intro=fr?'Élève ingénieur en dernière année de génie logiciel à l’[University], actuellement en échange Erasmus+ à [City], je vous propose ma candidature pour le poste « '+role+' » chez '+company+'.':'I am a final-year software engineering student at [University], currently on an Erasmus+ exchange in [City]. I am applying for the '+role+' position at '+company+'.'
 const close=fr?'Seriez-vous disponible pour un court échange sur les missions et les priorités de votre équipe ?':'Would you be available for a short conversation about your team’s priorities for this role?'
 if(kind==='CV'){
  const ordered=[selected,...experience.filter(e=>e!==selected)]
  return ['[Your name]',role+' · '+company,contact.split('\n')[1]+' · [City]', '[GitHub] · [LinkedIn]','',fr?'PROFIL':'PROFILE',fr?'Élève ingénieur en génie logiciel, cinq stages et expérience freelance. Stage de six mois dès le 15 février 2027.':'Final-year software engineering student with five internships and freelance experience. Available for six months from 15 February 2027.','',fr?'COMPÉTENCES':'SKILLS',[...new Set([...skills,'TypeScript','React','Angular','Node.js','NestJS','Java / Spring Boot','Python','PostgreSQL','Docker','GitLab CI/CD'])].join(' · '),'',fr?'EXPÉRIENCES ET PROJETS':'EXPERIENCE AND PROJECTS',...ordered.map(e=>e[0]+' · '+e[1]+'\n'+e[fr?3:2]+'\n'),fr?'FORMATION':'EDUCATION',fr?'[University] · Génie logiciel, diplôme prévu en 2027':'[University] · Software Engineering, expected 2027','[Exchange university] · Erasmus+ 2026–2027',fr?'[College] · Licence en technologies de l’information, 2024 · 2e de promotion':'[College] · BSc Information Technology, 2024 · Ranked second','',fr?'LANGUES':'LANGUAGES',fr?'Français · Langue d’enseignement   Anglais · C1   Arabe · Langue maternelle':'French · Academic language   English · C1   Arabic · Native'].join('\n')
 }
 if(kind==='LinkedIn')return fr?'Bonjour, je m’intéresse au poste « '+role+' » chez '+company+'. Je recherche un stage de fin d’études de six mois dès le 15 février 2027. Pourriez-vous m’orienter vers la personne qui suit ce recrutement ? Merci, [Name]':'Hello, I’m interested in the '+role+' role at '+company+'. I’m looking for a six-month software engineering internship starting 15 February 2027. Could you point me to the person handling recruitment? Thank you, [Name]'
 const paragraph=r.pitches?.[fr?'fr':'en']
 if(kind==='Email')return [(fr?'Objet — Candidature · ':'Subject — Application · ')+role+' · [Your name]',greeting,intro,paragraph||story,availability+' '+close,signature+'\n'+contact].join('\n\n')
 return [contact,company+' · '+role,greeting,intro,paragraph,story,availability+' '+close,signature+'\n[Your name]'].filter(Boolean).join('\n\n')
}
function docButton(record){
 const button=element('button','Create documents')
 button.type='button'
 button.onclick=()=>openStudio(record)
 return button
}
function openStudio(r){
 if(dialog.open)dialog.close()
 if(!switchAllowed())return
 $('target').value=r.id
 loadDraft()
 location.hash='studio'
}
function currentRole(){return data?.records.find(r=>r.id===$('target').value)}
function keyForDraft(){return $('language').value+'-'+$('kind').value}
let lastChoice=[]
const controls=['target','language','kind']
function switchAllowed(){return !dirty||confirm('Discard unsaved document edits?')}
function loadDraft(reset=false){
 const r=currentRole()
 for(const id of ['storeDraft','copyDraft','print','reset','draft'])$(id).disabled=!r
 if(!r){$('draft').value='';$('evidence').replaceChildren();return}
 lastChoice=controls.map(id=>$(id).value)
 const saved=r.drafts?.[keyForDraft()]
 $('draft').value=reset||!saved?generate(r,$('language').value,$('kind').value):saved
 dirty=reset
 $('notice').textContent=reset?'Regenerated. Save to replace the stored version.':saved?'Saved draft':'Generated from CV and role details. Review before saving.'
 const evidence=$('evidence')
 evidence.replaceChildren(element('h2',r.company),element('p',r.role),breakdown(r),element('h3','Before applying'),element('p',r.notes),element('p',r.verify))
 if(/freelance|referral|inquiry/i.test(r.role))evidence.prepend(element('p','This record may be a contact or freelance role. Adapt the internship wording before use.'))
 if(r.links.length){
  const link=element('a','Open source ↗')
  link.href=r.links[0][1];link.target='_blank';link.rel='noopener'
  evidence.append(link)
 }
}
for(const id of controls)$(id).onchange=()=>{
 if(switchAllowed())loadDraft()
 else controls.forEach((key,i)=>$(key).value=lastChoice[i])
}
$('draft').oninput=()=>{dirty=true;$('notice').textContent='Unsaved changes'}
$('reset').onclick=()=>{if(switchAllowed())loadDraft(true)}
$('storeDraft').onclick=async()=>{
 const record=currentRole()
 const value=$('draft').value
 if(!record||!value.trim())return
 const updated={...record,drafts:{...record.drafts,[keyForDraft()]:value}}
 $('storeDraft').disabled=true
 try{
  await persist(data.records.map(r=>r.id===updated.id?updated:r))
  if($('draft').value===value){dirty=false;$('notice').textContent='Draft saved to '+record.company}
 }catch(e){$('notice').textContent=e.message}
 finally{$('storeDraft').disabled=false}
}
$('copyDraft').onclick=async()=>{
 try{await navigator.clipboard.writeText($('draft').value);$('notice').textContent='Copied'}
 catch{$('draft').select();$('notice').textContent='Copy the selected text.'}
}
$('print').onclick=()=>{$('paper').textContent=$('draft').value;window.print()}
window.onbeforeunload=e=>{if(dirty){e.preventDefault();e.returnValue=true}}
const lanes=[
 ['Saved','Research','Warm lead','Paused'],
 ['Applied','Submitted','Applied'],
 ['Needs attention','Blocked'],
 ['Interview','Interview scheduled','Awaiting decision'],
 ['Offer','Offer','Accepted'],
 ['Closed','Closed','Rejected']
]
const warsawDay=(time=new Date())=>time.toLocaleDateString('sv-SE',{timeZone:'Europe/Warsaw'})
function offsetDay(days){
 const dt=new Date(warsawDay()+'T12:00:00Z')
 dt.setUTCDate(dt.getUTCDate()+days)
 return warsawDay(dt)
}
function control(label,action,style=''){
 const btn=element('button',label,style)
 btn.type='button'
 btn.onclick=action
 return btn
}
let toastTimer
function toast(message){
 $('toast').hidden=false
 $('toast').textContent=message
 clearTimeout(toastTimer)
 toastTimer=setTimeout(()=>$('toast').hidden=true,5000)
}
function timeline(record){
 const panel=element('details','')
 panel.append(element('summary','Application history'))
 if(record.applied)panel.append(element('p','Applied · '+date(record.applied)))
 if(record.reply)panel.append(element('p','First reply · '+date(record.reply)))
 for(const step of [...(record.history||[])].reverse()){
  panel.append(element('p',date(warsawDay(new Date(step.at)))+' · '+[step.from,step.to].filter(Boolean).join(' → ')))
 }
 if(panel.children.length===1)panel.append(element('p','Current stage · '+record.status))
 return panel
}
async function changeStage(id,status){
 const r=data.records.find(item=>item.id===id)
 if(!r||r.status===status)return
 try{
  await persist(data.records.map(item=>item.id===id?{...item,status}:item))
  toast(r.company+' · '+status)
 }catch(err){drawBoard(data.records.filter(item=>!isLead(item)));toast(err.message)}
}
function drawBoard(tracked){
 const container=$('lanes')
 container.replaceChildren()
 for(const [name,...statuses] of lanes){
  const cards=tracked.filter(r=>statuses.includes(r.status))
  const lane=element('section','','lane')
  const heading=element('h3',name)
  heading.append(element('span',cards.length))
  lane.append(heading)
  lane.ondragover=e=>{e.preventDefault();lane.classList.add('over')}
  lane.ondragleave=e=>{if(!lane.contains(e.relatedTarget))lane.classList.remove('over')}
  lane.ondrop=e=>{
   e.preventDefault()
   lane.classList.remove('over')
   const id=e.dataTransfer.getData('application/id')
   const record=tracked.find(r=>r.id===id)
   if(record&&!statuses.includes(record.status))changeStage(id,statuses[0])
  }
  for(const r of cards){
   const card=element('div','','kanban')
   card.draggable=true
   card.ondragstart=e=>e.dataTransfer.setData('application/id',r.id)
   const open=control(r.company,()=>edit(r))
   open.append(element('small',r.role),element('small',r.due?r.timing+' · '+date(r.due):r.next))
   const select=element('select','')
   select.setAttribute('aria-label','Stage for '+r.company)
   for(const stage of stages)select.add(new Option(stage,stage))
   select.value=r.status
   select.onchange=()=>changeStage(r.id,select.value)
   card.append(open,select)
   lane.append(card)
  }
  if(!cards.length)lane.append(element('div','Drop here','emptyLane'))
  container.append(lane)
 }
}
function editContact(r,index){
 const entry=r.contacts?.[index]||{}
 show(r.company+' · Contact')
 const labels={name:'Name or team',title:'Role',email:'Professional email',profile:'LinkedIn URL',state:'Verification',source:'Evidence URL',checked:'Last checked',note:'Contact notes'}
 for(const [key,text] of Object.entries(labels)){
  const label=element('label',text)
  const field=document.createElement(key==='state'?'select':key==='note'?'textarea':'input')
  if(key==='state')for(const s of ['Unverified','Confirmed','Sent only','Bounced'])field.add(new Option(s,s))
  if(['profile','source'].includes(key)){field.type='url';field.pattern='https://.+'}
  if(key==='email')field.type='email'
  if(key==='checked')field.type='date'
  field.value=entry[key]||(key==='state'?'Unverified':'')
  field.name=key
  field.required=key==='name'
  label.append(field)
  $('fields').append(label)
 }
 $('save').hidden=false
 saveAction=async form=>{
  const contact=Object.fromEntries(new FormData(form))
  if(!contact.name.trim())throw Error('Enter a contact name or team.')
  const contacts=[...(r.contacts||[])]
  if(index===undefined)contacts.push(contact)
  else contacts[index]=contact
  await persist(data.records.map(item=>item.id===r.id?{...item,contacts}:item))
 }
}
function directory(){
 const query=$('lookup').value.trim().toLowerCase()
 const area=$('directory')
 area.replaceChildren()
 for(const r of data.records.filter(item=>item.status!=='Dismissed').sort((a,b)=>(b.contacts?.length||0)-(a.contacts?.length||0))){
  if(![r.company,r.role,r.contact,JSON.stringify(r.contacts)].join(' ').toLowerCase().includes(query))continue
  const card=element('article','')
  card.append(element('h3',r.company),element('small',[r.role,r.city].filter(Boolean).join(' · ')))
  if(r.contact||!r.contacts?.length)card.append(element('p',r.contact||'No contact recorded'))
  for(const [i,c] of (r.contacts||[]).entries()){
   const section=element('section','','contact')
   section.append(element('strong',c.name),element('p',[c.title,c.email].filter(Boolean).join(' · ')),element('span',c.state+(c.checked?' · '+date(c.checked):''),c.state==='Bounced'?'warn':'pill'))
   if(c.note)section.append(element('p',c.note))
   const actions=element('div','','actions')
   for(const [title,url] of [['LinkedIn',c.profile],['Evidence',c.source]]){
    if(!url?.startsWith('https://'))continue
    const a=element('a',title)
    a.href=url;a.target='_blank';a.rel='noopener noreferrer'
    actions.append(a)
   }
   actions.append(control('Edit',()=>editContact(r,i)))
   section.append(actions)
   card.append(section)
  }
  const actions=element('div','','actions')
  actions.append(control('+ Add contact',()=>editContact(r)),control('Opportunity',()=>edit(r)))
  card.append(actions)
  area.append(card)
 }
 if(!area.children.length)area.append(element('p','No matching contact or company.'))
}
function analytics(){
 const period=Number($('scope').value)
 const all=data.records.filter(r=>!isLead(r)&&sentStage(r))
 const included=all.filter(r=>!period||(r.applied>=offsetDay(1-period)&&r.applied<=warsawDay()))
 const replies=included.filter(r=>r.reply).length
 const ever=(r,states)=>states.includes(r.status)||r.history?.some(h=>states.includes(h.to)||states.includes(h.from))
 const interviews=included.filter(r=>r.interview||ever(r,['Interview scheduled'])).length
 const offers=included.filter(r=>ever(r,['Offer','Accepted'])).length
 const totals=[['Applications',included.length],['Recorded reply rate',included.length?Math.round(100*replies/included.length)+'%':'—'],['Interviews',interviews],['Offers',offers]]
 $('metrics').replaceChildren(...totals.map(([title,value])=>{
  const item=element('section',title)
  item.prepend(element('strong',value))
  return item
 }))
 const charts=$('charts')
 charts.replaceChildren()
 for(const [label,key] of [['Current stage','status'],['Application source','source'],['Location','city'],['Application month','applied']]){
  const panel=element('section','')
  panel.append(element('h3',label))
  const counts=new Map()
  for(const r of included){
   const group=(key==='applied'?r.applied?.slice(0,7):r[key])||'Unknown'
   counts.set(group,(counts.get(group)||0)+1)
  }
  for(const [group,count] of [...counts].sort((a,b)=>key==='applied'?b[0].localeCompare(a[0]):b[1]-a[1])){
   const line=element('div',group,'line')
   const bar=document.createElement('progress')
   bar.value=count;bar.max=included.length;bar.setAttribute('aria-label',group)
   line.append(element('strong',count))
   panel.append(line,bar)
  }
  if(!counts.size)panel.append(element('p','No submissions in this period.'))
  charts.append(panel)
 }
 $('method').textContent='Reply rate uses dated human replies ('+replies+' of '+included.length+'). Date filters use the application date. '+all.filter(r=>!r.applied).length+' submissions have no recorded date.'
}
let unreadOnly=false
function notifications(){
 const alerts=[]
 function add(r,key,label,detail,action){
  const read=r.readAlerts?.includes(key)
  alerts.push({r,key,label,detail,action,read})
 }
 for(const r of data.records){
  if(['Dismissed','Closed','Accepted','Rejected','Paused'].includes(r.status))continue
  if(r.status==='Discover'){
   if(r.found>=offsetDay(-6))add(r,'match-'+r.found,'New match',r.role+' · '+score(r).total+'/100',()=>openStudio(r))
   continue
  }
  const open=()=>edit(r)
  if(r.due&&r.due<=offsetDay(7)){
   const when=r.due<warsawDay()?'Overdue':r.due===warsawDay()?'Today':'Upcoming'
   add(r,'due-'+r.due+when,when+' · '+date(r.due),r.timing+' · '+r.next,open)
  }
  if(r.status==='Blocked')add(r,'blocked-'+r.last,'Blocked',r.next,open)
  if(r.status==='Interview scheduled')add(r,'interview-'+r.interview,'Interview',r.interview?date(r.interview):'Check the invitation for the date.',open)
  if(r.status==='Offer'||r.reply)add(r,r.status+'-'+r.reply,r.status==='Offer'?'Offer':'Reply received',r.next||r.role,open)
  for(const [i,c] of (r.contacts||[]).entries())if(c.state==='Bounced')add(r,'bounce-'+i+c.checked,'Email bounced',c.name+' · Check another channel.',()=>editContact(r,i))
 }
 alerts.sort((a,b)=>Number(!!a.read)-Number(!!b.read)||Number(isLead(a.r))-Number(isLead(b.r))||(a.r.due||'z').localeCompare(b.r.due||'z'))
 const unread=alerts.filter(a=>!a.read)
 $('badge').textContent=unread.length||''
 $('bell').setAttribute('aria-label','Notifications, '+unread.length+' unread')
 $('markAll').disabled=!unread.length
 $('markAll').onclick=()=>mark(unread,true)
 async function mark(items,read){
  try{
   const updated=data.records.map(r=>{
    const keys=new Set(r.readAlerts||[])
    for(const a of items)if(a.r.id===r.id)read?keys.add(a.key):keys.delete(a.key)
    return {...r,readAlerts:[...keys]}
   })
   await persist(updated)
  }catch(e){toast(e.message)}
 }
 const area=$('messages')
 area.replaceChildren()
 for(const a of unreadOnly?unread:alerts){
  const item=element('article','',a.read?'line':'line fresh')
  const btn=control(a.r.company+' · '+a.label,a.action)
  btn.append(element('small',a.detail))
  item.append(btn,control(a.read?'Mark unread':'Mark read',()=>mark([a],!a.read)))
  area.append(item)
 }
 if(!area.children.length)area.append(element('p','You’re all caught up.'))
}
function drawWorkspace(tracked){
 drawBoard(tracked)
 directory()
 analytics()
 notifications()
}
function initWorkspace(){
 const applyTheme=dark=>{
  document.documentElement.classList.toggle('dark',dark)
  $('theme').textContent=dark?'☀ Light':'☾ Dark'
  $('theme').setAttribute('aria-pressed',String(dark))
 }
 applyTheme(localStorage.getItem('careerTheme')==='dark')
 $('theme').onclick=()=>{
  const dark=!document.documentElement.classList.contains('dark')
  applyTheme(dark)
  localStorage.setItem('careerTheme',dark?'dark':'light')
 }
 $('bell').onclick=()=>{location.hash='alerts'}
 $('boardAdd').onclick=()=>edit()
 $('scope').onchange=()=>{if(data)analytics()}
 $('lookup').oninput=()=>{if(data)directory()}
 $('unread').onclick=()=>{
  unreadOnly=!unreadOnly
  $('unread').textContent=unreadOnly?'Show all':'Unread only'
  if(data)notifications()
 }
 let today=warsawDay()
 setInterval(()=>{
  if(today!==warsawDay()&&data){
   today=warsawDay()
   render()
  }
 },60000)
}


initWorkspace()
route()
refresh()
setInterval(refresh,60000)
document.addEventListener('visibilitychange',refresh)
