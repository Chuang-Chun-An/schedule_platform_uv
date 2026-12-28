// Minimal OOXML workbook with inline strings. Store ZIP entries uncompressed.
function xlsx(sheets){
 const encoder=new TextEncoder(),enc=t=>encoder.encode(t)
 const escape=v=>ScheduleApp.esc(String(v).replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g,''))
 const xml=rows=>rows.map((r,i)=>'<row r="'+(i+1)+'">'+r.map(v=>Number.isFinite(v)?'<c><v>'+v+'</v></c>':'<c t="inlineStr"><is><t xml:space="preserve">'+escape(v??'')+'</t></is></c>').join('')+'</row>').join('')
 const ns='http://schemas.openxmlformats.org/',doc=ns+'officeDocument/2006/relationships',sheet=ns+'spreadsheetml/2006/main'
 const each=fn=>sheets.map(([name],i)=>fn(i+1,escape(name))).join('')
 const rel=entries=>'<Relationships xmlns="'+ns+'package/2006/relationships">'+entries+'</Relationships>'
 const link=(i,type,to)=>'<Relationship Id="rId'+i+'" Type="'+doc+'/'+type+'" Target="'+to+'"/>'
 const files={
  '[Content_Types].xml':'<Types xmlns="'+ns+'package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'+each(i=>'<Override PartName="/xl/worksheets/sheet'+i+'.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>')+'</Types>',
  '_rels/.rels':rel(link(1,'officeDocument','xl/workbook.xml')),
  'xl/workbook.xml':'<workbook xmlns="'+sheet+'" xmlns:r="'+doc+'"><sheets>'+each((i,name)=>'<sheet name="'+name+'" sheetId="'+i+'" r:id="rId'+i+'"/>')+'</sheets></workbook>',
  'xl/_rels/workbook.xml.rels':rel(each(i=>link(i,'worksheet','worksheets/sheet'+i+'.xml')))
 }
 sheets.forEach(([,rows],i)=>{
  const cols=rows[0].map((h,k)=>'<col min="'+(k+1)+'" max="'+(k+1)+'" width="'+(/工項|工序|內容|來源|備註|工區/.test(h)?40:19)+'" customWidth="1"/>').join('')
  files['xl/worksheets/sheet'+(i+1)+'.xml']='<worksheet xmlns="'+sheet+'"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" state="frozen"/></sheetView></sheetViews><cols>'+cols+'</cols><sheetData>'+xml(rows)+'</sheetData></worksheet>'
 })
 const u=n=>[n&255,n>>>8&255],v=n=>[...u(n),...u(n>>>16)]
 const tab=Array.from({length:256},(_,i)=>{for(let j=0;j<8;j++)i=(i>>>1)^((i&1)?0xedb88320:0);return i})
 const chunks=[],dir=[]
 let size=0
 for(const [name,s] of Object.entries(files)){
  const bytes=enc(s),path=enc(name)
  let crc=-1
  for(const n of bytes)crc=tab[(crc^n)&255]^(crc>>>8)
  const info=[20,0,0,0,0,0,0,0,33,0,...v(~crc),...v(bytes.length),...v(bytes.length),...u(path.length),0,0]
  const head=new Uint8Array([80,75,3,4,...info,...path])
  chunks.push(head,bytes)
  dir.push(80,75,1,2,20,0,...info,...new Array(10).fill(0),...v(size),...path)
  size+=head.length+bytes.length
 }
 const count=Object.keys(files).length
 return new Blob([...chunks,new Uint8Array(dir),new Uint8Array([80,75,5,6,0,0,0,0,...u(count),...u(count),...v(dir.length),...v(size),0,0])])
}
