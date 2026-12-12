import { Injectable } from '@nestjs/common';
export type OutboundMail={to:string;subject:string;text:string;key:string};
export function resendMailReady(){return !!process.env.RESEND_API_KEY?.startsWith('re_')&&!!process.env.RESEND_FROM&&!/[\r\n]/.test(process.env.RESEND_FROM!);}
export async function sendResendMail(message:OutboundMail){
 if(!resendMailReady())throw new Error('Resend delivery is not configured.');
 const response=await fetch('https://api.resend.com/emails',{method:'POST',redirect:'error',signal:AbortSignal.timeout(10000),headers:{'Content-Type':'application/json',Authorization:'Bearer '+process.env.RESEND_API_KEY,'Idempotency-Key':message.key},body:JSON.stringify({from:process.env.RESEND_FROM,to:[message.to],subject:message.subject,text:message.text})});
 if(!response.ok)throw new Error('Invitation delivery failed.');
 const result=await response.json() as {id?:string};if(!result.id)throw new Error('Invitation delivery receipt is missing.');return{provider:'resend',id:result.id};
}
@Injectable()
export class ResendMailTransport {send(message:OutboundMail){return sendResendMail(message)}}
