// Test the gallery's own script without writing to a browser profile.
const fs=require('fs'),vm=require('vm'),check=require('assert/strict'),path=require('path');
const base=path.resolve(__dirname,'..'),html=fs.readFileSync(path.join(base,'View.html'),'utf8');
const elements={};
const box=()=>({clientHeight:900,clientWidth:1600,style:{},setAttribute(k,v){this[k]=v},classList:{toggle(){}},getBoundingClientRect(){return{left:0,top:0,width:1600,height:900}}});
for(const [,id]of html.matchAll(/id="([^"]+)"/g))elements[id]=box();
const im=elements.photo;
im.naturalWidth=3840;im.naturalHeight=2160;
im.parentNode=box();im.parentNode.parentNode=box();
const context={document:{getElementById:k=>elements[k]},window:{},Image:class{}};
vm.runInNewContext(html.split('<script>')[1].split('</script>')[0],context);
for(const [i,id]of ["01-Low-Front","02-High-Rear","03-Side-Profile","04-UH-1-and-Receiver","05-Perst-2-and-Handguard","06-Drakon","07-Perst-2-Control-Plate","08-Perst-2-Buttons","09-Perst-2-Front"].entries()){
 const act=()=>context.onkeydown({code:'Space',preventDefault(){}})
 const validate=motion=>{
   const rel='Stills/'+id+(motion?'-Motion':'')+'.png';
   check.equal(im.src,rel);check.equal(elements.file.href,rel);
   const bytes=fs.readFileSync(path.join(base,rel));
   check.equal(bytes.readUInt32BE(16),3840);check.equal(bytes.readUInt32BE(20),2160);
   console.log(rel,'3840 x 2160',im.alt);
 };
 context.onkeydown({key:String(i+1)});validate(false);check.equal(elements.motion.disabled,i>=3);act();validate(i<3);context.onkeyup({code:'Space'});
 check.equal(im.src,'Stills/'+id+'.png');elements.zoom.onclick();check.equal(im.style.transform,'scale(2.4)');
 im.parentNode.onclick({clientX:450,clientY:330});check.equal(im.style.transform,'scale(1)');
 if(i>=3)continue;
 elements.motion.onclick();check.equal(elements.motion['aria-pressed'],true);
 elements.sharp.onclick();check.equal(elements.sharp['aria-pressed'],true);
}
context.onkeydown({key:'1'});elements.motion.onclick();context.onkeydown({key:'4'});
check.equal(im.src,'Stills/04-UH-1-and-Receiver.png');check.equal(elements.compareBox.hidden,true);
context.onkeydown({key:'ArrowLeft'});check.equal(im.src,'Stills/03-Side-Profile-Motion.png');
check.equal(elements.compareBox.hidden,false);
context.onkeydown({key:'ArrowRight'});check.equal(im.src,'Stills/04-UH-1-and-Receiver.png');
context.onkeydown({key:'9'});context.onkeydown({key:'ArrowRight'});check.equal(im.src,'Stills/01-Low-Front-Motion.png');
elements.sharp.onclick();elements.front.onclick();check.equal(im.src,'Stills/09-Perst-2-Front.png');
check(!/contextmenu|pointer-events:\s*none/.test(html));
console.log('PASS. Three image pairs and six detail stills, links, compare, motion controls, zoom and keyboard.');
