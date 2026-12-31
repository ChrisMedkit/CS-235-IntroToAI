const __cReg=(globalThis.__christopiaModules??=Object.create(null));const __cDef=(id,fn)=>{if(!__cReg[id])__cReg[id]={fn,exp:null};};const __cReq=(id)=>{const m=__cReg[id];if(!m)throw new Error("Missing bundled module: "+id);if(!m.exp){m.exp=Object.create(null);m.fn(m.exp,__cReq);}return m.exp;};
__cDef("shared/utilities/utils.js",(__exp,__cReq)=>{const SCAN_STORAGE_KEY="christopia:lastScan";function sample2D(f,xMin,xMax,n){if(!(n>=2)||!(xMin<xMax))throw new RangeError("Need n >= 2 and xMin < xMax");const step=(xMax-xMin)/(n-1);const x=Array.from({length:n},(_,i)=>(i===n-1?xMax:xMin+i*step));return{x,y:x.map((t)=>finiteOrNull(()=>f(t)))};}
function finiteOrNull(f){try{const v=f();return typeof v==="number"&&Number.isFinite(v)?v:null;}catch{return null;}}
function sampleSurface(f,xRange,yRange,n){const{x}=sample2D(()=>0,xRange[0],xRange[1],n);const{x:y}=sample2D(()=>0,yRange[0],yRange[1],n);return{x,y,z:y.map((b)=>x.map((a)=>finiteOrNull(()=>f(a,b))))};}
function parseMatrix(text){const lines=text.split(/\r?\n/).map((l)=>l.trim()).filter(Boolean);if(!lines.length)throw new Error("Type a matrix: one row per line.");const rows=lines.map((line,r)=>line.split(/[\s,]+/).filter(Boolean).map((entry,c)=>{const parts=entry.split("/");const value=parts.length===2?Number(parts[0])/Number(parts[1]):parts.length===1?Number(entry):NaN;if(!Number.isFinite(value)||parts.some((p)=>p==="")){throw new Error(`Row ${r+1}, entry ${c+1}: "${entry}" is not a number.`);}
return value;}),);rows.forEach((row,r)=>{if(row.length!==rows[0].length){throw new Error(`Row ${r+1} has ${row.length} entries but row 1 has ${rows[0].length}.`);}});return rows;}
function rref(A,eps=1e-10){const M=A.map((row)=>[...row]);const rows=M.length;const cols=rows?M[0].length:0;const steps=[];const snap=()=>M.forEach((row)=>row.forEach((v,c)=>(row[c]=Math.abs(v)<eps?0:v)));const record=(op)=>{snap();steps.push({op,matrix:M.map((row)=>[...row])});};let lead=0;for(let r=0;r<rows&&lead<cols;r++){let pivot=-1;while(lead<cols){pivot=r;for(let i=r+1;i<rows;i++)
if(Math.abs(M[i][lead])>Math.abs(M[pivot][lead]))pivot=i;if(Math.abs(M[pivot][lead])>=eps)break;lead++;}
if(lead>=cols)break;if(pivot!==r){[M[r],M[pivot]]=[M[pivot],M[r]];record(`R${r+1} ↔ R${pivot+1}`);}
const p=M[r][lead];if(Math.abs(p-1)>=eps){M[r]=M[r].map((v)=>v/p);record(`R${r+1} ← (1/${formatNumber(p)})·R${r+1}`);}
for(let i=0;i<rows;i++){const k=M[i][lead];if(i===r||Math.abs(k)<eps)continue;M[i]=M[i].map((v,c)=>v-k*M[r][c]);record(k>0?`R${i+1} ← R${i+1} − ${formatNumber(k)}·R${r+1}`:`R${i+1} ← R${i+1} + ${formatNumber(-k)}·R${r+1}`,);}
lead++;}
snap();return{matrix:M.map((row)=>row.map((v)=>(Math.abs(v-Math.round(v))<eps?Math.round(v)+0:v)),),steps,};}
function formatNumber(x,digits=4){const rounded=Number(x.toFixed(digits));return String(rounded===0?0:rounded);}
function cleanOcrText(raw){return raw.replace(/\r\n?/g,"\n").replace(/(\w)-\n(\w)/g,"$1$2").replace(/[ \t]+$/gm,"").replace(/\n{3,}/g,"\n\n").trim();}
function toLatexDocument(body,title=""){const head=title?`\\title{${title}}\n\\date{}\n`:"";const make=title?"\\maketitle\n\n":"";return`\\documentclass{article}\n\\usepackage{amsmath,amssymb}\n${head}\\begin{document}\n${make}${body.trim()}\n\\end{document}\n`;}
function filterTools(tools,status){return status==="all"?[...tools]:tools.filter((tool)=>tool.status===status);}
Object.defineProperties(__exp,{"SCAN_STORAGE_KEY":{enumerable:true,get:()=>SCAN_STORAGE_KEY},"sample2D":{enumerable:true,get:()=>sample2D},"sampleSurface":{enumerable:true,get:()=>sampleSurface},"parseMatrix":{enumerable:true,get:()=>parseMatrix},"rref":{enumerable:true,get:()=>rref},"formatNumber":{enumerable:true,get:()=>formatNumber},"cleanOcrText":{enumerable:true,get:()=>cleanOcrText},"toLatexDocument":{enumerable:true,get:()=>toLatexDocument},"filterTools":{enumerable:true,get:()=>filterTools}});});
__cDef("shared/utilities/guards.js",(__exp,__cReq)=>{const FORBIDDEN_KEYS=new Set(["__proto__","constructor","prototype"]);function isPlainObject(value,{rejectForbiddenKeys=false,crossRealm=false}={}){if(value===null||typeof value!=="object"||Array.isArray(value))return false;const proto=Object.getPrototypeOf(value);const validProto=crossRealm?proto===null||Object.getPrototypeOf(proto)===null:proto===Object.prototype||proto===null;if(!validProto)return false;if(rejectForbiddenKeys){for(const key of Object.keys(value)){if(FORBIDDEN_KEYS.has(key))return false;}}
return true;}
function isLoopbackHostname(hostname){if(typeof hostname!=="string")return false;const lower=hostname.toLowerCase();if(lower==="localhost"||lower==="::1"||lower==="[::1]")return true;const ipv4=/^127\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(lower);if(!ipv4)return false;return Number(ipv4[1])<=255&&Number(ipv4[2])<=255&&Number(ipv4[3])<=255;}
function validateToken(rawToken,{message="Bearer token is required.",createError}={},){if(typeof rawToken!=="string"||rawToken.trim().length===0){throw createError?createError(message):new Error(message);}
if(/[\r\n]/.test(rawToken)){const crlfMessage="Token must not contain CR or LF characters.";throw createError?createError(crlfMessage):new Error(crlfMessage);}
return rawToken.trim();}
function generateMutationId(prefix=""){let id;if(typeof globalThis.crypto?.randomUUID==="function"){id=globalThis.crypto.randomUUID();}else if(typeof globalThis.crypto?.getRandomValues==="function"){const bytes=globalThis.crypto.getRandomValues(new Uint8Array(16));bytes[6]=(bytes[6]&0x0f)|0x40;bytes[8]=(bytes[8]&0x3f)|0x80;const hex=Array.from(bytes,(b)=>b.toString(16).padStart(2,"0")).join("");id=`${hex.slice(0,8)}-${hex.slice(8,12)}-${hex.slice(12,16)}-${hex.slice(16,20)}-${hex.slice(20)}`;}else{id=`${Date.now().toString(36)}-${Math.random().toString(36).slice(2,10)}`;}
return prefix?`${prefix}${id}`:id;}
Object.defineProperties(__exp,{"FORBIDDEN_KEYS":{enumerable:true,get:()=>FORBIDDEN_KEYS},"isPlainObject":{enumerable:true,get:()=>isPlainObject},"isLoopbackHostname":{enumerable:true,get:()=>isLoopbackHostname},"validateToken":{enumerable:true,get:()=>validateToken},"generateMutationId":{enumerable:true,get:()=>generateMutationId}});});
__cDef("shared/contracts/records.js",(__exp,__cReq)=>{const{parseMatrix}=__cReq("shared/utilities/utils.js");const{FORBIDDEN_KEYS,isPlainObject}=__cReq("shared/utilities/guards.js");const{TOOLS}=__cReq("shared/contracts/tools.js");const RECORD_VERSION=1;const RECORD_TYPES=Object.freeze(["matrix","function","table","note","image","experiment",]);const MATRIX_OPS=Object.freeze(["rref","det","inv","eigs","transpose"]);const PLOTTER_MODES=Object.freeze(["2d","3d"]);const MATH_APP_IDS=Object.freeze(TOOLS.filter((tool)=>tool.category==="math").map((tool)=>tool.id),);const CS_APP_IDS=Object.freeze(TOOLS.filter((tool)=>tool.category==="cs").map((tool)=>tool.id),);const SOCIAL_APP_IDS=Object.freeze(TOOLS.filter((tool)=>tool.category==="social").map((tool)=>tool.id),);const EXPERIMENT_APP_IDS=Object.freeze(["math-lab",...CS_APP_IDS]);const LIMITS=Object.freeze({maxMatrixTextBytes:64*1024,maxMatrixRows:500,maxMatrixCols:50,maxMatrixCells:2500,maxExpressions:16,maxExpressionLength:512,maxPoints:2000,maxTableRows:1000,maxTableCols:50,maxTableCells:5000,maxNoteBytes:64*1024,maxImageSrcLength:2*1024*1024,maxExperimentBytes:64*1024,maxExperimentDepth:40,maxExperimentNodes:10_000,});const RASTER_DATA_URL_RE=/^data:image\/(png|jpeg|jpg|webp|gif|bmp);base64,([A-Za-z0-9+/]+={0,2})$/i;const CONTROL_CHAR_RE=/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/;const encoder=new TextEncoder();const utf8Bytes=(text)=>encoder.encode(text).length;function assertSafeObjectKeys(obj,label,allowedKeys=null){if(Object.getOwnPropertySymbols(obj).length>0){throw new Error(`${label} must not contain symbol keys.`);}
const keys=Object.getOwnPropertyNames(obj);for(const key of keys){if(FORBIDDEN_KEYS.has(key)){throw new Error(`${label} contains forbidden property "${key}".`);}
const desc=Object.getOwnPropertyDescriptor(obj,key);if(desc&&(desc.get||desc.set)){throw new Error(`${label} property "${key}" must be a plain data property.`);}
if(allowedKeys&&!allowedKeys.has(key)){throw new Error(`${label} contains unexpected property "${key}".`);}}
return keys;}
function validateNumericGrid(rows,label,{maxRows,maxCols,maxCells,exactCols=null}){if(!Array.isArray(rows)||rows.length===0){throw new Error(`${label} must be a non-empty array of numeric rows.`);}
if(rows.length>maxRows){throw new Error(`${label} has ${rows.length} rows, exceeding the limit of ${maxRows}.`);}
let expectedCols=exactCols;for(let r=0;r<rows.length;r++){const row=rows[r];if(!Array.isArray(row)||row.length===0){throw new Error(`${label} row ${r+1} must be a non-empty array of numbers.`);}
if(expectedCols===null){expectedCols=row.length;if(expectedCols>maxCols){throw new Error(`${label} has ${expectedCols} columns, exceeding the limit of ${maxCols}.`);}}else if(row.length!==expectedCols){throw new Error(`${label} row ${r+1} has ${row.length} entries, expected ${expectedCols}.`,);}
for(let c=0;c<row.length;c++){const val=row[c];if(typeof val!=="number"||!Number.isFinite(val)){throw new Error(`${label} row ${r+1}, column ${c+1} must be a finite number.`);}}}
const cells=rows.length*expectedCols;if(cells>maxCells){throw new Error(`${label} has ${cells} cells, exceeding the limit of ${maxCells}.`);}
return{rows:rows.length,cols:expectedCols};}
function validateMatrixData(data){assertSafeObjectKeys(data,"Matrix data",new Set(["text","op"]));if(typeof data.text!=="string"){throw new Error("Matrix text must be a string.");}
if(utf8Bytes(data.text)>LIMITS.maxMatrixTextBytes){throw new Error(`Matrix text exceeds the ${LIMITS.maxMatrixTextBytes} byte size limit.`,);}
if(typeof data.op!=="string"||!MATRIX_OPS.includes(data.op)){throw new Error(`Invalid matrix operation "${String(data.op)}"; expected one of: ${MATRIX_OPS.join(", ")}.`,);}
const parsed=parseMatrix(data.text);validateNumericGrid(parsed,"Matrix",{maxRows:LIMITS.maxMatrixRows,maxCols:LIMITS.maxMatrixCols,maxCells:LIMITS.maxMatrixCells,});}
function validateFunctionData(data){const allowed=new Set(["expressions","mode","ranges","points"]);assertSafeObjectKeys(data,"Function data",allowed);if(typeof data.mode!=="string"||!PLOTTER_MODES.includes(data.mode)){throw new Error(`Invalid function mode "${String(data.mode)}"; expected "2d" or "3d".`);}
if(!Array.isArray(data.expressions)){throw new Error("Function expressions must be an array of strings.");}
if(data.expressions.length>LIMITS.maxExpressions){throw new Error(`Function has ${data.expressions.length} expressions, exceeding the limit of ${LIMITS.maxExpressions}.`,);}
for(let i=0;i<data.expressions.length;i++){const expr=data.expressions[i];if(typeof expr!=="string"){throw new Error(`Function expression ${i+1} must be a string.`);}
if(!expr.trim()){throw new Error(`Function expression ${i+1} must not be empty.`);}
if(expr.length>LIMITS.maxExpressionLength){throw new Error(`Function expression ${i+1} exceeds ${LIMITS.maxExpressionLength} characters.`,);}
if(CONTROL_CHAR_RE.test(expr)){throw new Error(`Function expression ${i+1} contains invalid control characters.`);}}
if(!Array.isArray(data.ranges)||data.ranges.length!==4){throw new Error("Function ranges must be an array of 4 finite numbers [xMin, xMax, yMin, yMax].");}
for(let i=0;i<4;i++){if(typeof data.ranges[i]!=="number"||!Number.isFinite(data.ranges[i])){throw new Error(`Function range[${i}] must be a finite number.`);}}
const[xMin,xMax,yMin,yMax]=data.ranges;if(xMin>=xMax){throw new Error(`Function x range is invalid: ${xMin} must be smaller than ${xMax}.`);}
if(yMin>=yMax){throw new Error(`Function y range is invalid: ${yMin} must be smaller than ${yMax}.`);}
if(data.points!==undefined){if(!Array.isArray(data.points)){throw new Error("Function points must be an array of coordinate arrays.");}
if(data.points.length===0){if(data.expressions.length===0){throw new Error("Function record requires at least one expression or one point.");}}else{const arity=data.mode==="3d"?3:2;validateNumericGrid(data.points,"Function points",{maxRows:LIMITS.maxPoints,maxCols:arity,maxCells:LIMITS.maxPoints*arity,exactCols:arity,});}}else if(data.expressions.length===0){throw new Error("Function record requires at least one expression or one point.");}}
function validateTableData(data){assertSafeObjectKeys(data,"Table data",new Set(["rows"]));validateNumericGrid(data.rows,"Table",{maxRows:LIMITS.maxTableRows,maxCols:LIMITS.maxTableCols,maxCells:LIMITS.maxTableCells,});}
function validateNoteData(data){assertSafeObjectKeys(data,"Note data",new Set(["text"]));if(typeof data.text!=="string"){throw new Error("Note text must be a string.");}
if(!data.text.trim()){throw new Error("Note text must not be empty.");}
if(utf8Bytes(data.text)>LIMITS.maxNoteBytes){throw new Error(`Note text exceeds the ${LIMITS.maxNoteBytes} byte size limit.`);}}
function validateImageData(data){assertSafeObjectKeys(data,"Image data",new Set(["src"]));if(typeof data.src!=="string"||!data.src){throw new Error("Image src must be a non-empty string.");}
if(data.src.length>LIMITS.maxImageSrcLength){throw new Error(`Image src exceeds the ${LIMITS.maxImageSrcLength} character size limit.`);}
const match=data.src.match(RASTER_DATA_URL_RE);if(!match){throw new Error("Image src must be a safe base64 raster data URL (png, jpeg, webp, gif, or bmp).",);}
const payload=match[2];if(payload.length<4||payload.length%4!==0){throw new Error("Image data URL has invalid base64 payload length.");}}
function validateSafeJsonValue(value,depth,ancestors,counter){if(depth>LIMITS.maxExperimentDepth){throw new Error(`Experiment state exceeds maximum nesting depth of ${LIMITS.maxExperimentDepth}.`,);}
counter.nodes+=1;if(counter.nodes>LIMITS.maxExperimentNodes){throw new Error(`Experiment state exceeds maximum node count of ${LIMITS.maxExperimentNodes}.`,);}
if(value===null||typeof value==="boolean"||typeof value==="string"){return;}
if(typeof value==="number"){if(!Number.isFinite(value)){throw new Error("Experiment state must not contain NaN or Infinity.");}
return;}
if(typeof value!=="object"){throw new Error(`Experiment state contains unsupported value of type "${typeof value}".`,);}
if(ancestors.has(value)){throw new Error("Experiment state must not contain circular references.");}
ancestors.add(value);try{if(Array.isArray(value)){if(Object.getPrototypeOf(value)!==Array.prototype){throw new Error("Experiment state arrays must be plain Arrays.");}
if(Object.getOwnPropertySymbols(value).length>0){throw new Error("Experiment state arrays must not contain symbol properties.");}
for(const key of Object.getOwnPropertyNames(value)){if(FORBIDDEN_KEYS.has(key)){throw new Error(`Experiment state array contains forbidden property "${key}".`);}
const desc=Object.getOwnPropertyDescriptor(value,key);if(desc&&(desc.get||desc.set)){throw new Error(`Experiment state array property "${key}" must not be an accessor.`);}}
for(let i=0;i<value.length;i++){if(!Object.hasOwn(value,i)){throw new Error("Experiment state arrays must not contain sparse holes.");}
validateSafeJsonValue(value[i],depth+1,ancestors,counter);}
return;}
if(!isPlainObject(value)){throw new Error("Experiment state must contain only plain JSON objects and arrays.");}
const keys=assertSafeObjectKeys(value,"Experiment state");for(const key of keys){validateSafeJsonValue(value[key],depth+1,ancestors,counter);}}finally{ancestors.delete(value);}}
function validateExperimentData(data){assertSafeObjectKeys(data,"Experiment data",new Set(["appId","state"]));if(typeof data.appId!=="string"||!data.appId){throw new Error("Experiment appId must be a non-empty string.");}
if(SOCIAL_APP_IDS.includes(data.appId)){throw new Error(`Social app "${data.appId}" is not allowed in experiment records.`);}
if(!EXPERIMENT_APP_IDS.includes(data.appId)){throw new Error(`Experiment appId "${data.appId}" is not a supported experiment tool (${EXPERIMENT_APP_IDS.join(", ")}).`,);}
if(!isPlainObject(data.state)){throw new Error("Experiment state must be a plain JSON object.");}
validateSafeJsonValue(data.state,0,new Set(),{nodes:0});const serialized=JSON.stringify(data.state);if(utf8Bytes(serialized)>LIMITS.maxExperimentBytes){throw new Error(`Experiment state exceeds the ${LIMITS.maxExperimentBytes} byte size limit.`,);}}
const VALIDATORS={matrix:validateMatrixData,function:validateFunctionData,table:validateTableData,note:validateNoteData,image:validateImageData,experiment:validateExperimentData,};function validateRecord(record){if(!isPlainObject(record)){throw new Error("Record must be a plain object with { version, type, data }.");}
assertSafeObjectKeys(record,"Record",new Set(["version","type","data"]));if(record.version!==RECORD_VERSION){throw new Error(`Unsupported record version ${String(record.version)}; expected ${RECORD_VERSION}.`,);}
if(typeof record.type!=="string"||!RECORD_TYPES.includes(record.type)){throw new Error(`Unknown record type "${String(record.type)}"; expected one of: ${RECORD_TYPES.join(", ")}.`,);}
if(!isPlainObject(record.data)){throw new Error(`Record data for "${record.type}" must be a plain object.`);}
VALIDATORS[record.type](record.data);return record;}
function isTransformMatrix(rows){return(rows.length===2&&rows[0].length===2)||(rows.length===3&&rows[0].length===3);}
function destinations(record){try{validateRecord(record);}catch{return[];}
switch(record.type){case"matrix":{const rows=parseMatrix(record.data.text);const dest=["matrix"];if(rows[0].length===2)dest.push("plotter");if(isTransformMatrix(rows))dest.push("math-lab");return dest;}
case"function":return["plotter"];case"table":return record.data.rows[0].length===2?["matrix","plotter"]:["matrix"];case"note":return["latex","scanner"];case"image":return["scanner"];case"experiment":return EXPERIMENT_APP_IDS.includes(record.data.appId)?[record.data.appId]:[];default:return[];}}
function cleanBound(value,fallback){const rounded=Number(value.toPrecision(12));return Object.is(rounded,-0)?0:Number.isFinite(rounded)?rounded:fallback;}
function padAxisBounds(lo,hi){const span=hi-lo;if(!Number.isFinite(span)){throw new Error("Point coordinates exceed plottable numeric range.");}
const pad=span===0?Math.max(1,Math.abs(lo)*0.25):span*0.15;const rawMin=lo-pad;const rawMax=hi+pad;if(!Number.isFinite(rawMin)||!Number.isFinite(rawMax)||rawMin>=rawMax){throw new Error("Point coordinates exceed plottable numeric range.");}
const niceMin=cleanBound(rawMin,rawMin);const niceMax=cleanBound(rawMax,rawMax);if(niceMin<niceMax&&niceMin<=lo&&niceMax>=hi){return[niceMin,niceMax];}
return[rawMin,rawMax];}
function rangesForPoints(points){let minX=Infinity;let maxX=-Infinity;let minY=Infinity;let maxY=-Infinity;for(const[x,y]of points){if(x<minX)minX=x;if(x>maxX)maxX=x;if(y<minY)minY=y;if(y>maxY)maxY=y;}
const[xMin,xMax]=padAxisBounds(minX,maxX);const[yMin,yMax]=padAxisBounds(minY,maxY);return[xMin,xMax,yMin,yMax];}
function rowsToMatrixText(rows){return rows.map((row)=>row.map((n)=>(Object.is(n,-0)?"0":String(n))).join(" ")).join("\n");}
function cloneJson(value){return JSON.parse(JSON.stringify(value));}
function cloneFunctionRecord(data){const cloned={expressions:[...data.expressions],mode:data.mode,ranges:[...data.ranges],};if(data.points!==undefined){cloned.points=data.points.map((point)=>[...point]);}
return{version:RECORD_VERSION,type:"function",data:cloned};}
function convertRecord(record,appId){validateRecord(record);if(typeof appId!=="string"||!appId){throw new Error("Destination appId must be a non-empty string.");}
if(SOCIAL_APP_IDS.includes(appId)){throw new Error(`Social app "${appId}" cannot receive typed exchange records.`);}
const knownApps=new Set([...MATH_APP_IDS,...CS_APP_IDS]);if(!knownApps.has(appId)){throw new Error(`Unknown destination app "${appId}".`);}
if(appId==="matrix"){if(record.type==="matrix"){return validateRecord({version:RECORD_VERSION,type:"matrix",data:{text:record.data.text,op:record.data.op},});}
if(record.type==="table"){return validateRecord({version:RECORD_VERSION,type:"matrix",data:{text:rowsToMatrixText(record.data.rows),op:"rref"},});}}
if(appId==="plotter"){if(record.type==="function"){return validateRecord(cloneFunctionRecord(record.data));}
if(record.type==="matrix"){const rows=parseMatrix(record.data.text);if(rows[0].length!==2){throw new Error(`Cannot plot a ${rows.length}×${rows[0].length} matrix as points: Function Plotter requires exactly 2 columns (x and y).`,);}
return validateRecord({version:RECORD_VERSION,type:"function",data:{expressions:[],mode:"2d",ranges:rangesForPoints(rows),points:rows,},});}
if(record.type==="table"){const rows=record.data.rows;if(rows[0].length!==2){throw new Error(`Cannot plot a ${rows.length}×${rows[0].length} table as points: Function Plotter requires exactly 2 columns (x and y).`,);}
const points=rows.map((row)=>[...row]);return validateRecord({version:RECORD_VERSION,type:"function",data:{expressions:[],mode:"2d",ranges:rangesForPoints(points),points,},});}}
if(appId==="latex"){if(record.type==="note"){return validateRecord({version:RECORD_VERSION,type:"note",data:{text:record.data.text},});}}
if(appId==="scanner"){if(record.type==="note"){return validateRecord({version:RECORD_VERSION,type:"note",data:{text:record.data.text},});}
if(record.type==="image"){return validateRecord({version:RECORD_VERSION,type:"image",data:{src:record.data.src},});}}
if(appId==="math-lab"){if(record.type==="experiment"){if(record.data.appId!=="math-lab"){throw new Error(`Experiment belongs to "${record.data.appId}" and cannot be opened in "math-lab".`,);}
return validateRecord({version:RECORD_VERSION,type:"experiment",data:{appId:"math-lab",state:cloneJson(record.data.state)},});}
if(record.type==="matrix"){const rows=parseMatrix(record.data.text);if(!isTransformMatrix(rows)){throw new Error(`Cannot open a ${rows.length}×${rows[0].length} matrix in Math Lab: Linear Transform requires a 2×2 or 3×3 matrix.`,);}
return validateRecord({version:RECORD_VERSION,type:"experiment",data:{appId:"math-lab",state:{category:"math",labId:"transform",input:rowsToMatrixText(rows),seed:0,index:0,},},});}}
if(CS_APP_IDS.includes(appId)){if(record.type==="experiment"){if(record.data.appId!==appId){throw new Error(`Experiment belongs to "${record.data.appId}" and cannot be opened in "${appId}".`,);}
return validateRecord({version:RECORD_VERSION,type:"experiment",data:{appId,state:cloneJson(record.data.state)},});}}
const compatible=destinations(record);const hint=compatible.length?` Compatible destinations: ${compatible.join(", ")}.`:"";throw new Error(`Record of type "${record.type}" cannot be converted for "${appId}".${hint}`);}
Object.defineProperties(__exp,{"RECORD_VERSION":{enumerable:true,get:()=>RECORD_VERSION},"RECORD_TYPES":{enumerable:true,get:()=>RECORD_TYPES},"MATRIX_OPS":{enumerable:true,get:()=>MATRIX_OPS},"PLOTTER_MODES":{enumerable:true,get:()=>PLOTTER_MODES},"MATH_APP_IDS":{enumerable:true,get:()=>MATH_APP_IDS},"CS_APP_IDS":{enumerable:true,get:()=>CS_APP_IDS},"SOCIAL_APP_IDS":{enumerable:true,get:()=>SOCIAL_APP_IDS},"EXPERIMENT_APP_IDS":{enumerable:true,get:()=>EXPERIMENT_APP_IDS},"LIMITS":{enumerable:true,get:()=>LIMITS},"validateRecord":{enumerable:true,get:()=>validateRecord},"destinations":{enumerable:true,get:()=>destinations},"convertRecord":{enumerable:true,get:()=>convertRecord}});});
__cDef("shared/contracts/ids.js",(__exp,__cReq)=>{const MATH_LAB_IDS=Object.freeze(["surface3d","transform","calculus","ode","fourier-audio","complex-map","fractals","lsystem","proofs","statistics","chaos",]);const CS_LAB_IDS=Object.freeze(["finite-automata","pushdown-automata","turing-machine","compiler-stages","cpu-simulator","os-scheduling","sql-engine","git-dag","neural-network","algorithm-debugger","data-structures",]);Object.defineProperties(__exp,{"MATH_LAB_IDS":{enumerable:true,get:()=>MATH_LAB_IDS},"CS_LAB_IDS":{enumerable:true,get:()=>CS_LAB_IDS}});});
__cDef("apps/mathematics/math-documents.js",(__exp,__cReq)=>{const{LIMITS,MATH_APP_IDS,RECORD_VERSION,convertRecord,validateRecord}=__cReq("shared/contracts/records.js");const{MATH_LAB_IDS:KNOWN_MATH_LAB_IDS}=__cReq("shared/contracts/ids.js");const{FORBIDDEN_KEYS,isPlainObject}=__cReq("shared/utilities/guards.js");const MATH_APPS=MATH_APP_IDS;const MATH_LAB_IDS=new Set(KNOWN_MATH_LAB_IDS);const LAB_STATE_KEYS=new Set(["category","labId","input","seed","index"]);const LAB_CONTROL_CHAR_RE=/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/;function validateMathLabState(raw){if(!isPlainObject(raw,{crossRealm:true})){throw new TypeError("math-lab state must be a plain object.");}
if(Object.getOwnPropertySymbols(raw).length>0){throw new TypeError("math-lab state must not contain symbol keys.");}
for(const key of Object.getOwnPropertyNames(raw)){if(FORBIDDEN_KEYS.has(key)){throw new TypeError(`math-lab state contains forbidden property "${key}".`);}
const desc=Object.getOwnPropertyDescriptor(raw,key);if(desc&&(desc.get||desc.set)){throw new TypeError(`math-lab state property "${key}" must be a plain data property.`);}
if(!LAB_STATE_KEYS.has(key)){throw new TypeError(`math-lab state contains unexpected property "${key}".`);}}
const category=raw.category;if(category!=="math"){throw new RangeError(`math-lab state category must be "math", got "${String(category)}".`);}
const labId=raw.labId;if(typeof labId!=="string"||!MATH_LAB_IDS.has(labId)){throw new RangeError(`Invalid math-lab labId: "${String(labId)}".`);}
const input=raw.input;if(typeof input!=="string"){throw new TypeError("math-lab state input must be a string.");}
if(LAB_CONTROL_CHAR_RE.test(input)){throw new RangeError("math-lab state input contains disallowed control characters.");}
if(input.length>LIMITS.maxExperimentBytes){throw new RangeError(`math-lab state input exceeds ${LIMITS.maxExperimentBytes} characters.`);}
const seed=raw.seed;if(typeof seed!=="number"||!Number.isInteger(seed)||!Number.isSafeInteger(seed)){throw new RangeError("math-lab state seed must be a finite safe integer.");}
const index=raw.index;if(typeof index!=="number"||!Number.isInteger(index)||!Number.isSafeInteger(index)||index<0){throw new RangeError("math-lab state index must be a nonnegative safe integer.");}
return{category,labId,input,seed:seed===0?0:seed,index:index===0?0:index,};}
function requireMathLabBridge(doc,method){const lab=doc.defaultView?.christopiaLab;if(!lab||typeof lab[method]!=="function"){throw new Error(`Cannot access window.christopiaLab.${method}() in math-lab document.`);}
return lab;}
const RASTER_DATA_URL_PREFIX_RE=/^data:(image\/(?:png|jpeg|jpg|webp|gif|bmp));base64,(.+)$/i;function assertValidContext(appId,doc){if(typeof appId!=="string"||!MATH_APPS.includes(appId)){throw new Error(`Unsupported math app "${String(appId)}"; expected one of: ${MATH_APPS.join(", ")}.`,);}
if(!doc||typeof doc.getElementById!=="function"||typeof doc.querySelector!=="function"||typeof doc.querySelectorAll!=="function"){throw new Error(`Invalid document for "${appId}": expected an iframe contentDocument.`);}}
function requireEl(doc,id,appId){const el=doc.getElementById(id);if(!el){throw new Error(`Cannot access #${id} in ${appId} document.`);}
return el;}
function makeEvent(doc,type,options={}){const EventCtor=doc.defaultView?.Event??globalThis.Event;if(typeof EventCtor==="function")return new EventCtor(type,options);return{type,...options};}
function makeCustomEvent(doc,type){const CustomEventCtor=doc.defaultView?.CustomEvent??globalThis.CustomEvent;if(typeof CustomEventCtor==="function")return new CustomEventCtor(type);return makeEvent(doc,type);}
function waitUntilReady(doc){if(doc.readyState!=="loading"||typeof doc.addEventListener!=="function"){return Promise.resolve();}
return new Promise((resolve)=>{doc.addEventListener("DOMContentLoaded",()=>resolve(),{once:true});});}
function readNumberInput(doc,id){const el=requireEl(doc,id,"plotter");const raw=String(el.value??"").trim();if(!raw)throw new Error(`Plotter range input #${id} is empty.`);const value=Number(raw);if(!Number.isFinite(value)){throw new Error(`Plotter range input #${id} ("${raw}") must be a finite number.`);}
return value;}
function ensureDataset(el){if(!el.dataset)el.dataset={};return el.dataset;}
function imageElementToDataUrl(doc,img){const src=String(img.src??"");if(!src)return null;if(src.startsWith("data:"))return src;if(img.dataset?.recordSrc&&img.dataset.recordForSrc===src){return img.dataset.recordSrc;}
if(src.startsWith("blob:")&&img.complete&&img.naturalWidth>0){const canvas=doc.createElement("canvas");canvas.width=img.naturalWidth;canvas.height=img.naturalHeight;const ctx=canvas.getContext?.("2d");if(!ctx){throw new Error("Cannot read scanner image: 2D canvas context is unavailable.");}
ctx.drawImage(img,0,0);const png=canvas.toDataURL("image/png");if(png.length<=LIMITS.maxImageSrcLength)return png;return canvas.toDataURL("image/jpeg",0.88);}
throw new Error("Notes Scanner image must be a loaded image or safe raster data URL.");}
function buildFileFromDataUrl(doc,src){const match=src.match(RASTER_DATA_URL_PREFIX_RE);if(!match)return null;const rawMime=match[1].toLowerCase();const mime=rawMime==="image/jpg"?"image/jpeg":rawMime;const binary=atob(match[2]);const bytes=new Uint8Array(binary.length);for(let i=0;i<binary.length;i++)bytes[i]=binary.charCodeAt(i);const FileCtor=doc.defaultView?.File??globalThis.File;const BlobCtor=doc.defaultView?.Blob??globalThis.Blob;const DTCtor=doc.defaultView?.DataTransfer??globalThis.DataTransfer;if(typeof FileCtor!=="function"||typeof BlobCtor!=="function"||typeof DTCtor!=="function"){return null;}
const ext=mime==="image/jpeg"?"jpg":mime.split("/")[1];const file=new FileCtor([new BlobCtor([bytes],{type:mime})],`notes.${ext}`,{type:mime});const dt=new DTCtor();dt.items.add(file);return dt.files;}
function syncExpressionRows(doc,list,expressions){const targetCount=Math.max(1,expressions.length);let rows=[...list.querySelectorAll(".expression-row")];if(rows.length===0){throw new Error("plotter #expression-list has no .expression-row template.");}
while(rows.length<targetCount){const template=rows[rows.length-1];const cloned=template.cloneNode(true);list.append(cloned);rows=[...list.querySelectorAll(".expression-row")];}
while(rows.length>targetCount){rows[rows.length-1].remove();rows=[...list.querySelectorAll(".expression-row")];}
rows.forEach((row,i)=>{const id=`expr-${i}`;const label=row.querySelector("label");const input=row.querySelector("input");const removeBtn=row.querySelector(".remove-expr");if(!input){throw new Error(`plotter expression row ${i+1} is missing an <input>.`);}
input.id=id;input.value=expressions[i]??"";if(label){label.htmlFor=id;if(typeof doc.createElement==="function"&&typeof label.replaceChildren==="function"){const sub=doc.createElement("sub");sub.textContent=String(i+1);label.replaceChildren("f",sub);}else{label.textContent=`f${i+1}`;}}
if(removeBtn){removeBtn.setAttribute("aria-label",`Remove f${i+1}`);}});}
function readMath(appId,doc){assertValidContext(appId,doc);if(appId==="matrix"){const textarea=requireEl(doc,"matrix-text","matrix");const opInput=doc.querySelector('[name="op"]:checked');const op=opInput?.value??"rref";return validateRecord({version:RECORD_VERSION,type:"matrix",data:{text:String(textarea.value??""),op},});}
if(appId==="plotter"){const modeInput=doc.querySelector('[name="mode"]:checked');const mode=modeInput?.value??"2d";const inputs=[...doc.querySelectorAll(".expression-row input")];if(inputs.length===0){throw new Error("plotter document has no expression inputs.");}
const expressions=inputs.map((input)=>String(input.value??"").trim()).filter(Boolean);const ranges=["x-min","x-max","y-min","y-max"].map((id)=>readNumberInput(doc,id));const plotEl=requireEl(doc,"plot","plotter");const data={expressions,mode,ranges};if(plotEl.dataset?.points){try{data.points=JSON.parse(plotEl.dataset.points);}catch{throw new Error("plotter stored points data is corrupt.");}}
return validateRecord({version:RECORD_VERSION,type:"function",data,});}
if(appId==="latex"){const source=requireEl(doc,"latex-source","latex");return validateRecord({version:RECORD_VERSION,type:"note",data:{text:String(source.value??"")},});}
if(appId==="math-lab"){const lab=requireMathLabBridge(doc,"readState");const state=validateMathLabState(lab.readState());return validateRecord({version:RECORD_VERSION,type:"experiment",data:{appId:"math-lab",state},});}
const scanText=requireEl(doc,"scan-text","scanner");const text=String(scanText.value??"");if(text.trim().length>0){return validateRecord({version:RECORD_VERSION,type:"note",data:{text},});}
const scanImage=requireEl(doc,"scan-image","scanner");const scanPreview=doc.getElementById("scan-preview");if((scanPreview&&scanPreview.hidden)||!scanImage.src){throw new Error("Notes Scanner has no recognized text or loaded image.");}
const src=imageElementToDataUrl(doc,scanImage);if(!src){throw new Error("Notes Scanner has no recognized text or loaded image.");}
return validateRecord({version:RECORD_VERSION,type:"image",data:{src},});}
async function writeMath(appId,doc,record){assertValidContext(appId,doc);const adapted=convertRecord(record,appId);if(appId==="math-lab"){validateMathLabState(adapted.data.state);}
await waitUntilReady(doc);if(appId==="matrix"){const textarea=requireEl(doc,"matrix-text","matrix");const radios=[...doc.querySelectorAll('[name="op"]')];let matched=null;for(const radio of radios){radio.checked=radio.value===adapted.data.op;if(radio.checked)matched=radio;}
if(!matched){throw new Error(`Matrix operation "${adapted.data.op}" control not found in document.`);}
textarea.value=adapted.data.text;const errorEl=doc.getElementById("matrix-error");if(errorEl)errorEl.textContent="";textarea.dispatchEvent?.(makeEvent(doc,"input",{bubbles:true}));matched.dispatchEvent?.(makeEvent(doc,"change",{bubbles:true}));doc.getElementById("matrix-form")?.dispatchEvent?.(makeEvent(doc,"submit",{bubbles:true,cancelable:true}),);return adapted;}
if(appId==="plotter"){const list=requireEl(doc,"expression-list","plotter");const plotEl=requireEl(doc,"plot","plotter");const rangeEls=["x-min","x-max","y-min","y-max"].map((id)=>requireEl(doc,id,"plotter"),);const modeRadios=[...doc.querySelectorAll('[name="mode"]')];let matchedMode=null;for(const radio of modeRadios){radio.checked=radio.value===adapted.data.mode;if(radio.checked)matchedMode=radio;}
if(!matchedMode){throw new Error(`Plotter mode "${adapted.data.mode}" control not found in document.`);}
syncExpressionRows(doc,list,adapted.data.expressions);rangeEls.forEach((el,i)=>{el.value=String(adapted.data.ranges[i]);});const dataset=ensureDataset(plotEl);if(adapted.data.points?.length){dataset.points=JSON.stringify(adapted.data.points);}else{delete dataset.points;}
dataset.plotRevision=String((Number(dataset.plotRevision)||0)+1);const errorEl=doc.getElementById("plot-error");if(errorEl)errorEl.textContent="";doc.dispatchEvent?.(makeCustomEvent(doc,"christopia:plot-update"));return adapted;}
if(appId==="latex"){const source=requireEl(doc,"latex-source","latex");source.value=adapted.data.text;const preview=doc.getElementById("latex-preview");if(preview){preview.textContent=adapted.data.text;if(typeof doc.defaultView?.renderMathInElement==="function"){doc.defaultView.renderMathInElement(preview,{delimiters:[{left:"$$",right:"$$",display:true},{left:"\\[",right:"\\]",display:true},{left:"$",right:"$",display:false},{left:"\\(",right:"\\)",display:false},],throwOnError:false,});}}
source.dispatchEvent?.(makeEvent(doc,"input",{bubbles:true}));return adapted;}
if(appId==="math-lab"){const state=validateMathLabState(adapted.data.state);const lab=requireMathLabBridge(doc,"writeState");await lab.writeState({...state});return validateRecord({version:RECORD_VERSION,type:"experiment",data:{appId:"math-lab",state},});}
if(adapted.type==="note"){const scanText=requireEl(doc,"scan-text","scanner");scanText.value=adapted.data.text;scanText.dispatchEvent?.(makeEvent(doc,"input",{bubbles:true}));return adapted;}
const scanImage=requireEl(doc,"scan-image","scanner");const scanPreview=doc.getElementById("scan-preview");const fileInput=doc.getElementById("scan-file");const scanText=doc.getElementById("scan-text");if(scanText)scanText.value="";const beforeSrc=scanImage.src;let updatedFromInput=false;const files=fileInput?buildFileFromDataUrl(doc,adapted.data.src):null;if(fileInput&&files){try{fileInput.files=files;fileInput.dispatchEvent?.(makeEvent(doc,"change",{bubbles:true}));updatedFromInput=Boolean(scanImage.src&&scanImage.src!==beforeSrc);}catch{updatedFromInput=false;}}
if(!updatedFromInput){scanImage.src=adapted.data.src;}
if(scanPreview)scanPreview.hidden=false;const dataset=ensureDataset(scanImage);dataset.recordSrc=adapted.data.src;dataset.recordForSrc=scanImage.src;if(typeof scanImage.decode==="function"){await Promise.race([scanImage.decode().catch(()=>{}),new Promise((resolve)=>setTimeout(resolve,500)),]);}
return adapted;}
Object.defineProperties(__exp,{"MATH_APPS":{enumerable:true,get:()=>MATH_APPS},"readMath":{enumerable:true,get:()=>readMath},"writeMath":{enumerable:true,get:()=>writeMath}});});
const __cEntry=__cReq("apps/mathematics/math-documents.js");
export const MATH_APPS=__cEntry.MATH_APPS,readMath=__cEntry.readMath,writeMath=__cEntry.writeMath;
