// Positions are in viewport pixels, including page rotation, crop box and user units.
export function layout({items,styles},viewport,retained=[],structure=new Map()) {
  const lines = [], stack = [];
  for (const item of items) {
    if (item.type === 'beginMarkedContentProps' || item.type === 'beginMarkedContent') {
      stack.push(structure.get(item.id) ?? stack.at(-1)); continue;
    }
    if (item.type === 'endMarkedContent') { stack.pop(); continue; }
    const owner=stack.at(-1);
    if (!item.str?.trim()) continue;
    if (item.dir === 'ttb') {
      const [x,y] = viewport.convertToViewportPoint(...item.transform.slice(4));
      const width = Math.abs(item.width * viewport.scale);
      retained.push({x,y,width,h:Math.abs(item.height * viewport.scale),vertical:true});
      continue;
    }
    if (!item.width) continue;
    const [a,b,,,x,y] = item.transform;
    const [u,v] = viewport.convertToViewportPoint(x,y);
    const [p,q] = viewport.convertToViewportPoint(x+a,y+b);
    const angle = Math.atan2(q-v,p-u);
    const h = Math.abs(item.height * viewport.scale), width = Math.abs(item.width * viewport.scale);
    if (!h || !Number.isFinite(angle)) continue;
    const last = lines.at(-1), gap = last && u-last.x-last.width;
    if (last && last.owner === owner && !last.end && Math.abs(angle)<.001 && Math.abs(last.angle)<.001 &&
        Math.abs(last.y-v)<h*.18 && Math.abs(last.h-h)<h*.15 && gap>=-h*.1 && gap<h*.75) {
      last.text += (gap>h*.12 ? ' ' : '') + item.str.trim();
      last.width = u+width-last.x;
      last.end = item.hasEOL;
    } else {
      lines.push({x:u,y:v,width,h,angle,owner,text:item.str.trim(),end:item.hasEOL,
        family:styles[item.fontName]?.fontFamily || 'sans-serif'});
    }
  }
  return lines.filter(line=>{
    if (/\p{L}/u.test(line.text)) return true;
    retained.push(line);
    return false;
  });
}

// Start with a text-free page. Only copy unchanged runs from the source.
export function overlay(canvas,source,lines,values,retained=[]) {
  const ctx = canvas.getContext('2d',{willReadFrequently:true});
  function preserve({x,y,width,h,angle=0,vertical}) {
    ctx.save();
    ctx.translate(x,y); ctx.rotate(angle);
    ctx.beginPath();
    if (vertical) ctx.rect(-width/2,0,width,h);
    else ctx.rect(-.5,-.88*h,width+1,1.14*h);
    ctx.clip(); ctx.resetTransform(); ctx.drawImage(source,0,0);
    ctx.restore();
  }
  retained.forEach(preserve);
  const svg = document.createElementNS('http://www.w3.org/2000/svg','svg');
  svg.setAttribute('viewBox',`0 0 ${canvas.width} ${canvas.height}`);
  lines.forEach(({x,y,width,h,angle,text,family},i)=>{
    const value = values[i];
    if (!value || value === text) { preserve(lines[i]); return; }
    ctx.save();
    ctx.font = `${h}px ${family}`;
    const length = ctx.measureText(value).width;
    const [r,g,b] = ctx.getImageData(Math.floor(x),Math.floor(y),1,1).data;
    ctx.restore();
    const node = document.createElementNS(svg.namespaceURI,'text');
    node.setAttribute('transform',`translate(${x} ${y}) rotate(${angle*180/Math.PI})`);
    node.setAttribute('font-size',h);
    node.setAttribute('font-family',family);
    node.setAttribute('fill', .299*r+.587*g+.114*b < 130 ? 'white' : '#171b20');
    if (length>width) {
      node.setAttribute('textLength',width);
      node.setAttribute('lengthAdjust','spacingAndGlyphs');
    }
    node.textContent = value;
    svg.append(node);
  });
  return svg;
}
