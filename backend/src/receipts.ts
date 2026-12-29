import { decodeEventLog, parseAbiItem, type Log } from 'viem';

export const pinnedUsdc='0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238' as const;
const transfer = parseAbiItem('event Transfer(address indexed from, address indexed to, uint256 value)');

export function matchesTransfer(logs:Log[],sender:string,recipient:string,amount:bigint) {
  return logs.some(log=>{
    if(log.removed || log.address.toLowerCase()!==pinnedUsdc.toLowerCase())return false;
    try {
      const {args}=decodeEventLog({abi:[transfer],topics:log.topics,data:log.data,strict:true});
      return args.from.toLowerCase()===sender.toLowerCase() &&
        args.to.toLowerCase()===recipient.toLowerCase() && args.value===amount;
    } catch {return false}
  });
}
