const __cReg=(globalThis.__christopiaModules??=Object.create(null));const __cDef=(id,fn)=>{if(!__cReg[id])__cReg[id]={fn,exp:null};};const __cReq=(id)=>{const m=__cReg[id];if(!m)throw new Error("Missing bundled module: "+id);if(!m.exp){m.exp=Object.create(null);m.fn(m.exp,__cReq);}return m.exp;};
__cDef("shared/utilities/guards.js",(__exp,__cReq)=>{const FORBIDDEN_KEYS=new Set(["__proto__","constructor","prototype"]);function isPlainObject(value,{rejectForbiddenKeys=false,crossRealm=false}={}){if(value===null||typeof value!=="object"||Array.isArray(value))return false;const proto=Object.getPrototypeOf(value);const validProto=crossRealm?proto===null||Object.getPrototypeOf(proto)===null:proto===Object.prototype||proto===null;if(!validProto)return false;if(rejectForbiddenKeys){for(const key of Object.keys(value)){if(FORBIDDEN_KEYS.has(key))return false;}}
return true;}
function isLoopbackHostname(hostname){if(typeof hostname!=="string")return false;const lower=hostname.toLowerCase();if(lower==="localhost"||lower==="::1"||lower==="[::1]")return true;const ipv4=/^127\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(lower);if(!ipv4)return false;return Number(ipv4[1])<=255&&Number(ipv4[2])<=255&&Number(ipv4[3])<=255;}
function validateToken(rawToken,{message="Bearer token is required.",createError}={},){if(typeof rawToken!=="string"||rawToken.trim().length===0){throw createError?createError(message):new Error(message);}
if(/[\r\n]/.test(rawToken)){const crlfMessage="Token must not contain CR or LF characters.";throw createError?createError(crlfMessage):new Error(crlfMessage);}
return rawToken.trim();}
function generateMutationId(prefix=""){let id;if(typeof globalThis.crypto?.randomUUID==="function"){id=globalThis.crypto.randomUUID();}else if(typeof globalThis.crypto?.getRandomValues==="function"){const bytes=globalThis.crypto.getRandomValues(new Uint8Array(16));bytes[6]=(bytes[6]&0x0f)|0x40;bytes[8]=(bytes[8]&0x3f)|0x80;const hex=Array.from(bytes,(b)=>b.toString(16).padStart(2,"0")).join("");id=`${hex.slice(0,8)}-${hex.slice(8,12)}-${hex.slice(12,16)}-${hex.slice(16,20)}-${hex.slice(20)}`;}else{id=`${Date.now().toString(36)}-${Math.random().toString(36).slice(2,10)}`;}
return prefix?`${prefix}${id}`:id;}
Object.defineProperties(__exp,{"FORBIDDEN_KEYS":{enumerable:true,get:()=>FORBIDDEN_KEYS},"isPlainObject":{enumerable:true,get:()=>isPlainObject},"isLoopbackHostname":{enumerable:true,get:()=>isLoopbackHostname},"validateToken":{enumerable:true,get:()=>validateToken},"generateMutationId":{enumerable:true,get:()=>generateMutationId}});});
__cDef("apps/arcade/challenges.js",(__exp,__cReq)=>{const{isPlainObject}=__cReq("shared/utilities/guards.js");const CHALLENGE_IDS=Object.freeze(["math","code"]);const VERSION=1;const MATH_MAX_LEVEL=5;const CODE_MAX_LEVEL=5;const MAX_MESSAGE_LEN=240;const MAX_FEEDBACK_LEN=320;const MAX_EXPLANATION_LEN=400;const MAX_HINT_LEN=200;const MAX_TITLE_LEN=80;const MAX_PROMPT_LEN=320;const MAX_INPUT_LEN=32;const MAX_PROGRAM_LEN=1024;const MAX_PROGRAM_LINES=60;const MAX_REPEAT_COUNT=20;const MAX_NESTING_DEPTH=4;const MAX_CODE_STEPS=200;const DIRS=Object.freeze([{dx:0,dy:-1},{dx:1,dy:0},{dx:0,dy:1},{dx:-1,dy:0},]);const VALID_CATEGORIES=new Set(["sequence","geometry","number","logic","challenge"]);const VALID_FEEDBACK_KINDS=new Set(["info","success","error","hint"]);const VALID_TRACE_CMDS=new Set(["START","MOVE","LEFT","RIGHT","WAIT"]);function normalizeSeed(seed){if(typeof seed!=="number"||!Number.isFinite(seed))return 1;return(Math.trunc(seed)>>>0)||1;}
function nextUint32(state){let t=(state.rngState+0x6d2b79f5)>>>0;state.rngState=t;t=Math.imul(t^(t>>>15),t|1);t^=t+Math.imul(t^(t>>>7),t|61);return(t^(t>>>14))>>>0;}
function randInt(state,min,max){const span=max-min+1;return min+(nextUint32(state)%span);}
function clampText(text,maxLen){const s=typeof text==="string"?text:String(text??"");return s.length<=maxLen?s:s.slice(0,maxLen);}
function isIntInRange(value,min,max){return typeof value==="number"&&Number.isInteger(value)&&value>=min&&value<=max;}
function setFeedback(state,kind,text,explanation){const clampedText=clampText(text,MAX_FEEDBACK_LEN);state.message=clampText(clampedText,MAX_MESSAGE_LEN);state.lastFeedback={kind,text:clampedText,};if(typeof explanation==="string"&&explanation.length>0){state.lastFeedback.explanation=clampText(explanation,MAX_EXPLANATION_LEN);}}
function generateMathPuzzle(state,level){switch(level){case 1:{const variant=randInt(state,0,2);if(variant===0){const start=randInt(state,2,15);const stepVal=randInt(state,3,12);const terms=[0,1,2,3].map((i)=>start+i*stepVal);const answer=start+4*stepVal;return{category:"sequence",title:"Arithmetic Sequence",prompt:`Find the next number in the sequence: ${terms.join(", ")}, ?`,answer,hints:["Check the difference between each pair of consecutive numbers.",`Each term increases by +${stepVal}.`,],explanation:`Constant difference is +${stepVal}, so ${terms[3]} + ${stepVal} = ${answer}.`,data:{variant:"arithmetic",terms},};}
if(variant===1){const a0=randInt(state,1,9);const d0=randInt(state,2,6);const dd=randInt(state,2,5);const terms=[a0];let diff=d0;for(let i=1;i<5;i++){terms.push(terms[i-1]+diff);diff+=dd;}
const answer=terms[4]+diff;return{category:"sequence",title:"Growing Difference Sequence",prompt:`Find the next number in the sequence: ${terms.join(", ")}, ?`,answer,hints:["Compute the differences between consecutive terms.",`The differences start at +${d0} and grow by +${dd} each step.`,],explanation:`Differences are ${d0}, ${d0+dd}, ${d0+2*dd}, ${d0+3*dd}, so next difference is ${diff}: ${terms[4]} + ${diff} = ${answer}.`,data:{variant:"quadratic",terms},};}
const t0=randInt(state,1,5);const t1=randInt(state,2,7);const k=randInt(state,1,4);const terms=[t0,t1];for(let i=2;i<5;i++){terms.push(terms[i-1]+terms[i-2]+k);}
const answer=terms[4]+terms[3]+k;return{category:"sequence",title:"Shifted Fibonacci Sequence",prompt:`Find the next number in the sequence: ${terms.join(", ")}, ?`,answer,hints:["Compare each term to the sum of the two terms before it.",`Each term equals the sum of the previous two terms plus ${k}.`,],explanation:`Rule: a(n) = a(n-1) + a(n-2) + ${k}. Thus ${terms[3]} + ${terms[4]} + ${k} = ${answer}.`,data:{variant:"recurrence",terms},};}
case 2:{const variant=randInt(state,0,2);if(variant===0){const triples=[[3,4,5],[5,12,13],[8,15,17],[7,24,25],];const base=triples[randInt(state,0,triples.length-1)];const scale=randInt(state,1,3);const a=base[0]*scale;const b=base[1]*scale;const c=base[2]*scale;return{category:"geometry",title:"Right Triangle Hypotenuse",prompt:`A right triangle has legs of length ${a} and ${b}. What is the length of its hypotenuse?`,answer:c,hints:["Use the Pythagorean theorem: a^2 + b^2 = c^2.",`Compute ${a}^2 + ${b}^2 = ${a*a+b*b}, then take the square root.`,],explanation:`c = sqrt(${a}^2 + ${b}^2) = sqrt(${a*a} + ${b*b}) = sqrt(${c*c}) = ${c}.`,data:{shape:"right_triangle",a,b,c:null},};}
if(variant===1){const w=randInt(state,4,12);const diff=randInt(state,2,8);const h=w+diff;const perimeter=2*(w+h);const area=w*h;return{category:"geometry",title:"Rectangle Area",prompt:`A rectangle has perimeter ${perimeter} and its length is ${diff} more than its width. What is its area?`,answer:area,hints:[`Half the perimeter is width + length = ${perimeter/2}.`,`With width w and length w + ${diff}, 2w + ${diff} = ${perimeter/2}, so w = ${w}.`,],explanation:`w + (w + ${diff}) = ${perimeter/2} gives w = ${w} and length = ${h}, so area = ${w} * ${h} = ${area}.`,data:{shape:"rectangle",perimeter,diff},};}
const a1=randInt(state,25,75);const a2=randInt(state,25,80);const a3=180-a1-a2;return{category:"geometry",title:"Triangle Interior Angle",prompt:`Two interior angles of a triangle measure ${a1} degrees and ${a2} degrees. What is the third angle in degrees?`,answer:a3,hints:["The interior angles of any triangle sum to 180 degrees.",`Subtract ${a1} + ${a2} = ${a1+a2} from 180.`,],explanation:`180 - (${a1} + ${a2}) = 180 - ${a1+a2} = ${a3} degrees.`,data:{shape:"triangle_angles",a1,a2},};}
case 3:{const variant=randInt(state,0,1);if(variant===0){const x=randInt(state,4,25);const m=randInt(state,3,9);const b=randInt(state,5,25);const target=m*x+b;return{category:"number",title:"Reverse the Operation",prompt:`I multiply a mystery number by ${m}, then add ${b}, and get ${target}. What is the mystery number?`,answer:x,hints:["Undo the steps in reverse order: subtract first, then divide.",`Compute (${target} - ${b}) / ${m}.`,],explanation:`${target} - ${b} = ${target-b}, and ${target-b} / ${m} = ${x}.`,data:{variant:"linear",m,b,target},};}
const pairs=[[3,5],[4,5],[3,7],];const[m1,m2]=pairs[randInt(state,0,pairs.length-1)];const x=randInt(state,2,m1*m2);const r1=x%m1;const r2=x%m2;return{category:"number",title:"Modular Remainder",prompt:`Find the smallest positive integer x such that x mod ${m1} = ${r1} and x mod ${m2} = ${r2}.`,answer:x,hints:[`List positive integers with remainder ${r2} when divided by ${m2}.`,`Test ${r2===0?m2:r2}, ${(r2===0?m2:r2)+m2}, ... until x mod ${m1} = ${r1}.`,],explanation:`Checking numbers === ${r2} (mod ${m2}) up to ${m1*m2}, ${x} is the smallest positive integer with ${x} mod ${m1} = ${r1}.`,data:{variant:"modular",m1,r1,m2,r2},};}
case 4:{const variant=randInt(state,0,1);if(variant===0){const m=randInt(state,2,7);const c=randInt(state,1,12);const xs=[1,2,3,5];const pairs=xs.slice(0,3).map((x)=>[x,m*x+c]);const queryX=xs[3];const answer=m*queryX+c;const pairStr=pairs.map(([x,y])=>`${x} -> ${y}`).join(", ");return{category:"logic",title:"Function Machine",prompt:`A linear rule maps: ${pairStr}. What output does it give for ${queryX}?`,answer,hints:["Look at how much the output increases when the input increases by 1.",`The rule is f(x) = ${m}x + ${c}.`,],explanation:`Each +1 in x adds ${m} to y, and f(0) = ${c}. So f(${queryX}) = ${m} * ${queryX} + ${c} = ${answer}.`,data:{variant:"function_table",pairs,queryX},};}
const circle=randInt(state,3,14);const square=randInt(state,4,16);const twoCircles=2*circle;const sumBoth=circle+square;return{category:"logic",title:"Symbol Balance",prompt:`If Circle + Circle = ${twoCircles} and Circle + Square = ${sumBoth}, what is the value of Square?`,answer:square,hints:[`Find Circle first by dividing ${twoCircles} by 2.`,`Circle = ${circle}, so Square = ${sumBoth} - ${circle}.`,],explanation:`Circle = ${twoCircles} / 2 = ${circle}. Substituting into Circle + Square = ${sumBoth} gives Square = ${square}.`,data:{variant:"balance",twoCircles,sumBoth},};}
case 5:default:{const variant=randInt(state,0,1);if(variant===0){const n=randInt(state,6,12);const answer=(n*(n-1))/2;return{category:"challenge",title:"Tournament Pairings",prompt:`In a tournament with ${n} players, every player plays each other player exactly once. How many total games are played?`,answer,hints:[`Each of the ${n} players plays ${n-1} opponents, but each game involves 2 players.`,`Use the formula n * (n - 1) / 2 with n = ${n}.`,],explanation:`Total unique pairs = ${n} * ${n-1} / 2 = ${answer} games.`,data:{variant:"handshakes",n},};}
const start=randInt(state,1,5);const count=randInt(state,6,10);const end=start+count-1;const answer=((start+end)*count)/2;return{category:"challenge",title:"Consecutive Sum",prompt:`What is the sum of all integers from ${start} to ${end} inclusive?`,answer,hints:["Pair the first and last numbers: each pair has the same sum.",`There are ${count} numbers with average (${start} + ${end}) / 2.`,],explanation:`Sum = (${start} + ${end}) * ${count} / 2 = ${start+end} * ${count} / 2 = ${answer}.`,data:{variant:"series",start,end,count},};}}}
function makeEmptyGrid(width,height,fill="#"){const grid=[];for(let y=0;y<height;y++){grid.push(new Array(width).fill(fill));}
return grid;}
function gridToTiles(grid){return grid.map((row)=>row.join(""));}
function countGems(tiles){let count=0;for(const row of tiles){for(let i=0;i<row.length;i++){if(row[i]==="*")count++;}}
return count;}
function generateCodeLevel(state,level){switch(level){case 1:{const d1=randInt(state,2,3);const d2=randInt(state,1,2);const width=6;const height=5;const grid=makeEmptyGrid(width,height,"#");const sx=1;const sy=3;for(let x=sx;x<=sx+d1;x++)grid[sy][x]=".";for(let y=sy-d2;y<=sy;y++)grid[y][sx+d1]=".";grid[sy][sx]="S";grid[sy][sx+d1]="*";grid[sy-d2][sx+d1]="G";const tiles=gridToTiles(grid);return{title:"Level 1: First Steps",prompt:`Move the robot East ${d1} tiles to collect the gem (*), turn LEFT, and move ${d2} tile(s) to the goal (G).`,maxLines:20,maxSteps:MAX_CODE_STEPS,parInstructions:d1+1+d2,hints:["Use MOVE to step forward and LEFT to turn 90 degrees counter-clockwise.",`Try ${d1} MOVE commands, then LEFT, then ${d2} MOVE command(s).`,],explanation:`Moving forward ${d1} times reaches the corner gem, LEFT faces North, and ${d2} more MOVE(s) reach G.`,map:{width,height,tiles,totalGems:countGems(tiles)},start:{x:sx,y:sy,dir:1},};}
case 2:{const len=randInt(state,4,5);const width=len+3;const height=5;const grid=makeEmptyGrid(width,height,"#");const sy=2;grid[sy][1]="S";for(let x=2;x<1+len;x++)grid[sy][x]="*";grid[sy][1+len]="G";const tiles=gridToTiles(grid);return{title:"Level 2: Repeat Loop",prompt:`Collect all ${len-1} gems (*) and reach G using a REPEAT loop.`,maxLines:15,maxSteps:MAX_CODE_STEPS,parInstructions:2,hints:["Instead of writing MOVE many times, wrap MOVE inside REPEAT N: ... END.",`The goal G is ${len} tiles East: REPEAT ${len}: MOVE END.`,],explanation:`REPEAT ${len}: executes MOVE ${len} times, collecting every gem and stopping on G.`,map:{width,height,tiles,totalGems:countGems(tiles)},start:{x:1,y:sy,dir:1},};}
case 3:{const steps=randInt(state,2,3);const width=6;const height=6;const grid=makeEmptyGrid(width,height,"#");const sx=1;const sy=1+steps;grid[sy][sx]="S";let cx=sx;let cy=sy;for(let i=0;i<steps;i++){cx+=1;grid[cy][cx]=".";cy-=1;grid[cy][cx]=i===steps-1?"G":"*";}
const tiles=gridToTiles(grid);return{title:"Level 3: Staircase Climb",prompt:`Climb the ${steps}-step staircase to G, collecting every gem (*) along the way.`,maxLines:20,maxSteps:MAX_CODE_STEPS,parInstructions:5,hints:["Each stair step is: MOVE, LEFT, MOVE, RIGHT.",`Wrap those 4 commands in REPEAT ${steps}: ... END.`,],explanation:`Repeating (MOVE, LEFT, MOVE, RIGHT) ${steps} times climbs each step and leaves the robot on G.`,map:{width,height,tiles,totalGems:countGems(tiles)},start:{x:sx,y:sy,dir:1},};}
case 4:{const side=randInt(state,2,3);const width=side+3;const height=side+3;const grid=makeEmptyGrid(width,height,"#");const x1=1;const y1=1;const x2=1+side;const y2=1+side;for(let x=x1;x<=x2;x++)grid[y1][x]=".";for(let y=y1;y<=y2;y++)grid[y][x2]=".";for(let x=x1;x<=x2;x++)grid[y2][x]=".";grid[y1][x1]="S";grid[y1][x2]="*";grid[y2][x2]="*";grid[y2][x1]="G";const tiles=gridToTiles(grid);return{title:"Level 4: Courtyard Loop",prompt:`Walk 3 sides of length ${side} around the courtyard to collect both corner gems (*) and reach G.`,maxLines:20,maxSteps:MAX_CODE_STEPS,parInstructions:4,hints:["You can nest a REPEAT loop inside another REPEAT loop.",`Outer loop: REPEAT 3:, inner loop: REPEAT ${side}: MOVE END, then RIGHT.`,],explanation:`Nesting REPEAT ${side}: MOVE END inside REPEAT 3: with RIGHT traverses all 3 sides cleanly.`,map:{width,height,tiles,totalGems:countGems(tiles)},start:{x:x1,y:y1,dir:1},};}
case 5:default:{const width=7;const height=7;const grid=makeEmptyGrid(width,height,"#");const alt=randInt(state,0,1);for(let x=1;x<=5;x++)grid[1][x]=".";for(let y=1;y<=5;y++)grid[y][5]=".";const gx=alt===0?2:1;for(let x=gx;x<=5;x++)grid[5][x]=".";grid[1][1]="S";grid[1][5]="*";grid[5][5]="*";grid[5][gx]="G";const tiles=gridToTiles(grid);return{title:"Level 5: Sensor Maze",prompt:"Navigate the walled spiral to collect both corner gems (*) and reach G. Try IF_BLOCKED!",maxLines:25,maxSteps:MAX_CODE_STEPS,parInstructions:4,hints:["Use IF_BLOCKED: RIGHT END before MOVE inside a REPEAT loop.","REPEAT 15: IF_BLOCKED: RIGHT END MOVE END works for any corridor length!",],explanation:"Checking IF_BLOCKED: RIGHT END before each MOVE turns the robot automatically at every corner wall until G.",map:{width,height,tiles,totalGems:countGems(tiles)},start:{x:1,y:1,dir:1},};}}}
function parseRoboScript(source,maxLines){if(typeof source!=="string"){return{ok:false,error:"Program must be a string.",ast:[],instructionCount:0};}
if(source.length>MAX_PROGRAM_LEN){return{ok:false,error:`Program exceeds ${MAX_PROGRAM_LEN} characters.`,ast:[],instructionCount:0};}
const rawLines=source.split(/\r?\n/);const stack=[{kind:"ROOT",body:[]}];let nonEmptyLines=0;let instructionCount=0;for(let i=0;i<rawLines.length;i++){const lineNum=i+1;let line=rawLines[i].replace(/(?:#|\/\/).*$/,"").trim();if(!line)continue;nonEmptyLines++;if(nonEmptyLines>maxLines){return{ok:false,error:`Program exceeds ${maxLines} lines.`,ast:[],instructionCount:0};}
const upper=line.toUpperCase();const currentFrame=stack[stack.length-1];if(upper==="END"||upper==="}"){if(stack.length<=1){return{ok:false,error:`Line ${lineNum}: Unexpected END without matching block.`,ast:[],instructionCount:0};}
stack.pop();continue;}
if(upper==="MOVE"||upper==="FORWARD"||upper==="FD"||upper==="STEP"){currentFrame.body.push({type:"CMD",cmd:"MOVE",line:lineNum});instructionCount++;continue;}
if(upper==="LEFT"||upper==="TURN_LEFT"||upper==="TL"){currentFrame.body.push({type:"CMD",cmd:"LEFT",line:lineNum});instructionCount++;continue;}
if(upper==="RIGHT"||upper==="TURN_RIGHT"||upper==="TR"){currentFrame.body.push({type:"CMD",cmd:"RIGHT",line:lineNum});instructionCount++;continue;}
if(upper==="WAIT"||upper==="NOOP"){currentFrame.body.push({type:"CMD",cmd:"WAIT",line:lineNum});instructionCount++;continue;}
const repeatMatch=/^REPEAT\s+(-?\d+)\s*(?::|\{)?$/i.exec(line);if(repeatMatch){if(stack.length>MAX_NESTING_DEPTH){return{ok:false,error:`Line ${lineNum}: Nesting exceeds max depth (${MAX_NESTING_DEPTH}).`,ast:[],instructionCount:0};}
const count=Number(repeatMatch[1]);if(!Number.isInteger(count)||count<1||count>MAX_REPEAT_COUNT){return{ok:false,error:`Line ${lineNum}: REPEAT count must be an integer between 1 and ${MAX_REPEAT_COUNT}.`,ast:[],instructionCount:0,};}
const node={type:"REPEAT",count,body:[],line:lineNum};currentFrame.body.push(node);stack.push({kind:"REPEAT",body:node.body});instructionCount++;continue;}
if(/^IF_BLOCKED\s*(?::|\{)?$/i.test(line)){if(stack.length>MAX_NESTING_DEPTH){return{ok:false,error:`Line ${lineNum}: Nesting exceeds max depth (${MAX_NESTING_DEPTH}).`,ast:[],instructionCount:0};}
const node={type:"IF",cond:"BLOCKED",body:[],line:lineNum};currentFrame.body.push(node);stack.push({kind:"IF",body:node.body});instructionCount++;continue;}
if(/^IF_CLEAR\s*(?::|\{)?$/i.test(line)){if(stack.length>MAX_NESTING_DEPTH){return{ok:false,error:`Line ${lineNum}: Nesting exceeds max depth (${MAX_NESTING_DEPTH}).`,ast:[],instructionCount:0};}
const node={type:"IF",cond:"CLEAR",body:[],line:lineNum};currentFrame.body.push(node);stack.push({kind:"IF",body:node.body});instructionCount++;continue;}
return{ok:false,error:`Line ${lineNum}: Unknown command "${clampText(line,40)}".`,ast:[],instructionCount:0,};}
if(stack.length>1){return{ok:false,error:"Unclosed block: missing END.",ast:[],instructionCount:0};}
if(instructionCount===0){return{ok:false,error:"Program has no instructions.",ast:[],instructionCount:0};}
return{ok:true,error:null,ast:stack[0].body,instructionCount};}
function isAheadBlocked(map,x,y,dir){const{dx,dy}=DIRS[dir];const nx=x+dx;const ny=y+dy;if(nx<0||ny<0||nx>=map.width||ny>=map.height)return true;return map.tiles[ny][nx]==="#";}
function executeRoboScript(codeState,ast){const{map,start,maxSteps}=codeState;const robot={x:start.x,y:start.y,dir:start.dir,gemsCollected:0,collected:[],stepCount:0,};const collectedSet=new Set();const trace=[{x:robot.x,y:robot.y,dir:robot.dir,line:0,cmd:"START"}];let runtimeError=null;let reachedGoalWithAllGems=false;function runBlock(nodes){for(let i=0;i<nodes.length;i++){if(runtimeError||reachedGoalWithAllGems)return;const node=nodes[i];if(node.type==="REPEAT"){for(let r=0;r<node.count;r++){runBlock(node.body);if(runtimeError||reachedGoalWithAllGems)return;}}else if(node.type==="IF"){const blocked=isAheadBlocked(map,robot.x,robot.y,robot.dir);const take=node.cond==="BLOCKED"?blocked:!blocked;if(take){runBlock(node.body);}}else if(node.type==="CMD"){if(robot.stepCount>=maxSteps){runtimeError=`Step limit (${maxSteps}) exceeded.`;return;}
robot.stepCount++;if(node.cmd==="LEFT"){robot.dir=(robot.dir+3)%4;}else if(node.cmd==="RIGHT"){robot.dir=(robot.dir+1)%4;}else if(node.cmd==="MOVE"){if(isAheadBlocked(map,robot.x,robot.y,robot.dir)){runtimeError=`Line ${node.line}: Robot bumped into a wall!`;return;}
robot.x+=DIRS[robot.dir].dx;robot.y+=DIRS[robot.dir].dy;const tile=map.tiles[robot.y][robot.x];if(tile==="*"){const key=`${robot.x},${robot.y}`;if(!collectedSet.has(key)){collectedSet.add(key);robot.collected.push(key);robot.gemsCollected++;}}else if(tile==="G"&&robot.gemsCollected===map.totalGems){reachedGoalWithAllGems=true;}}
trace.push({x:robot.x,y:robot.y,dir:robot.dir,line:node.line,cmd:node.cmd});}}}
runBlock(ast);codeState.robot=robot;codeState.trace=trace;codeState.runtimeError=runtimeError;const onGoal=map.tiles[robot.y][robot.x]==="G";const wonLevel=!runtimeError&&onGoal&&robot.gemsCollected===map.totalGems;return{wonLevel,onGoal,runtimeError};}
function resetCodeRobot(codeState){codeState.robot={x:codeState.start.x,y:codeState.start.y,dir:codeState.start.dir,gemsCollected:0,collected:[],stepCount:0,};codeState.runtimeError=null;codeState.trace=[{x:codeState.start.x,y:codeState.start.y,dir:codeState.start.dir,line:0,cmd:"START"}];}
function initLevelState(state,level){state.level=level;state.levelCleared=false;state.attempts=0;state.hintsUsed=0;if(state.id==="math"){const puzzle=generateMathPuzzle(state,level);state.math={input:"",puzzle,};setFeedback(state,"info",`Level ${level}/${state.maxLevel}: ${puzzle.title}`);}else{const lvl=generateCodeLevel(state,level);state.code={title:lvl.title,prompt:lvl.prompt,program:"",maxLines:lvl.maxLines,maxSteps:lvl.maxSteps,parInstructions:lvl.parInstructions,instructionCount:0,hints:lvl.hints,explanation:lvl.explanation,map:lvl.map,start:lvl.start,robot:{x:lvl.start.x,y:lvl.start.y,dir:lvl.start.dir,gemsCollected:0,collected:[],stepCount:0,},compileError:null,runtimeError:null,trace:[{x:lvl.start.x,y:lvl.start.y,dir:lvl.start.dir,line:0,cmd:"START"}],};setFeedback(state,"info",`${lvl.title}: Write RoboScript and run.`);}}
function create(id,seed=1){if(id!=="math"&&id!=="code"){throw new RangeError(`Invalid challenge id: ${String(id)}. Expected "math" or "code".`);}
const normalized=normalizeSeed(seed);const state={version:VERSION,id,seed:normalized,rngState:normalized,status:"playing",score:0,level:1,maxLevel:id==="math"?MATH_MAX_LEVEL:CODE_MAX_LEVEL,levelCleared:false,attempts:0,totalAttempts:0,hintsUsed:0,totalHintsUsed:0,solvedLevels:[],message:"",lastFeedback:{kind:"info",text:""},};initLevelState(state,1);return state;}
function handleCommonAction(state,action){if(action.type==="restart"){const nextSeed=action.seed!==undefined?normalizeSeed(action.seed):state.seed;state.seed=nextSeed;state.rngState=nextSeed;state.status="playing";state.score=0;state.totalAttempts=0;state.totalHintsUsed=0;state.solvedLevels=[];initLevelState(state,1);return true;}
if(state.status!=="playing"){return true;}
if(action.type==="hint"){const hints=state.id==="math"?state.math.puzzle.hints:state.code.hints;if(state.levelCleared){setFeedback(state,"info","Level already cleared! Dispatch 'next' to continue.");return true;}
if(state.hintsUsed>=hints.length){setFeedback(state,"hint",hints[hints.length-1]);return true;}
const hintText=hints[state.hintsUsed];state.hintsUsed++;state.totalHintsUsed++;setFeedback(state,"hint",`Hint ${state.hintsUsed}/${hints.length}: ${hintText}`);return true;}
if(action.type==="next"){if(!state.levelCleared||state.level>=state.maxLevel){return true;}
initLevelState(state,state.level+1);return true;}
if(action.type==="retry"){if(state.levelCleared){setFeedback(state,"info","Level already cleared! Dispatch 'next' to continue.");return true;}
if(state.id==="math"){state.math.input="";setFeedback(state,"info",`Retry Level ${state.level}: ${state.math.puzzle.title}`);}else{if(action.clearProgram===true){state.code.program="";state.code.instructionCount=0;state.code.compileError=null;}
resetCodeRobot(state.code);setFeedback(state,"info",`Robot reset for ${state.code.title}.`);}
return true;}
return false;}
function handleMathAction(state,action){if(state.status!=="playing")return state;if(action.type==="setInput"){state.math.input=clampText(action.value??"",MAX_INPUT_LEN);return state;}
if(action.type==="submit"){if(state.levelCleared){setFeedback(state,"info","Level already cleared! Dispatch 'next' to continue.");return state;}
const raw=action.answer!==undefined?String(action.answer):state.math.input;const trimmed=raw.trim();state.math.input=clampText(trimmed,MAX_INPUT_LEN);if(!/^-?\d+$/.test(trimmed)){setFeedback(state,"error","Please enter a valid integer answer.");return state;}
const parsed=Number(trimmed);if(!Number.isSafeInteger(parsed)){setFeedback(state,"error","Answer is out of integer range.");return state;}
state.attempts++;state.totalAttempts++;const puzzle=state.math.puzzle;if(parsed===puzzle.answer){state.levelCleared=true;if(!state.solvedLevels.includes(state.level)){state.solvedLevels.push(state.level);}
const gained=Math.max(25,100-(state.attempts-1)*15-state.hintsUsed*20);state.score+=gained;if(state.level>=state.maxLevel){state.status="won";setFeedback(state,"success",`All ${state.maxLevel} math puzzles solved! Final score: ${state.score}.`,puzzle.explanation);}else{setFeedback(state,"success",`Correct (+${gained} pts)! Dispatch 'next' for Level ${state.level+1}.`,puzzle.explanation);}}else{const relation=parsed<puzzle.answer?"too low":"too high";setFeedback(state,"error",`Not quite (${parsed} is ${relation}). Try again!`);}
return state;}
return state;}
function handleCodeAction(state,action){if(state.status!=="playing")return state;if(action.type==="setProgram"){const src=typeof action.code==="string"?action.code:"";state.code.program=clampText(src,MAX_PROGRAM_LEN);if(src.length>MAX_PROGRAM_LEN){state.code.compileError=`Program exceeds ${MAX_PROGRAM_LEN} characters.`;state.code.instructionCount=0;setFeedback(state,"error",state.code.compileError);return state;}
if(!src.trim()){state.code.compileError=null;state.code.instructionCount=0;return state;}
const parsed=parseRoboScript(state.code.program,state.code.maxLines);state.code.compileError=parsed.error?clampText(parsed.error,MAX_MESSAGE_LEN):null;state.code.instructionCount=parsed.instructionCount;if(!parsed.ok){setFeedback(state,"error",state.code.compileError);}else{setFeedback(state,"info",`Compiled ${parsed.instructionCount} instruction(s). Ready to run.`);}
return state;}
if(action.type==="run"){if(state.levelCleared){setFeedback(state,"info","Level already cleared! Dispatch 'next' to continue.");return state;}
if(action.code!==undefined){if(typeof action.code!=="string"){state.code.compileError="Program must be a string.";setFeedback(state,"error",state.code.compileError);return state;}
if(action.code.length>MAX_PROGRAM_LEN){state.code.program=clampText(action.code,MAX_PROGRAM_LEN);state.code.compileError=`Program exceeds ${MAX_PROGRAM_LEN} characters.`;state.code.instructionCount=0;setFeedback(state,"error",state.code.compileError);return state;}
state.code.program=action.code;}
state.attempts++;state.totalAttempts++;resetCodeRobot(state.code);const parsed=parseRoboScript(state.code.program,state.code.maxLines);state.code.compileError=parsed.error?clampText(parsed.error,MAX_MESSAGE_LEN):null;state.code.instructionCount=parsed.instructionCount;if(!parsed.ok){setFeedback(state,"error",state.code.compileError);return state;}
const result=executeRoboScript(state.code,parsed.ast);if(result.wonLevel){state.levelCleared=true;if(!state.solvedLevels.includes(state.level)){state.solvedLevels.push(state.level);}
const parBonus=parsed.instructionCount<=state.code.parInstructions?25:0;const gained=Math.max(25,100+parBonus-(state.attempts-1)*10-state.hintsUsed*20);state.score+=gained;if(state.level>=state.maxLevel){state.status="won";setFeedback(state,"success",`All ${state.maxLevel} RoboScript levels solved! Final score: ${state.score}.`,state.code.explanation);}else{setFeedback(state,"success",`Goal reached (+${gained} pts)! Dispatch 'next' for Level ${state.level+1}.`,state.code.explanation);}}else if(result.runtimeError){state.code.runtimeError=clampText(result.runtimeError,MAX_MESSAGE_LEN);setFeedback(state,"error",state.code.runtimeError);}else if(result.onGoal&&state.code.robot.gemsCollected<state.code.map.totalGems){setFeedback(state,"error",`Reached goal, but collected ${state.code.robot.gemsCollected}/${state.code.map.totalGems} gems!`);}else{setFeedback(state,"error",`Stopped at (${state.code.robot.x}, ${state.code.robot.y}) without reaching the goal G.`);}
return state;}
return state;}
function step(state,action){if(!validate(state)||!isPlainObject(action)||typeof action.type!=="string"){return state;}
if(handleCommonAction(state,action)){return state;}
if(state.id==="math"){return handleMathAction(state,action);}
return handleCodeAction(state,action);}
function validate(state){if(!isPlainObject(state))return false;if(state.version!==VERSION)return false;if(state.id!=="math"&&state.id!=="code")return false;if(!isIntInRange(state.seed,0,0xffffffff))return false;if(!isIntInRange(state.rngState,0,0xffffffff))return false;if(state.status!=="playing"&&state.status!=="won")return false;const expectedMax=state.id==="math"?MATH_MAX_LEVEL:CODE_MAX_LEVEL;if(state.maxLevel!==expectedMax)return false;if(!isIntInRange(state.level,1,state.maxLevel))return false;if(!isIntInRange(state.score,0,1_000_000))return false;if(typeof state.levelCleared!=="boolean")return false;if(!isIntInRange(state.attempts,0,100_000))return false;if(!isIntInRange(state.totalAttempts,0,1_000_000))return false;if(!isIntInRange(state.hintsUsed,0,10))return false;if(!isIntInRange(state.totalHintsUsed,0,100))return false;if(!Array.isArray(state.solvedLevels)||state.solvedLevels.length>state.maxLevel)return false;const seenLevels=new Set();for(const lvl of state.solvedLevels){if(!isIntInRange(lvl,1,state.maxLevel)||seenLevels.has(lvl))return false;seenLevels.add(lvl);}
if(typeof state.message!=="string"||state.message.length>MAX_MESSAGE_LEN)return false;if(!isPlainObject(state.lastFeedback))return false;if(!VALID_FEEDBACK_KINDS.has(state.lastFeedback.kind))return false;if(typeof state.lastFeedback.text!=="string"||state.lastFeedback.text.length>MAX_FEEDBACK_LEN)return false;if(state.lastFeedback.explanation!==undefined&&(typeof state.lastFeedback.explanation!=="string"||state.lastFeedback.explanation.length>MAX_EXPLANATION_LEN)){return false;}
if(state.id==="math"){if(state.code!==undefined)return false;const m=state.math;if(!isPlainObject(m))return false;if(typeof m.input!=="string"||m.input.length>MAX_INPUT_LEN)return false;const p=m.puzzle;if(!isPlainObject(p))return false;if(!VALID_CATEGORIES.has(p.category))return false;if(typeof p.title!=="string"||p.title.length===0||p.title.length>MAX_TITLE_LEN)return false;if(typeof p.prompt!=="string"||p.prompt.length===0||p.prompt.length>MAX_PROMPT_LEN)return false;if(typeof p.answer!=="number"||!Number.isSafeInteger(p.answer))return false;if(!Array.isArray(p.hints)||p.hints.length<1||p.hints.length>4)return false;for(const h of p.hints){if(typeof h!=="string"||h.length>MAX_HINT_LEN)return false;}
if(typeof p.explanation!=="string"||p.explanation.length>MAX_EXPLANATION_LEN)return false;if(!isPlainObject(p.data))return false;return true;}
if(state.math!==undefined)return false;const c=state.code;if(!isPlainObject(c))return false;if(typeof c.title!=="string"||c.title.length===0||c.title.length>MAX_TITLE_LEN)return false;if(typeof c.prompt!=="string"||c.prompt.length===0||c.prompt.length>MAX_PROMPT_LEN)return false;if(typeof c.program!=="string"||c.program.length>MAX_PROGRAM_LEN)return false;if(!isIntInRange(c.maxLines,1,MAX_PROGRAM_LINES))return false;if(!isIntInRange(c.maxSteps,1,500))return false;if(!isIntInRange(c.parInstructions,1,MAX_PROGRAM_LINES))return false;if(!isIntInRange(c.instructionCount,0,MAX_PROGRAM_LINES))return false;if(!Array.isArray(c.hints)||c.hints.length<1||c.hints.length>4)return false;for(const h of c.hints){if(typeof h!=="string"||h.length>MAX_HINT_LEN)return false;}
if(typeof c.explanation!=="string"||c.explanation.length>MAX_EXPLANATION_LEN)return false;const map=c.map;if(!isPlainObject(map))return false;if(!isIntInRange(map.width,3,16)||!isIntInRange(map.height,3,16))return false;if(!Array.isArray(map.tiles)||map.tiles.length!==map.height)return false;let gemCount=0;for(const row of map.tiles){if(typeof row!=="string"||row.length!==map.width)return false;for(let i=0;i<row.length;i++){const ch=row[i];if(ch!=="."&&ch!=="#"&&ch!=="S"&&ch!=="G"&&ch!=="*")return false;if(ch==="*")gemCount++;}}
if(map.totalGems!==gemCount)return false;const start=c.start;if(!isPlainObject(start))return false;if(!isIntInRange(start.x,0,map.width-1)||!isIntInRange(start.y,0,map.height-1))return false;if(!isIntInRange(start.dir,0,3))return false;if(map.tiles[start.y][start.x]==="#")return false;const robot=c.robot;if(!isPlainObject(robot))return false;if(!isIntInRange(robot.x,0,map.width-1)||!isIntInRange(robot.y,0,map.height-1))return false;if(!isIntInRange(robot.dir,0,3))return false;if(!isIntInRange(robot.gemsCollected,0,map.totalGems))return false;if(!Array.isArray(robot.collected)||robot.collected.length!==robot.gemsCollected)return false;for(const key of robot.collected){if(typeof key!=="string"||key.length>16)return false;}
if(!isIntInRange(robot.stepCount,0,c.maxSteps))return false;if(c.compileError!==null&&(typeof c.compileError!=="string"||c.compileError.length>MAX_MESSAGE_LEN)){return false;}
if(c.runtimeError!==null&&(typeof c.runtimeError!=="string"||c.runtimeError.length>MAX_MESSAGE_LEN)){return false;}
if(!Array.isArray(c.trace)||c.trace.length===0||c.trace.length>c.maxSteps+1)return false;for(const frame of c.trace){if(!isPlainObject(frame))return false;if(!isIntInRange(frame.x,0,map.width-1)||!isIntInRange(frame.y,0,map.height-1))return false;if(!isIntInRange(frame.dir,0,3))return false;if(!isIntInRange(frame.line,0,MAX_PROGRAM_LINES*10))return false;if(typeof frame.cmd!=="string"||!VALID_TRACE_CMDS.has(frame.cmd))return false;}
return true;}
Object.defineProperties(__exp,{"CHALLENGE_IDS":{enumerable:true,get:()=>CHALLENGE_IDS},"create":{enumerable:true,get:()=>create},"step":{enumerable:true,get:()=>step},"validate":{enumerable:true,get:()=>validate}});});
__cDef("apps/arcade/secrets.js",(__exp,__cReq)=>{const{isPlainObject}=__cReq("shared/utilities/guards.js");const VALID_IDS=new Set(["secret","bonus"]);const VALID_ACTIONS=new Set(["up","down","left","right","interact"]);const VALID_STATUSES=new Set(["playing","won","lost"]);const VALID_FACINGS=new Set(["up","down","left","right"]);const MAX_BOARD_SIZE=8;const MAX_LOG=8;const MAX_MESSAGE_LEN=240;const SECRET_SIZE=5;const BONUS_SIZE=7;const BONUS_MAX_HP=3;const BONUS_MAX_TURNS=40;const BONUS_PARCEL_COUNT=4;const BONUS_DEBRIS_COUNT=5;const DIR_DELTAS={up:{dx:0,dy:-1},down:{dx:0,dy:1},left:{dx:-1,dy:0},right:{dx:1,dy:0},};function normalizeSeed(seed){if(typeof seed!=="number"||!Number.isFinite(seed))return 1;return(Math.trunc(seed)>>>0)||1;}
function nextRandom(state){let t=(state.rngState+0x6d2b79f5)>>>0;state.rngState=t;t=Math.imul(t^(t>>>15),t|1);t^=t+Math.imul(t^(t>>>7),t|61);return((t^(t>>>14))>>>0)/4294967296;}
function randInt(state,min,max){return min+Math.floor(nextRandom(state)*(max-min+1));}
function clampText(text){const s=String(text??"");return s.length<=MAX_MESSAGE_LEN?s:s.slice(0,MAX_MESSAGE_LEN-3)+"...";}
function setMessage(state,text){const msg=clampText(text);state.message=msg;if(!Array.isArray(state.log))state.log=[];if(msg.length>0&&state.log[state.log.length-1]!==msg){state.log.push(msg);if(state.log.length>MAX_LOG){state.log.splice(0,state.log.length-MAX_LOG);}}}
function toggleCross(grid,cx,cy,width,height){const offsets=[[0,0],[0,-1],[0,1],[-1,0],[1,0],];for(const[dx,dy]of offsets){const nx=cx+dx;const ny=cy+dy;if(nx>=0&&nx<width&&ny>=0&&ny<height){grid[ny][nx]=grid[ny][nx]===1?0:1;}}}
function countLitStars(grid){let count=0;for(const row of grid){for(const cell of row){if(cell===1)count+=1;}}
return count;}
function createSecretState(seed){const normSeed=normalizeSeed(seed);const state={version:1,id:"secret",seed:normSeed,rngState:normSeed,turn:0,score:0,status:"playing",message:"",board:{width:SECRET_SIZE,height:SECRET_SIZE},cursor:{x:Math.floor(SECRET_SIZE/2),y:Math.floor(SECRET_SIZE/2)},grid:Array.from({length:SECRET_SIZE},()=>Array(SECRET_SIZE).fill(1)),litCount:SECRET_SIZE*SECRET_SIZE,togglesUsed:0,maxToggles:12,log:[],};const k=randInt(state,4,7);const totalCells=SECRET_SIZE*SECRET_SIZE;const indices=Array.from({length:totalCells},(_,i)=>i);for(let i=indices.length-1;i>0;i--){const j=randInt(state,0,i);const tmp=indices[i];indices[i]=indices[j];indices[j]=tmp;}
for(let i=0;i<k;i++){const idx=indices[i];const x=idx%SECRET_SIZE;const y=Math.floor(idx/SECRET_SIZE);toggleCross(state.grid,x,y,SECRET_SIZE,SECRET_SIZE);}
state.litCount=countLitStars(state.grid);if(state.litCount===totalCells){toggleCross(state.grid,0,0,SECRET_SIZE,SECRET_SIZE);state.litCount=countLitStars(state.grid);}
state.maxToggles=k+6;setMessage(state,"Align the constellation: light all 25 stars.");return state;}
function stepSecret(state,action){const{width,height}=state.board;if(action!=="interact"){const{dx,dy}=DIR_DELTAS[action];const nx=state.cursor.x+dx;const ny=state.cursor.y+dy;if(nx<0||nx>=width||ny<0||ny>=height){setMessage(state,"Edge of star chart.");return state;}
state.cursor.x=nx;state.cursor.y=ny;return state;}
toggleCross(state.grid,state.cursor.x,state.cursor.y,width,height);state.turn+=1;state.togglesUsed+=1;state.litCount=countLitStars(state.grid);if(state.litCount===width*height){state.status="won";const bonus=Math.max(0,state.maxToggles-state.togglesUsed)*15;state.score+=100+bonus;setMessage(state,"Constellation aligned! All stars shine bright.");return state;}
if(state.togglesUsed>=state.maxToggles){state.status="lost";setMessage(state,"Out of starlight charges! The constellation fades.");return state;}
const remaining=state.maxToggles-state.togglesUsed;setMessage(state,`Toggled (${state.cursor.x},${state.cursor.y}). ${state.litCount}/${width*height} lit, ${remaining} charges left.`);return state;}
function createBonusState(seed){const normSeed=normalizeSeed(seed);const startX=0;const startY=Math.floor(BONUS_SIZE/2);const state={version:1,id:"bonus",seed:normSeed,rngState:normSeed,turn:0,score:0,status:"playing",message:"",board:{width:BONUS_SIZE,height:BONUS_SIZE},cursor:{x:startX,y:startY},courier:{x:startX,y:startY,hp:BONUS_MAX_HP,maxHp:BONUS_MAX_HP,facing:"right",sprite:"courier_ship",},turnsLeft:BONUS_MAX_TURNS,maxTurns:BONUS_MAX_TURNS,parcels:[],debris:[],log:[],};const occupied=new Set([`${startX},${startY}`]);const candidates=[];for(let y=0;y<BONUS_SIZE;y++){for(let x=0;x<BONUS_SIZE;x++){if(!occupied.has(`${x},${y}`)){candidates.push({x,y});}}}
for(let i=candidates.length-1;i>0;i--){const j=randInt(state,0,i);const tmp=candidates[i];candidates[i]=candidates[j];candidates[j]=tmp;}
let cursorIdx=0;for(let i=0;i<BONUS_PARCEL_COUNT;i++){const pos=candidates[cursorIdx++];state.parcels.push({id:`parcel_${i+1}`,x:pos.x,y:pos.y,collected:false,sprite:"parcel_crate",});}
const driftDirs=[{dx:1,dy:0},{dx:-1,dy:0},{dx:0,dy:1},{dx:0,dy:-1},];for(let i=0;i<BONUS_DEBRIS_COUNT;i++){const pos=candidates[cursorIdx++];const dir=driftDirs[randInt(state,0,driftDirs.length-1)];state.debris.push({id:`debris_${i+1}`,x:pos.x,y:pos.y,dx:dir.dx,dy:dir.dy,sprite:"debris_rock",});}
setMessage(state,`Collect all ${BONUS_PARCEL_COUNT} parcels while dodging drifting debris.`);return state;}
function stepBonus(state,action){const{width,height}=state.board;const c=state.courier;let steppedIntoDebris=false;if(action==="interact"){state.turn+=1;state.turnsLeft=Math.max(0,state.turnsLeft-1);}else{c.facing=action;const{dx,dy}=DIR_DELTAS[action];const nx=c.x+dx;const ny=c.y+dy;if(nx<0||nx>=width||ny<0||ny>=height){setMessage(state,"Sector boundary reached.");return state;}
c.x=nx;c.y=ny;state.cursor.x=nx;state.cursor.y=ny;state.turn+=1;state.turnsLeft=Math.max(0,state.turnsLeft-1);if(state.debris.some((d)=>d.x===c.x&&d.y===c.y)){steppedIntoDebris=true;}}
let pickedUp=false;for(const parcel of state.parcels){if(!parcel.collected&&parcel.x===c.x&&parcel.y===c.y){parcel.collected=true;state.score+=50;pickedUp=true;}}
const allCollected=state.parcels.every((p)=>p.collected);if(allCollected&&!steppedIntoDebris){state.status="won";state.score+=100+state.turnsLeft*5+c.hp*25;setMessage(state,"All parcels delivered! Sector cleared.");return state;}
let hitByDrift=false;for(const d of state.debris){d.x=(d.x+d.dx+width)%width;d.y=(d.y+d.dy+height)%height;if(d.x===c.x&&d.y===c.y){hitByDrift=true;}}
if(steppedIntoDebris||hitByDrift){c.hp=Math.max(0,c.hp-1);if(c.hp<=0){state.status="lost";setMessage(state,"Hull breached by space debris!");return state;}}
if(allCollected){state.status="won";state.score+=100+state.turnsLeft*5+c.hp*25;setMessage(state,"All parcels delivered! Sector cleared.");return state;}
if(state.turnsLeft<=0){state.status="lost";setMessage(state,"Out of thruster fuel!");return state;}
const remainingParcels=state.parcels.filter((p)=>!p.collected).length;if(steppedIntoDebris||hitByDrift){setMessage(state,`Debris impact! Hull ${c.hp}/${c.maxHp}. ${remainingParcels} parcels left.`);}else if(pickedUp){setMessage(state,`Parcel collected! ${remainingParcels} remaining.`);}else if(action==="interact"){setMessage(state,`Thrusters stabilized. ${state.turnsLeft} fuel left.`);}else{setMessage(state,`Cruising (${c.x},${c.y}). ${remainingParcels} parcels, ${state.turnsLeft} fuel left.`);}
return state;}
function create(id,seed=1){if(!VALID_IDS.has(id)){throw new Error(`Invalid game id "${id}". Expected "secret" or "bonus".`);}
return id==="secret"?createSecretState(seed):createBonusState(seed);}
function step(state,action){if(!state||state.status!=="playing"||!VALID_ACTIONS.has(action)){return state;}
return state.id==="secret"?stepSecret(state,action):stepBonus(state,action);}
function validate(state){if(!isPlainObject(state))return false;if(state.version!==1)return false;if(!VALID_IDS.has(state.id))return false;if(!Number.isInteger(state.seed)||state.seed<1)return false;if(!Number.isInteger(state.rngState)||state.rngState<0)return false;if(!Number.isInteger(state.turn)||state.turn<0)return false;if(!Number.isInteger(state.score)||state.score<0)return false;if(!VALID_STATUSES.has(state.status))return false;if(typeof state.message!=="string"||state.message.length>MAX_MESSAGE_LEN)return false;if(!isPlainObject(state.board))return false;const{width,height}=state.board;if(!Number.isInteger(width)||width<1||width>MAX_BOARD_SIZE)return false;if(!Number.isInteger(height)||height<1||height>MAX_BOARD_SIZE)return false;if(!isPlainObject(state.cursor))return false;if(!Number.isInteger(state.cursor.x)||state.cursor.x<0||state.cursor.x>=width)return false;if(!Number.isInteger(state.cursor.y)||state.cursor.y<0||state.cursor.y>=height)return false;if(!Array.isArray(state.log)||state.log.length>MAX_LOG)return false;for(const entry of state.log){if(typeof entry!=="string")return false;}
if(state.id==="secret"){if(!Array.isArray(state.grid)||state.grid.length!==height)return false;let counted=0;for(const row of state.grid){if(!Array.isArray(row)||row.length!==width)return false;for(const cell of row){if(cell!==0&&cell!==1)return false;counted+=cell;}}
if(!Number.isInteger(state.litCount)||state.litCount!==counted)return false;if(!Number.isInteger(state.togglesUsed)||state.togglesUsed<0)return false;if(!Number.isInteger(state.maxToggles)||state.maxToggles<1)return false;if(state.togglesUsed>state.maxToggles)return false;return true;}
if(!Number.isInteger(state.turnsLeft)||state.turnsLeft<0)return false;if(!Number.isInteger(state.maxTurns)||state.maxTurns<1)return false;if(state.turnsLeft>state.maxTurns)return false;const c=state.courier;if(!isPlainObject(c))return false;if(!Number.isInteger(c.x)||c.x<0||c.x>=width)return false;if(!Number.isInteger(c.y)||c.y<0||c.y>=height)return false;if(!Number.isInteger(c.hp)||c.hp<0)return false;if(!Number.isInteger(c.maxHp)||c.maxHp<1||c.hp>c.maxHp)return false;if(!VALID_FACINGS.has(c.facing))return false;if(typeof c.sprite!=="string"||c.sprite.length===0)return false;if(!Array.isArray(state.parcels)||state.parcels.length===0||state.parcels.length>16)return false;for(const p of state.parcels){if(!isPlainObject(p))return false;if(typeof p.id!=="string"||p.id.length===0)return false;if(!Number.isInteger(p.x)||p.x<0||p.x>=width)return false;if(!Number.isInteger(p.y)||p.y<0||p.y>=height)return false;if(typeof p.collected!=="boolean")return false;if(typeof p.sprite!=="string"||p.sprite.length===0)return false;}
if(!Array.isArray(state.debris)||state.debris.length>16)return false;for(const d of state.debris){if(!isPlainObject(d))return false;if(typeof d.id!=="string"||d.id.length===0)return false;if(!Number.isInteger(d.x)||d.x<0||d.x>=width)return false;if(!Number.isInteger(d.y)||d.y<0||d.y>=height)return false;if(!Number.isInteger(d.dx)||!Number.isInteger(d.dy))return false;if(Math.abs(d.dx)+Math.abs(d.dy)!==1)return false;if(typeof d.sprite!=="string"||d.sprite.length===0)return false;}
return true;}
Object.defineProperties(__exp,{"create":{enumerable:true,get:()=>create},"step":{enumerable:true,get:()=>step},"validate":{enumerable:true,get:()=>validate}});});
__cDef("apps/arcade/puzzle-view.js",(__exp,__cReq)=>{const{create:createChallenge,step:stepChallenge,validate:validateChallenge}=__cReq("apps/arcade/challenges.js");const{create:createSecret,step:stepSecret,validate:validateSecret}=__cReq("apps/arcade/secrets.js");const ENGINES={math:{create:createChallenge,step:stepChallenge,validate:validateChallenge,group:"challenge",title:"Math Relay",},code:{create:createChallenge,step:stepChallenge,validate:validateChallenge,group:"challenge",title:"RoboScript Lab",},secret:{create:createSecret,step:stepSecret,validate:validateSecret,group:"secret",title:"Starlight Constellation",},bonus:{create:createSecret,step:stepSecret,validate:validateSecret,group:"secret",title:"Orbit Courier",},};const SECRET_HINTS=["Toggling a star flips that star and its 4 orthogonal neighbors (up, down, left, right).","Order does not matter: toggling two stars in any order gives the same constellation.","Never toggle the same star twice—two toggles on the same star cancel out.",];const BONUS_HINTS=["Each asteroid drifts 1 tile in its arrow direction after every move or Hold.","Asteroids wrap around sector edges! Check the edge opposite an arrow before stepping there.","Use Hold (Space / center button) to let drifting debris pass safely without wasting hull.",];function cloneState(value){if(typeof structuredClone==="function"){return structuredClone(value);}
return JSON.parse(JSON.stringify(value));}
function esc(value){return String(value??"").replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;").replace(/'/g,"&#39;");}
function isReducedMotion(){return(typeof window!=="undefined"&&typeof window.matchMedia==="function"&&window.matchMedia("(prefers-reduced-motion: reduce)").matches);}
function completionLabel(state){if(state.id==="math")return"Math Mastery";if(state.id==="code")return"RoboScript Master";if(state.id==="secret"){return state.status==="won"?"Constellation Aligned":"Constellation Faded";}
return state.status==="won"?"Sector Cleared":"Mission Lost";}
function titleIconSvg(id){if(id==="math"){return`<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><rect x="1" y="1" width="14" height="14" rx="2" fill="#dff3ff" stroke="#083b5c"/><path d="M4 5h4M6 3v4M9 11h4M4 11l3-3m0 3l-3-3" stroke="#0b5f8f" stroke-width="1.5" stroke-linecap="round"/></svg>`;}
if(id==="code"){return`<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><rect x="3" y="4" width="10" height="9" fill="#b9e5ff" stroke="#083b5c"/><rect x="5" y="6" width="6" height="3" fill="#0d2238"/><rect x="6" y="7" width="1.5" height="1.5" fill="#5ce8ff"/><rect x="8.5" y="7" width="1.5" height="1.5" fill="#5ce8ff"/><path d="M8 2v2" stroke="#ffe066" stroke-width="1.5"/></svg>`;}
if(id==="secret"){return`<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M8 1l1.8 4.6L14.5 7l-4.7 1.8L8 14l-1.8-5.2L1.5 7l4.7-1.4z" fill="#ffe680" stroke="#fff6cc" stroke-width="0.8"/></svg>`;}
return`<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M8 1.5l4.5 11-4.5-2.3L3.5 12.5z" fill="#7fe7ff" stroke="#ffffff" stroke-width="1"/></svg>`;}
function pixelRobotSvg(dir){const deg=(dir%4)*90;return`<svg class="apz-robot-sprite" style="transform:rotate(${deg}deg)" viewBox="0 0 24 24" aria-label="Robot facing ${["North","East","South","West"][dir%4]}">
    <rect x="9" y="1" width="6" height="3" fill="#ffdf5d"/>
    <rect x="11" y="3" width="2" height="3" fill="#89c4e8"/>
    <rect x="5" y="6" width="14" height="13" fill="#46a5de" stroke="#0b2840" stroke-width="1.5"/>
    <rect x="7" y="8" width="10" height="5" fill="#0d2238"/>
    <rect x="9" y="9" width="2" height="2" fill="#63f2ff"/>
    <rect x="13" y="9" width="2" height="2" fill="#63f2ff"/>
    <rect x="3" y="10" width="2" height="6" fill="#2b6e9e"/>
    <rect x="19" y="10" width="2" height="6" fill="#2b6e9e"/>
    <rect x="8" y="15" width="8" height="2" fill="#bfe9ff"/>
    <rect x="7" y="19" width="4" height="3" fill="#1e496b"/>
    <rect x="13" y="19" width="4" height="3" fill="#1e496b"/>
  </svg>`;}
function gemSvg(){return`<svg class="apz-tile-icon" viewBox="0 0 24 24" aria-hidden="true">
    <polygon points="12,3 20,9 12,21 4,9" fill="#5ce1ff" stroke="#ffffff" stroke-width="1.5"/>
    <polygon points="12,3 16,9 12,21 8,9" fill="#a8f3ff" opacity="0.7"/>
  </svg>`;}
function goalSvg(){return`<svg class="apz-tile-icon" viewBox="0 0 24 24" aria-hidden="true">
    <circle cx="12" cy="12" r="8" fill="#1f9d60" stroke="#9effca" stroke-width="2"/>
    <circle cx="12" cy="12" r="3.5" fill="#e9fff3"/>
  </svg>`;}
function starSvg(lit){if(lit){return`<svg class="apz-star-svg" viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="12" r="9" fill="#ffe57f" opacity="0.22"/>
      <path d="M12 2.5l2.3 6.2 6.2 2.3-6.2 2.3L12 19.5l-2.3-6.2L3.5 11l6.2-2.3z" fill="#ffe885" stroke="#fff9d6" stroke-width="1.2"/>
      <circle cx="12" cy="11" r="2.2" fill="#ffffff"/>
    </svg>`;}
return`<svg class="apz-star-svg" viewBox="0 0 24 24" aria-hidden="true">
    <path d="M12 6l1.4 3.6L17 11l-3.6 1.4L12 16l-1.4-3.6L7 11l3.6-1.4z" fill="#3a5c85" stroke="#6c94c4" stroke-width="1"/>
  </svg>`;}
function courierShipSvg(facing){const angles={up:0,right:90,down:180,left:270};const deg=angles[facing]??90;return`<svg class="apz-sector-svg" style="transform:rotate(${deg}deg)" viewBox="0 0 24 24" aria-hidden="true">
    <polygon points="12,18 9,22 15,22" fill="#ff9e44"/>
    <polygon points="12,2 20,18 12,14.5 4,18" fill="#7fe7ff" stroke="#ffffff" stroke-width="1.2"/>
    <polygon points="12,5.5 14.8,12.5 12,11.5 9.2,12.5" fill="#0d3559"/>
  </svg>`;}
function parcelSvg(){return`<svg class="apz-sector-svg" viewBox="0 0 24 24" aria-hidden="true">
    <rect x="4.5" y="5" width="15" height="14" rx="2" fill="#ffb84d" stroke="#fff0c2" stroke-width="1.4"/>
    <path d="M4.5 11h15M12 5v14" stroke="#7a4400" stroke-width="1.6"/>
    <circle cx="12" cy="11" r="2.2" fill="#5ce8ff"/>
  </svg>`;}
function debrisSvg(){return`<svg class="apz-sector-svg" viewBox="0 0 24 24" aria-hidden="true">
    <polygon points="7,4 16,3 20,10 17,19 8,20 4,13" fill="#8b6b5c" stroke="#d8b8a8" stroke-width="1.4"/>
    <circle cx="10" cy="10" r="2" fill="#5c4338"/>
    <circle cx="15" cy="14" r="1.5" fill="#5c4338"/>
  </svg>`;}
function dirArrow(dx,dy){if(dx===1)return"→";if(dx===-1)return"←";if(dy===1)return"↓";if(dy===-1)return"↑";return"";}
function renderMathVisual(puzzle){const d=puzzle.data||{};if(puzzle.category==="sequence"&&Array.isArray(d.terms)){const items=d.terms.map((t)=>`<span class="apz-seq-term">${esc(t)}</span>`).join("");return`<div class="apz-seq-strip">${items}<span class="apz-seq-term is-unknown">?</span></div>`;}
if(puzzle.category==="geometry"){if(d.shape==="right_triangle"){return`<svg class="apz-math-svg" viewBox="0 0 180 110" aria-label="Right triangle with legs ${esc(d.a)} and ${esc(d.b)}">
        <polygon points="35,90 35,22 145,90" fill="#d3ecfa" stroke="#0b5f8f" stroke-width="2.2"/>
        <polyline points="35,78 47,78 47,90" fill="none" stroke="#0b5f8f" stroke-width="1.6"/>
        <text x="18" y="60" font-size="12" font-weight="bold" fill="#0a1420">${esc(d.a)}</text>
        <text x="86" y="105" font-size="12" font-weight="bold" fill="#0a1420">${esc(d.b)}</text>
        <text x="95" y="50" font-size="13" font-weight="bold" fill="#a04b00">c = ?</text>
      </svg>`;}
if(d.shape==="rectangle"){return`<svg class="apz-math-svg" viewBox="0 0 180 100" aria-label="Rectangle with perimeter ${esc(d.perimeter)}">
        <rect x="30" y="20" width="120" height="58" fill="#d3ecfa" stroke="#0b5f8f" stroke-width="2.2"/>
        <text x="90" y="53" text-anchor="middle" font-size="12" font-weight="bold" fill="#0b5f8f">Area = ?</text>
        <text x="90" y="14" text-anchor="middle" font-size="11" fill="#0a1420">w + ${esc(d.diff)}</text>
        <text x="15" y="53" text-anchor="middle" font-size="11" fill="#0a1420">w</text>
      </svg>`;}
if(d.shape==="triangle_angles"){return`<svg class="apz-math-svg" viewBox="0 0 180 105" aria-label="Triangle with angles ${esc(d.a1)} and ${esc(d.a2)} degrees">
        <polygon points="90,15 24,90 156,90" fill="#d3ecfa" stroke="#0b5f8f" stroke-width="2.2"/>
        <text x="90" y="38" text-anchor="middle" font-size="11" font-weight="bold" fill="#a04b00">?°</text>
        <text x="46" y="83" font-size="11" font-weight="bold" fill="#0a1420">${esc(d.a1)}°</text>
        <text x="115" y="83" font-size="11" font-weight="bold" fill="#0a1420">${esc(d.a2)}°</text>
      </svg>`;}}
if(puzzle.category==="logic"&&d.variant==="function_table"&&Array.isArray(d.pairs)){const rows=d.pairs.map(([x,y])=>`<tr><td>${esc(x)}</td><td>${esc(y)}</td></tr>`).join("");return`<table class="apz-math-table" aria-label="Function mapping table">
      <thead><tr><th>x</th><th>f(x)</th></tr></thead>
      <tbody>${rows}<tr><td><strong>${esc(d.queryX)}</strong></td><td><strong>?</strong></td></tr></tbody>
    </table>`;}
if(puzzle.category==="logic"&&d.variant==="balance"){return`<div class="apz-seq-strip">
      <span class="apz-seq-term">● + ● = ${esc(d.twoCircles)}</span>
      <span class="apz-seq-term">● + ■ = ${esc(d.sumBoth)}</span>
      <span class="apz-seq-term is-unknown">■ = ?</span>
    </div>`;}
if(puzzle.category==="number"&&d.variant==="linear"){return`<div class="apz-seq-strip">
      <span class="apz-seq-term is-unknown">?</span>
      <span class="apz-seq-term">× ${esc(d.m)} + ${esc(d.b)} = ${esc(d.target)}</span>
    </div>`;}
if(puzzle.category==="number"&&d.variant==="modular"){return`<div class="apz-seq-strip">
      <span class="apz-seq-term">x mod ${esc(d.m1)} = ${esc(d.r1)}</span>
      <span class="apz-seq-term">x mod ${esc(d.m2)} = ${esc(d.r2)}</span>
    </div>`;}
if(puzzle.category==="challenge"&&d.variant==="series"){return`<div class="apz-seq-strip">
      <span class="apz-seq-term">${esc(d.start)}</span>
      <span class="apz-seq-term">...</span>
      <span class="apz-seq-term">${esc(d.end)}</span>
      <span class="apz-seq-term is-unknown">Σ = ?</span>
    </div>`;}
return`<div class="apz-seq-strip"><span class="apz-seq-term">${esc(puzzle.title)}</span></div>`;}
function mount({root,id,seed=1,initial=null,skin="win98",notify,finish}={}){if(!root||typeof root.appendChild!=="function"){throw new TypeError("mount() requires a valid DOM element as `root`.");}
const engine=ENGINES[id];if(!engine){throw new RangeError(`Invalid puzzle id "${String(id)}". Expected "math", "code", "secret", or "bonus".`);}
let state=initial&&engine.validate(initial)&&initial.id===id?cloneState(initial):engine.create(id,seed);let destroyed=false;let suspended=false;let hasFinished=state.status!=="playing";let traceIndex=id==="code"?Math.max(0,state.code.trace.length-1):0;let tracePlaying=false;let traceTimer=null;let wasPlayingBeforeSuspend=false;let localHintIndex=0;let lastNotified="";const container=document.createElement("div");container.className="apz-root";container.tabIndex=0;container.dataset.gameId=id;container.dataset.skin=skin?String(skin):"win98";container.setAttribute("role","region");container.setAttribute("aria-label",engine.title);root.innerHTML="";root.appendChild(container);function emitNotify(text){if(destroyed||typeof notify!=="function"||!text)return;const msg=String(text);if(msg!==lastNotified){lastNotified=msg;notify(msg);}}
function checkCompletion(){if(!hasFinished&&state.status!=="playing"){hasFinished=true;if(typeof finish==="function"){finish(state.score,completionLabel(state));}}}
function stopTracePlayback(){if(traceTimer!==null){clearInterval(traceTimer);traceTimer=null;}
tracePlaying=false;}
function startTracePlayback(fromStart=true){if(destroyed||id!=="code")return;stopTracePlayback();const maxIdx=Math.max(0,state.code.trace.length-1);if(isReducedMotion()||maxIdx===0){traceIndex=maxIdx;tracePlaying=false;render();return;}
if(suspended){wasPlayingBeforeSuspend=true;return;}
traceIndex=fromStart?0:Math.min(traceIndex,maxIdx);if(traceIndex>=maxIdx){traceIndex=0;}
tracePlaying=true;render();traceTimer=setInterval(()=>{if(destroyed||suspended){stopTracePlayback();return;}
const limit=Math.max(0,state.code.trace.length-1);if(traceIndex<limit){traceIndex+=1;render();}else{stopTracePlayback();render();}},220);}
function dispatchChallenge(action){if(destroyed||suspended)return;engine.step(state,action);if(action.type==="restart"){hasFinished=state.status!=="playing";stopTracePlayback();traceIndex=0;}else if(action.type==="next"||action.type==="retry"){stopTracePlayback();traceIndex=0;}else if(action.type==="run"){startTracePlayback(true);}
render();emitNotify(state.lastFeedback?.text||state.message);checkCompletion();}
function dispatchSecret(action){if(destroyed||suspended||state.status!=="playing")return;engine.step(state,action);render();emitNotify(state.message);checkCompletion();}
function resetSecret(nextSeed){if(destroyed||suspended)return;state=engine.create(id,nextSeed);hasFinished=false;localHintIndex=0;render();emitNotify(state.message);}
function showSecretHint(){if(destroyed||suspended)return;const pool=id==="secret"?SECRET_HINTS:BONUS_HINTS;const hint=pool[localHintIndex%pool.length];localHintIndex+=1;emitNotify(`Hint: ${hint}`);const fb=container.querySelector(".apz-local-hint");if(fb){fb.textContent=`Hint: ${hint}`;fb.hidden=false;}}
function renderHeader(){const badges=engine.group==="challenge"?`<span class="apz-pill">Lv ${state.level}/${state.maxLevel}</span><span class="apz-pill">Score ${state.score}</span>`:`<span class="apz-pill">Seed #${state.seed}</span><span class="apz-pill">Score ${state.score}</span>`;return`<div class="apz-titlebar">
      <div class="apz-title-left">
        <span class="apz-title-icon">${titleIconSvg(id)}</span>
        <span class="apz-title-text">${esc(engine.title)}</span>
      </div>
      <div class="apz-title-badges">${badges}</div>
    </div>`;}
function renderMathBody(){const p=state.math.puzzle;const fb=state.lastFeedback||{kind:"info",text:state.message};const fbClass=`apz-feedback is-${esc(fb.kind||"info")}`;const canNext=state.levelCleared&&state.status==="playing";const isWon=state.status==="won";return`
      <div class="apz-hud">
        <span class="apz-stat"><span class="apz-stat-label">Category</span> ${esc(p.category)}</span>
        <span class="apz-stat"><span class="apz-stat-label">Attempts</span> ${state.attempts}</span>
        <span class="apz-stat"><span class="apz-stat-label">Hints</span> ${state.hintsUsed}/${p.hints.length}</span>
      </div>
      ${isWon?`<div class="apz-banner is-won"><span>All 5 Math Challenges Cleared! Final Score: ${state.score}</span><button type="button" class="apz-btn apz-btn-primary" data-act="restart">Play Again</button></div>`:""}
      <div class="apz-body">
        <div class="apz-panel">
          <h3 class="apz-subtitle">${esc(p.title)}</h3>
          <p class="apz-prompt">${esc(p.prompt)}</p>
          <div class="apz-math-visual">${renderMathVisual(p)}</div>
          <form class="apz-math-form" data-act="math-form">
            <input
              type="text"
              inputmode="numeric"
              class="apz-math-input"
              aria-label="Numeric answer"
              placeholder="Enter integer..."
              value="${esc(state.math.input)}"
              ${state.levelCleared||isWon?"disabled":""}
            />
            <button type="submit" class="apz-btn apz-btn-primary" ${state.levelCleared||isWon?"disabled":""}>Submit</button>
          </form>
          <div class="apz-actions">
            <button type="button" class="apz-btn" data-act="hint" ${isWon||state.levelCleared?"disabled":""}>Hint</button>
            <button type="button" class="apz-btn" data-act="retry" ${isWon||state.levelCleared?"disabled":""}>Retry</button>
            ${canNext?`<button type="button" class="apz-btn apz-btn-success" data-act="next">Next Level →</button>`:""}
            <button type="button" class="apz-btn" data-act="restart">Restart</button>
          </div>
          <div class="${fbClass}" role="status" aria-live="polite">
            <div>${esc(fb.text)}</div>
            ${fb.explanation?`<div class="apz-explanation">${esc(fb.explanation)}</div>`:""}
          </div>
        </div>
      </div>
    `;}
function renderCodeBody(){const c=state.code;const trace=c.trace;const safeIdx=Math.max(0,Math.min(traceIndex,trace.length-1));const frame=trace[safeIdx]||{x:c.start.x,y:c.start.y,dir:c.start.dir,line:0,cmd:"START"};const fb=state.lastFeedback||{kind:"info",text:state.message};const fbClass=`apz-feedback is-${esc(fb.kind||"info")}`;const canNext=state.levelCleared&&state.status==="playing";const isWon=state.status==="won";const collectedByStep=new Set();const visitedCells=new Set();for(let i=0;i<=safeIdx;i++){const f=trace[i];visitedCells.add(`${f.x},${f.y}`);if(c.map.tiles[f.y]?.[f.x]==="*"){collectedByStep.add(`${f.x},${f.y}`);}}
const w=c.map.width;const h=c.map.height;const pts=[];for(let i=0;i<=safeIdx;i++){const px=((trace[i].x+0.5)/w)*100;const py=((trace[i].y+0.5)/h)*100;pts.push(`${px.toFixed(2)},${py.toFixed(2)}`);}
const traceDots=trace.slice(0,safeIdx+1).map((f,idx)=>{const cx=((f.x+0.5)/w)*100;const cy=((f.y+0.5)/h)*100;const fill=idx===safeIdx?"#ffe875":"#63f2ff";const r=idx===safeIdx?2.1:1.3;return`<circle cx="${cx.toFixed(2)}" cy="${cy.toFixed(2)}" r="${r}" fill="${fill}"/>`;}).join("");let tilesHtml="";for(let y=0;y<h;y++){for(let x=0;x<w;x++){const ch=c.map.tiles[y][x];const isRobot=frame.x===x&&frame.y===y;const isVisited=visitedCells.has(`${x},${y}`);const classes=["apz-tile"];if(ch==="#")classes.push("is-wall");else if(ch==="S")classes.push("is-start");else if(ch==="G")classes.push("is-goal");if(isVisited&&ch!=="#")classes.push("is-visited");let inner="";if(isRobot){inner=pixelRobotSvg(frame.dir);}else if(ch==="*"&&!collectedByStep.has(`${x},${y}`)){inner=gemSvg();}else if(ch==="G"){inner=goalSvg();}
tilesHtml+=`<div class="${classes.join(" ")}">${inner}</div>`;}}
const lineCount=c.program?c.program.split(/\r?\n/).filter((l)=>l.replace(/(?:#|\/\/).*$/,"").trim().length>0).length:0;const traceChips=trace.slice(0,60).map((f,idx)=>`<button type="button" class="apz-trace-chip ${idx===safeIdx?"is-current":""}" data-trace-idx="${idx}" title="Step ${idx}: ${esc(f.cmd)} (Line ${f.line})">${idx}:${esc(f.cmd)}</button>`).join("");return`
      <div class="apz-hud">
        <span class="apz-stat"><span class="apz-stat-label">Gems</span> ${collectedByStep.size}/${c.map.totalGems}</span>
        <span class="apz-stat"><span class="apz-stat-label">Par</span> ${c.instructionCount}/${c.parInstructions}</span>
        <span class="apz-stat"><span class="apz-stat-label">Steps</span> ${c.robot.stepCount}/${c.maxSteps}</span>
      </div>
      ${isWon?`<div class="apz-banner is-won"><span>All 5 RoboScript Levels Solved! Final Score: ${state.score}</span><button type="button" class="apz-btn apz-btn-primary" data-act="restart">Play Again</button></div>`:""}
      <div class="apz-body has-split">
        <div class="apz-panel apz-code-stage">
          <h3 class="apz-subtitle">${esc(c.title)}</h3>
          <p class="apz-prompt">${esc(c.prompt)}</p>
          <div class="apz-code-map-wrap">
            <div class="apz-code-grid" style="--map-w:${w};--map-h:${h};grid-template-columns:repeat(${w},minmax(0,1fr));grid-template-rows:repeat(${h},minmax(0,1fr));">
              ${tilesHtml}
              <svg class="apz-trace-overlay" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
                ${pts.length>1?`<polyline points="${pts.join(" ")}" fill="none" stroke="#63f2ff" stroke-width="1.6" stroke-dasharray="2.5 1.5" opacity="0.85"/>`:""}
                ${traceDots}
              </svg>
            </div>
          </div>
          <div class="apz-trace-controls">
            <span class="apz-trace-status">Step ${safeIdx}/${Math.max(0,trace.length-1)} · ${esc(frame.cmd)}${frame.line?` (L${frame.line})`:""}</span>
            <div class="apz-actions">
              <button type="button" class="apz-btn" data-act="trace-prev" ${safeIdx<=0?"disabled":""} aria-label="Previous trace step">◀</button>
              <button type="button" class="apz-btn" data-act="trace-toggle" ${trace.length<=1?"disabled":""}>${tracePlaying?"Pause":"Play"}</button>
              <button type="button" class="apz-btn" data-act="trace-next" ${safeIdx>=trace.length-1?"disabled":""} aria-label="Next trace step">▶</button>
            </div>
          </div>
          <div class="apz-trace-strip" aria-label="Execution trace timeline">${traceChips}</div>
        </div>
        <div class="apz-panel">
          <div class="apz-code-palette" aria-label="Quick insert commands">
            <button type="button" class="apz-code-chip" data-insert="MOVE">+ MOVE</button>
            <button type="button" class="apz-code-chip" data-insert="LEFT">+ LEFT</button>
            <button type="button" class="apz-code-chip" data-insert="RIGHT">+ RIGHT</button>
            <button type="button" class="apz-code-chip" data-insert="REPEAT 3:">+ REPEAT</button>
            <button type="button" class="apz-code-chip" data-insert="IF_BLOCKED:">+ IF_BLOCKED</button>
            <button type="button" class="apz-code-chip" data-insert="END">+ END</button>
          </div>
          <div class="apz-code-editor-wrap">
            <div class="apz-code-meta">
              <span>RoboScript Editor (Ctrl/Cmd+Enter to Run)</span>
              <span>Lines ${lineCount}/${c.maxLines}</span>
            </div>
            <textarea
              class="apz-code-input"
              spellcheck="false"
              aria-label="RoboScript program editor"
              placeholder="MOVE&#10;LEFT&#10;REPEAT 2:&#10;  MOVE&#10;END"
              ${isWon?"disabled":""}
            >${esc(c.program)}</textarea>
          </div>
          <div class="apz-actions">
            <button type="button" class="apz-btn apz-btn-primary" data-act="run" ${state.levelCleared||isWon?"disabled":""}>▶ Run</button>
            <button type="button" class="apz-btn" data-act="hint" ${state.levelCleared||isWon?"disabled":""}>Hint</button>
            <button type="button" class="apz-btn" data-act="retry" ${state.levelCleared||isWon?"disabled":""}>Reset Robot</button>
            <button type="button" class="apz-btn" data-act="clear-code" ${state.levelCleared||isWon?"disabled":""}>Clear</button>
            ${canNext?`<button type="button" class="apz-btn apz-btn-success" data-act="next">Next Level →</button>`:""}
            <button type="button" class="apz-btn" data-act="restart">Restart</button>
          </div>
          <div class="${fbClass}" role="status" aria-live="polite">
            <div>${esc(fb.text)}</div>
            ${fb.explanation?`<div class="apz-explanation">${esc(fb.explanation)}</div>`:""}
          </div>
        </div>
      </div>
    `;}
function renderSecretBody(){const w=state.board.width;const h=state.board.height;const remaining=state.maxToggles-state.togglesUsed;let linesSvg="";for(let y=0;y<h;y++){for(let x=0;x<w;x++){if(state.grid[y][x]!==1)continue;const x1=((x+0.5)/w)*100;const y1=((y+0.5)/h)*100;if(x+1<w&&state.grid[y][x+1]===1){const x2=((x+1.5)/w)*100;linesSvg+=`<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y1}" stroke="#8ce8ff" stroke-width="1.3" opacity="0.65"/>`;}
if(y+1<h&&state.grid[y+1][x]===1){const y2=((y+1.5)/h)*100;linesSvg+=`<line x1="${x1}" y1="${y1}" x2="${x1}" y2="${y2}" stroke="#8ce8ff" stroke-width="1.3" opacity="0.65"/>`;}}}
let cellsHtml="";for(let y=0;y<h;y++){for(let x=0;x<w;x++){const lit=state.grid[y][x]===1;const isCursor=state.cursor.x===x&&state.cursor.y===y;const isNeighbor=!isCursor&&Math.abs(state.cursor.x-x)+Math.abs(state.cursor.y-y)===1;const cls=["apz-star-btn"];if(lit)cls.push("is-lit");if(isCursor)cls.push("is-cursor");if(isNeighbor)cls.push("is-neighbor");cellsHtml+=`<button
          type="button"
          class="${cls.join(" ")}"
          data-star-x="${x}"
          data-star-y="${y}"
          aria-label="Star (${x}, ${y}), ${lit?"lit":"dim"}"
          ${state.status!=="playing"?"disabled":""}
        >${starSvg(lit)}</button>`;}}
const banner=state.status==="won"?`<div class="apz-banner is-won"><span>Constellation Aligned! Score: ${state.score}</span><button type="button" class="apz-btn apz-btn-primary" data-act="new-seed">New Chart</button></div>`:state.status==="lost"?`<div class="apz-banner is-lost"><span>Out of Starlight Charges!</span><button type="button" class="apz-btn apz-btn-primary" data-act="same-seed">Retry Chart</button></div>`:"";const logs=(state.log||[]).slice(-4).reverse().map((entry)=>`<li>${esc(entry)}</li>`).join("");return`
      <div class="apz-hud">
        <span class="apz-stat"><span class="apz-stat-label">Stars</span> ${state.litCount}/${w*h}</span>
        <span class="apz-stat"><span class="apz-stat-label">Charges</span> ${remaining}/${state.maxToggles}</span>
        <span class="apz-stat"><span class="apz-stat-label">Turn</span> ${state.turn}</span>
      </div>
      ${banner}
      <div class="apz-body has-split">
        <div class="apz-panel">
          <div class="apz-constellation-stage">
            <svg class="apz-constellation-lines" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">${linesSvg}</svg>
            <div class="apz-constellation-grid" role="grid" aria-label="Starlight constellation 5 by 5 grid">${cellsHtml}</div>
          </div>
        </div>
        <div class="apz-panel">
          <p class="apz-prompt">Tap any star (or use Arrows + Space) to toggle it and its 4 neighbors until all 25 stars shine.</p>
          <div class="apz-dpad-wrap">
            <div class="apz-dpad" aria-label="Direction pad">
              <button type="button" class="apz-btn apz-dpad-up" data-dir="up" aria-label="Cursor up">▲</button>
              <button type="button" class="apz-btn apz-dpad-left" data-dir="left" aria-label="Cursor left">◀</button>
              <button type="button" class="apz-btn apz-btn-primary apz-dpad-act" data-dir="interact">Toggle</button>
              <button type="button" class="apz-btn apz-dpad-right" data-dir="right" aria-label="Cursor right">▶</button>
              <button type="button" class="apz-btn apz-dpad-down" data-dir="down" aria-label="Cursor down">▼</button>
            </div>
            <span class="apz-kbd-hint">Keys: Arrows / WASD · Space / Enter to toggle</span>
          </div>
          <div class="apz-actions">
            <button type="button" class="apz-btn" data-act="local-hint">Hint</button>
            <button type="button" class="apz-btn" data-act="same-seed">Retry</button>
            <button type="button" class="apz-btn" data-act="new-seed">New Chart</button>
          </div>
          <div class="apz-feedback" role="status" aria-live="polite">${esc(state.message)}</div>
          <div class="apz-feedback is-hint apz-local-hint" hidden></div>
          <ul class="apz-log" aria-label="Recent events">${logs}</ul>
        </div>
      </div>
    `;}
function renderBonusBody(){const w=state.board.width;const h=state.board.height;const c=state.courier;const collectedCount=state.parcels.filter((p)=>p.collected).length;let pips="";for(let i=0;i<c.maxHp;i++){pips+=`<span class="apz-pip ${i<c.hp?"":"is-empty"}"></span>`;}
const parcelMap=new Map();for(const p of state.parcels){if(!p.collected)parcelMap.set(`${p.x},${p.y}`,p);}
const debrisMap=new Map();for(const d of state.debris){debrisMap.set(`${d.x},${d.y}`,d);}
let cellsHtml="";for(let y=0;y<h;y++){for(let x=0;x<w;x++){const key=`${x},${y}`;const isCourier=c.x===x&&c.y===y;const isAdj=Math.abs(c.x-x)+Math.abs(c.y-y)===1;const debris=debrisMap.get(key);const parcel=parcelMap.get(key);const cls=["apz-sector-cell"];if(isCourier)cls.push("is-courier");if(isAdj)cls.push("is-adjacent");if(debris)cls.push("is-danger");let inner="";if(isCourier){inner=courierShipSvg(c.facing);}else if(debris){inner=`${debrisSvg()}<span class="apz-debris-dir" aria-hidden="true">${dirArrow(debris.dx,debris.dy)}</span>`;}else if(parcel){inner=parcelSvg();}
const label=isCourier?`Courier at (${x}, ${y})`:debris?`Debris at (${x}, ${y}) drifting ${dirArrow(debris.dx,debris.dy)}`:parcel?`Parcel at (${x}, ${y})`:`Sector (${x}, ${y})`;cellsHtml+=`<button
          type="button"
          class="${cls.join(" ")}"
          data-sector-x="${x}"
          data-sector-y="${y}"
          aria-label="${esc(label)}"
          ${state.status!=="playing"?"disabled":""}
        >${inner}</button>`;}}
const banner=state.status==="won"?`<div class="apz-banner is-won"><span>All Parcels Delivered! Score: ${state.score}</span><button type="button" class="apz-btn apz-btn-primary" data-act="new-seed">New Sector</button></div>`:state.status==="lost"?`<div class="apz-banner is-lost"><span>${esc(state.message)}</span><button type="button" class="apz-btn apz-btn-primary" data-act="same-seed">Retry Sector</button></div>`:"";const logs=(state.log||[]).slice(-4).reverse().map((entry)=>`<li>${esc(entry)}</li>`).join("");return`
      <div class="apz-hud">
        <span class="apz-stat"><span class="apz-stat-label">Hull</span> <span class="apz-hull-pips" aria-label="${c.hp} of ${c.maxHp}">${pips}</span></span>
        <span class="apz-stat"><span class="apz-stat-label">Parcels</span> ${collectedCount}/${state.parcels.length}</span>
        <span class="apz-stat"><span class="apz-stat-label">Fuel</span> ${state.turnsLeft}/${state.maxTurns}</span>
      </div>
      ${banner}
      <div class="apz-body has-split">
        <div class="apz-panel">
          <div class="apz-sector-stage">
            <div class="apz-sector-grid" role="grid" aria-label="Orbit courier 7 by 7 sector">${cellsHtml}</div>
          </div>
        </div>
        <div class="apz-panel">
          <p class="apz-prompt">Collect all ${state.parcels.length} parcels before fuel runs out. Watch asteroid drift arrows!</p>
          <div class="apz-dpad-wrap">
            <div class="apz-dpad" aria-label="Thruster controls">
              <button type="button" class="apz-btn apz-dpad-up" data-dir="up" aria-label="Thrust north">▲</button>
              <button type="button" class="apz-btn apz-dpad-left" data-dir="left" aria-label="Thrust west">◀</button>
              <button type="button" class="apz-btn apz-btn-primary apz-dpad-act" data-dir="interact">Hold</button>
              <button type="button" class="apz-btn apz-dpad-right" data-dir="right" aria-label="Thrust east">▶</button>
              <button type="button" class="apz-btn apz-dpad-down" data-dir="down" aria-label="Thrust south">▼</button>
            </div>
            <span class="apz-kbd-hint">Keys: Arrows / WASD · Space / Enter to Hold</span>
          </div>
          <div class="apz-actions">
            <button type="button" class="apz-btn" data-act="local-hint">Hint</button>
            <button type="button" class="apz-btn" data-act="same-seed">Retry</button>
            <button type="button" class="apz-btn" data-act="new-seed">New Sector</button>
          </div>
          <div class="apz-feedback" role="status" aria-live="polite">${esc(state.message)}</div>
          <div class="apz-feedback is-hint apz-local-hint" hidden></div>
          <ul class="apz-log" aria-label="Flight log">${logs}</ul>
        </div>
      </div>
    `;}
function render(){if(destroyed)return;const active=document.activeElement;const wasMathInput=active&&active.classList?.contains("apz-math-input");const wasCodeInput=active&&active.classList?.contains("apz-code-input");const selStart=wasCodeInput||wasMathInput?active.selectionStart:null;const selEnd=wasCodeInput||wasMathInput?active.selectionEnd:null;let bodyHtml="";if(id==="math")bodyHtml=renderMathBody();else if(id==="code")bodyHtml=renderCodeBody();else if(id==="secret")bodyHtml=renderSecretBody();else bodyHtml=renderBonusBody();container.innerHTML=`${renderHeader()}${bodyHtml}`;if(wasMathInput){const inp=container.querySelector(".apz-math-input");if(inp&&!inp.disabled){inp.focus();if(selStart!==null)inp.setSelectionRange(selStart,selEnd);}}else if(wasCodeInput){const ta=container.querySelector(".apz-code-input");if(ta&&!ta.disabled){ta.focus();if(selStart!==null)ta.setSelectionRange(selStart,selEnd);}}}
function handleClick(e){if(destroyed||suspended)return;const target=e.target.closest("button");if(!target||!container.contains(target))return;const act=target.dataset.act;const dir=target.dataset.dir;const insert=target.dataset.insert;const traceAttr=target.dataset.traceIdx;const starX=target.dataset.starX;const starY=target.dataset.starY;const sectorX=target.dataset.sectorX;const sectorY=target.dataset.sectorY;if(engine.group==="challenge"){if(act==="hint")dispatchChallenge({type:"hint"});else if(act==="next")dispatchChallenge({type:"next"});else if(act==="retry")dispatchChallenge({type:"retry"});else if(act==="clear-code")dispatchChallenge({type:"retry",clearProgram:true});else if(act==="restart")dispatchChallenge({type:"restart"});else if(act==="run"){const ta=container.querySelector(".apz-code-input");dispatchChallenge({type:"run",code:ta?ta.value:state.code.program});}else if(act==="trace-prev"){stopTracePlayback();traceIndex=Math.max(0,traceIndex-1);render();}else if(act==="trace-next"){stopTracePlayback();traceIndex=Math.min(state.code.trace.length-1,traceIndex+1);render();}else if(act==="trace-toggle"){if(tracePlaying){stopTracePlayback();render();}else{startTracePlayback(traceIndex>=state.code.trace.length-1);}}else if(traceAttr!==undefined){stopTracePlayback();traceIndex=Number(traceAttr)||0;render();}else if(insert!==undefined){const ta=container.querySelector(".apz-code-input");if(ta&&!ta.disabled){const val=ta.value;const prefix=val.length>0&&!val.endsWith("\n")?"\n":"";const nextCode=val+prefix+insert+"\n";engine.step(state,{type:"setProgram",code:nextCode});render();const newTa=container.querySelector(".apz-code-input");if(newTa){newTa.focus();newTa.setSelectionRange(newTa.value.length,newTa.value.length);}}}
return;}
if(act==="local-hint"){showSecretHint();return;}
if(act==="same-seed"){resetSecret(state.seed);return;}
if(act==="new-seed"){resetSecret(((state.seed*1664525+1013904223)>>>0)||1);return;}
if(dir){dispatchSecret(dir);return;}
if(id==="secret"&&starX!==undefined&&starY!==undefined){const tx=Number(starX);const ty=Number(starY);while(state.cursor.x<tx)engine.step(state,"right");while(state.cursor.x>tx)engine.step(state,"left");while(state.cursor.y<ty)engine.step(state,"down");while(state.cursor.y>ty)engine.step(state,"up");dispatchSecret("interact");return;}
if(id==="bonus"&&sectorX!==undefined&&sectorY!==undefined){const tx=Number(sectorX);const ty=Number(sectorY);const dx=tx-state.courier.x;const dy=ty-state.courier.y;if(dx===0&&dy===0){dispatchSecret("interact");}else if(Math.abs(dx)>=Math.abs(dy)){dispatchSecret(dx>0?"right":"left");}else{dispatchSecret(dy>0?"down":"up");}}}
function handleInput(e){if(destroyed||suspended)return;const t=e.target;if(id==="math"&&t.classList?.contains("apz-math-input")){engine.step(state,{type:"setInput",value:t.value});}else if(id==="code"&&t.classList?.contains("apz-code-input")){engine.step(state,{type:"setProgram",code:t.value});const meta=container.querySelector(".apz-code-meta span:last-child");if(meta){const lines=t.value?t.value.split(/\r?\n/).filter((l)=>l.replace(/(?:#|\/\/).*$/,"").trim().length>0).length:0;meta.textContent=`Lines ${lines}/${state.code.maxLines}`;}}}
function handleSubmit(e){if(destroyed||suspended)return;if(id==="math"&&e.target.dataset?.act==="math-form"){e.preventDefault();const inp=container.querySelector(".apz-math-input");dispatchChallenge({type:"submit",answer:inp?inp.value:state.math.input});}}
function handleKeyDown(e){if(destroyed||suspended)return;const target=e.target;if(id==="code"&&target.classList?.contains("apz-code-input")){if((e.ctrlKey||e.metaKey)&&e.key==="Enter"){e.preventDefault();dispatchChallenge({type:"run",code:target.value});}
return;}
if(id==="math"&&target.classList?.contains("apz-math-input")){return;}
if(engine.group==="secret"&&state.status==="playing"){const keyMap={ArrowUp:"up",w:"up",W:"up",ArrowDown:"down",s:"down",S:"down",ArrowLeft:"left",a:"left",A:"left",ArrowRight:"right",d:"right",D:"right"," ":"interact",Enter:"interact",".":"interact",};const action=keyMap[e.key];if(action){if((e.key===" "||e.key==="Enter")&&target.tagName==="BUTTON"){return;}
e.preventDefault();dispatchSecret(action);}}}
container.addEventListener("click",handleClick);container.addEventListener("input",handleInput);container.addEventListener("submit",handleSubmit);container.addEventListener("keydown",handleKeyDown);render();return{snapshot(){return cloneState(state);},suspend(){if(destroyed||suspended)return;suspended=true;wasPlayingBeforeSuspend=tracePlaying;stopTracePlayback();container.classList.add("is-suspended");container.setAttribute("aria-disabled","true");},resume(){if(destroyed||!suspended)return;suspended=false;container.classList.remove("is-suspended");container.removeAttribute("aria-disabled");if(wasPlayingBeforeSuspend&&id==="code"){wasPlayingBeforeSuspend=false;startTracePlayback(false);}},destroy(){if(destroyed)return;destroyed=true;stopTracePlayback();container.removeEventListener("click",handleClick);container.removeEventListener("input",handleInput);container.removeEventListener("submit",handleSubmit);container.removeEventListener("keydown",handleKeyDown);root.innerHTML="";},};}
Object.defineProperties(__exp,{"mount":{enumerable:true,get:()=>mount}});});
const __cEntry=__cReq("apps/arcade/puzzle-view.js");
export const mount=__cEntry.mount;
