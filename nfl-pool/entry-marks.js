// Pool Center entry marks: the short mark that stands for a tracked entry where its full name would not fit (the field
// line, the rooting guide, the Swing board and the share cards): D.C. → DC, JC → JC, Thaddeus → TH. A mark is the
// name's first letters and digits, two of them unless the name has three or fewer, lengthened only as far as it takes
// to tell two names apart. Pure: the same names always give the same marks, in the same order.
export function monograms(names){
  const letters=names.map(n=>String(n??'').toUpperCase().replace(/[^A-Z0-9]/g,'')),marks=letters.map(l=>l.length<=3?l:l.slice(0,2));
  for(let size=3;size<=6;size++){
    const seen=new Map();marks.forEach((m,i)=>seen.set(m,[...(seen.get(m)||[]),i]));
    const clash=[...seen.values()].filter(list=>list.length>1&&list.some(i=>letters[i].length>marks[i].length));
    if(!clash.length)break;
    for(const list of clash)for(const i of list)marks[i]=letters[i].slice(0,size);
  }
  return marks.map((m,i)=>m||String(i+1));
}
// The marks as a lookup by name.
export const markMap=names=>new Map(monograms(names).map((mark,i)=>[names[i],mark]));
