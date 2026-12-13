import fs from 'node:fs'
const assets = {}
for (const name of ['index.html','app.js','style.css','fonts.css','orb.webm','orb.png','font0.ttf','font1.ttf','font2.ttf','font3.ttf']) {
  assets['/'+name]=fs.readFileSync(name,'base64')
}
fs.mkdirSync('dist/server',{recursive:true})
const seed=JSON.parse(fs.readFileSync('seed.json'))
fs.writeFileSync('dist/server/index.js','const assets='+JSON.stringify(assets)+';\nconst initial='+JSON.stringify(seed)+';\n'+fs.readFileSync('worker.js','utf8'))
for(const [file,dir] of [['0000_tracker.sql','drizzle'],['hosting.json','.openai']]){
  fs.mkdirSync('dist/'+dir,{recursive:true})
  fs.copyFileSync(file,'dist/'+dir+'/'+file)
}
