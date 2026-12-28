// Each reader reports only the facts its format supports. A missing measurement
// must never become a successful dimensional comparison.
const normal = value => value.trim().toLowerCase().replace(/\s+/g, ' ')
const tag = value => value.trim().toUpperCase()
const width = value => {
  if (!/^\d+(?:\.\d+)?$/.test(String(value).trim()) || !(Number(value)>0 && Number.isFinite(Number(value)))) throw Error('Opening widths must be positive numbers.')
  return Number(value)
}

function csvRow(line) {
  const cells = []
  let field = '', quoted = false
  for (let i=0; i<line.length; i++) {
    if (line[i] === '"') {
      if (quoted && line[i+1] === '"') { field += '"'; i++ }
      else quoted = !quoted
    } else if (!quoted && line[i] === ',') { cells.push(field.trim()); field = '' }
    else field += line[i]
  }
  if (quoted) throw Error('Unclosed quote in schedule. Use one line per door.')
  return [...cells, field.trim()]
}

function readSchedule(text) {
  const [header,...lines] = text.split(/\r?\n/)
  const fields = csvRow(header).map(normal)
  const mm = fields.includes('opening width (mm)')
  const columns = ['door id','floor','room',mm ? 'opening width (mm)' : 'opening width (m)'].map(key=>fields.indexOf(key))
  if (columns.includes(-1) || new Set(fields).size !== fields.length ||
      (mm && fields.includes('opening width (m)'))) throw Error('Use the door CSV template with Door ID, Floor, Room and Opening width (m) or (mm).')
  return lines.map((line,i) => {
    const cells = csvRow(line)
    if (cells.length !== fields.length || columns.some(j=>!cells[j])) throw Error('Incomplete schedule row ' + (i+2) + '.')
    const [id,floorId,room,size] = columns.map(j=>cells[j])
    return {id:tag(id),floorId,room,width:width(size)/(mm?1000:1),source:'Row '+(i+2)}
  })
}

function readTags(text) {
  const lines = text.split(/\r?\n/)
  const doors = []
  let entity = '', section = ''
  for (let i=0; i<lines.length-1; i+=2) {
    const code = lines[i].trim(), value = lines[i+1].trim()
    if (code==='0') entity = value
    if (entity==='SECTION' && code==='2') section = value
    if (entity==='ENDSEC') section = ''
    if (section!=='ENTITIES' || !['TEXT','MTEXT'].includes(entity) || code!=='1') continue
    const id = tag(value).replace(/^ENTRY\s+/,'')
    if (/^[DE]\d{2,4}$/.test(id)) doors.push({id,source:'DXF line '+(i+2)})
  }
  return doors
}

export function readReference(filename, content) {
  if (typeof content !== 'string' || content.length > 2000000) throw Error('Use a file under 2 MB.')
  const text = content.trim()
  const ext = filename.split('.').pop().toLowerCase()
  let doors
  if (ext === 'csv') doors = readSchedule(text)
  else if (ext === 'dxf') doors = readTags(text)
  else if (ext === 'json') {
    let plan
    try { plan = JSON.parse(text)?.plan } catch { throw Error('Invalid JSON. Choose a Planly geometry export.') }
    if (plan?.units !== 'm' || !Array.isArray(plan.doors) || !Array.isArray(plan.rooms)) throw Error('Choose a Planly geometry export in metres.')
    const rooms = new Map(plan.rooms.map(r=>[r?.id,r]))
    doors = plan.doors.map((door,i)=>{
      const r = rooms.get(door?.roomId)
      if (!door || ![door.id,door.room,door.floorId].every(v=>typeof v==='string' && v.trim()) ||
          (door.roomId != null && (!r || ![r.x,r.y,r.height,r.width].every(Number.isFinite)))) throw Error('Invalid Planly door or room geometry.')
      return {...door,id:tag(door.id),width:width(door.width),zone:r,source:'Door '+(i+1)}
    })
  } else throw Error('Choose a door CSV, Planly JSON or ASCII DXF.')
  if (!doors.length || doors.length > 2000) throw Error('Expected 1–2,000 external door tags. Check file format and scope.')
  return { filename, doors, ext }
}

export function compareReference(plan, reference) {
  const byId = new Map(), findings = []
  for (const door of reference.doors) {
    if (!byId.has(door.id)) byId.set(door.id,[])
    byId.get(door.id).push(door)
  }
  let matched = 0
  for (const door of plan.doors) {
    const rows = byId.get(door.id) || []
    const finding = {id:door.id, roomId:door.roomId, floorId:door.floorId, room:door.room}
    byId.delete(door.id)
    if (!rows.length) { findings.push({...finding,issue:'Missing from reference',actual:door.room,expected:'No tag found'}); continue }
    const row = rows[0]
    if (rows.length>1) {
      findings.push({...finding,issue:'Duplicate tag',actual:'One door',expected:rows.length+' entries',source:rows.map(r=>r.source).join(', ')})
      continue
    }
    const check = (issue,a,b) => findings.push({...finding,issue,actual:String(a),expected:String(b),source:row.source})
    const start = findings.length
    if (reference.ext !== 'dxf') {
      if (normal(row.room)!==normal(door.room)) check('Room',door.room,row.room)
      if (normal(row.floorId)!==normal(door.floorId)) check('Floor',door.floorId,row.floorId)
      if (Math.abs(row.width-door.width)>0.00100001) check('Opening width',Math.round(door.width*1000)+' mm',Math.round(row.width*1000)+' mm')
      const room = plan.rooms.find(r=>r.id===door.roomId)
      if (room && row.zone) {
        for (const key of ['width','height','x','y']) {
          if (Math.abs(room[key]-row.zone[key])>0.00100001) check('Zone '+(key==='height'?'depth':key),room[key]+' m',row.zone[key]+' m')
        }
      }
    }
    if (start===findings.length) matched++
  }
  for (const [id,rows] of byId) findings.push({id,issue:'Only in reference',actual:'No tag found',expected:rows[0].room || id,source:rows.map(r=>r.source).join(', ')})
  return {matched, findings}
}
