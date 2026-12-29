export function normalizeCommand(text:string){
  return text.trim().replace(/^(?:(?:please|can you|could you)\s+)+/i,'')
    .replace(/^pay\s+/i,'send ')
    .replace(/^((?:send|transfer)\s+\S+\s+)u\s*s\s*d\s*c(?=\s+to\s)/i,'$1USDC')
    .replace(/[.?]+$/,'').trim();
}
