// Pool Center entry marks: the short mark that stands for a tracked entry where its full name would not fit (the field
// line, the rooting guide, the Swing board and the share cards): D.C. → DC, JC → JC, Thaddeus → TH. A mark is the
// name's first letters and digits, two of them unless the name has three or fewer. Names that would share a mark are
// told apart: by their words' first characters, by a longer run of the name, and at last by a number, so no two
// entries ever carry the same mark. Pure: the same names always give the same marks, in the same order.
export function monograms(names){
  // Letters and digits of any script count (Élodie is ÉL, 李雷 is 李雷), taken by character, not by code unit.
  const upper=names.map(n=>String(n??'').toLocaleUpperCase()),letters=upper.map(n=>[...n.replace(/[^\p{L}\p{N}]/gu,'')]),marks=letters.map(l=>(l.length<=3?l:l.slice(0,2)).join(''));
  // The names that share a mark, as lists of their places.
  const clashes=()=>{const seen=new Map();marks.forEach((m,i)=>seen.set(m,[...(seen.get(m)||[]),i]));return [...seen.values()].filter(list=>list.length>1)};
  // 1. Names of several words that share a mark take their words' first characters where those tell them apart
  //    ("Smith Family 1" and "Smith Family 2" → SF1, SF2) and are not already someone else's mark.
  const initials=upper.map(n=>n.split(/[^\p{L}\p{N}]+/u).filter(Boolean).map(w=>[...w][0]).slice(0,4).join(''));
  for(const list of clashes()){
    const own=list.map(i=>initials[i]);
    if(own.every(x=>x.length>=2)&&new Set(own).size===own.length&&!marks.some((m,i)=>!list.includes(i)&&own.includes(m)))list.forEach((i,k)=>{marks[i]=own[k]});
  }
  // 2. Otherwise a longer run of the name's first characters, up to six.
  for(let size=3;size<=6;size++){
    const long=clashes().filter(list=>list.some(i=>letters[i].length>[...marks[i]].length));
    if(!long.length)break;
    for(const list of long)for(const i of list)marks[i]=letters[i].slice(0,size).join('');
  }
  // 3. Names that are still the same (the same name twice, or the same first six characters) are numbered in order.
  //    A name with no letter or digit takes its place in the list first, so that number is told apart like any other mark.
  marks.forEach((m,i)=>{if(!m)marks[i]=String(i+1)});
  for(let pass=0;pass<8&&clashes().length;pass++)for(const list of clashes())list.forEach((i,k)=>{marks[i]=`${[...marks[i]].slice(0,5).join('')}${k+1}`});
  return marks;
}
// The marks as a lookup by name.
export const markMap=names=>new Map(monograms(names).map((mark,i)=>[names[i],mark]));
