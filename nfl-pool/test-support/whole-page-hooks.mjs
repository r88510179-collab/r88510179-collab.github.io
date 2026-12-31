// Module hooks for the whole-page run: every page opened there gets the app's modules afresh. A module asked for by one that
// carries ?page=N is given the same mark, so one page's modules never meet another's, and the marks cost the app nothing.
export async function resolve(specifier,context,next){
  const found=await next(specifier,context),mark=context.parentURL&&/[?&]page=(\d+)/.exec(context.parentURL)?.[1]
  if(!mark||!found.url.startsWith('file:')||found.url.includes('/test-support/')||found.url.includes('/node_modules/'))return found
  const url=new URL(found.url);url.searchParams.set('page',mark);return{...found,url:url.href}
}
