const embeddedImages = new Map<string, Promise<string>>();
const bakedImages = new Map<string, Promise<{dark:Blob;glow:Blob}>>();

export function atmosphereBitmapSize(width: number, height: number, dpr: number, cap: number) {
  const w = Number.isFinite(width) ? Math.max(1, width) : 1;
  const h = Number.isFinite(height) ? Math.max(1, height) : 1;
  const limit = Number.isFinite(cap) ? Math.max(1, cap) : 4096;
  const scale = Math.min(Number.isFinite(dpr) && dpr>0 ? dpr : 1, limit / Math.max(w, h));
  return { width: Math.max(1, Math.round(w * scale)), height: Math.max(1, Math.round(h * scale)) };
}

function embeddedImage(url:string) {
  const cached=embeddedImages.get(url);
  if(cached)return cached;
  const result=fetch(url).then(response => {
    if (!response.ok) throw new Error("Light image unavailable");
    return response.blob();
  }).then(blob => new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  })).catch(error => { embeddedImages.delete(url); throw error; });
  embeddedImages.set(url,result);
  if(embeddedImages.size>128)embeddedImages.delete(embeddedImages.keys().next().value!);
  return result;
}

export async function embedSvgImages(svg:string) {
  const href=/(\s(?:xlink:)?href=")(\/repo\/[^"]+)"/g;
  const urls=[...new Set([...svg.matchAll(href)].map(match=>match[2]))];
  const data=new Map(await Promise.all(urls.map(async url=>[url,await embeddedImage(url.replace(/&amp;/g,"&"))] as const)));
  const images=/<image\b[^>]*(?:\/>|>\s*<\/image>)/g;
  const sized=new Set([...svg.matchAll(images)].map(m=>m[0]).filter(tag=>/\bwidth="[\d.]+"/.test(tag)&&/\bheight="[\d.]+"/.test(tag)));
  const reusable=[...new Set([...sized].flatMap(tag=>[...tag.matchAll(href)].map(m=>m[2])))];
  const dimensions=new Map(await Promise.all(reusable.map(async url=>{
    const image=new Image();
    await new Promise<void>((resolve,reject)=>{image.onload=()=>resolve();image.onerror=()=>reject(new Error("Artwork image unavailable"));image.src=data.get(url)!;});
    return [url,{width:image.naturalWidth,height:image.naturalHeight}] as const;
  })));
  let prefix="embedded-artwork-";
  while(svg.includes(prefix))prefix="_"+prefix;
  const symbols=new Map<string,{id:string;markup:string}>();
  const result=svg.replace(images,tag=>{
    if(!sized.has(tag))return tag;
    const url=[...tag.matchAll(href)][0]?.[2],size=dimensions.get(url);
    if(!size?.width || !size.height)return tag;
    const aspect=tag.match(/\bpreserveAspectRatio="([^"]+)"/)?.[1] || "xMidYMid meet",key=JSON.stringify([url,aspect]);
    if(!symbols.has(key)){
      const id=prefix+symbols.size;
      symbols.set(key,{id,markup:'<symbol id="'+id+'" viewBox="0 0 '+size.width+' '+size.height+'" preserveAspectRatio="'+aspect+'"><image href="'+data.get(url)+'" width="'+size.width+'" height="'+size.height+'"/></symbol>'});
    }
    return tag.replace(/^<image\b/,"<use").replace(/<\/image>$/,"</use>").replace(href,' href="#'+symbols.get(key)!.id+'"');
  }).replace(href,(_,prefix:string,url:string)=>prefix+data.get(url)+'"');
  return symbols.size?result.replace(/<svg\b[^>]*>/,root=>root+"<defs>"+[...symbols.values()].map(s=>s.markup).join("")+"</defs>"):result;
}

async function rasterizeAtmosphereBlob(svg: string, width: number, height: number, dpr: number, cap: number) {
  const size = atmosphereBitmapSize(width, height, dpr, cap);
  const source = (await embedSvgImages(svg)).replace(/<svg\b[^>]*>/,root=>root
    .replace(/\s(?:width|height)="[^"]*"/g,"")
    .replace(/>$/,` width="${size.width}" height="${size.height}">`));
  const url = URL.createObjectURL(new Blob([source], { type: "image/svg+xml" }));
  try {
    const image = new Image();
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error("Atmosphere image unavailable"));
      image.src = url;
    });
    if(typeof OffscreenCanvas!=="undefined"){
      try{
        const canvas=new OffscreenCanvas(size.width,size.height),context=canvas.getContext("2d");
        if(context){context.drawImage(image,0,0,size.width,size.height);return await canvas.convertToBlob({type:"image/png"});}
      }catch{}
    }
    const canvas = document.createElement("canvas");
    canvas.width = size.width; canvas.height = size.height;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Atmosphere canvas unavailable");
    context.drawImage(image, 0, 0, size.width, size.height);
    const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob(
      result => result ? resolve(result) : reject(new Error("Atmosphere bitmap unavailable")), "image/png"));
    return blob;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function rasterizeAtmosphere(svg: string, width: number, height: number, dpr: number, cap: number) {
  const url=URL.createObjectURL(await rasterizeAtmosphereBlob(svg,width,height,dpr,cap));
  try{
    const image=new Image();
    await new Promise<void>((resolve,reject)=>{
      image.onload=()=>image.decode?image.decode().then(resolve,reject):resolve();
      image.onerror=()=>reject(new Error("Raster image unavailable"));
      image.src=url;
    });
    return url;
  }catch(error){URL.revokeObjectURL(url);throw error;}
}

export async function bakeAtmosphere(dark: string, glow: string, width: number, height: number, dpr: number, preview = false, cacheKey?:string) {
  const key=cacheKey===undefined?undefined:JSON.stringify([cacheKey,width,height,dpr,preview]);
  let pending=key===undefined?undefined:bakedImages.get(key);
  if(!pending){
    pending=Promise.all([
      rasterizeAtmosphereBlob(dark,width,height,dpr,768),
      rasterizeAtmosphereBlob(glow,width,height,dpr,preview?384:512),
    ]).then(([dark,glow])=>({dark,glow})).catch(()=>{if(key!==undefined)bakedImages.delete(key);throw new Error("Atmosphere bake failed");});
    if(key!==undefined){bakedImages.set(key,pending);if(bakedImages.size>4)bakedImages.delete(bakedImages.keys().next().value!);}
  }
  const result=await pending;
  return {dark:URL.createObjectURL(result.dark),glow:URL.createObjectURL(result.glow)};
}
